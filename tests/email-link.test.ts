import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { createGuest } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { clearEmailLinkLimits, setEmailLinkSender } from "@/lib/email-link";
import { STEP_MS, totpCode } from "@/lib/two-step";

type Mail = { to: string; subject: string; text: string };
let fake: FakeS3;
let outbox: Mail[];

beforeEach(() => {
  ({ fake } = freshEnv());
  process.env.SMTP_URL = "smtp://mail.test:587";
  outbox = [];
  setEmailLinkSender(async (to, subject, text) => {
    outbox.push({ to, subject, text });
    return true;
  });
  clearEmailLinkLimits();
});

afterEach(() => {
  setEmailLinkSender(null);
  delete process.env.SMTP_URL;
  vi.useRealTimers();
});

const tokenFrom = (m: Mail) => /\/signin\/link\/([A-Za-z0-9_-]+)/.exec(m.text)?.[1] ?? "";

async function withGuest() {
  const { owner } = await setupOwner(fake);
  const guest = createGuest({ email: "ananya.kar@fastmail.com", name: "Ananya Kar", password: "guest-password-123" });
  return { owner, guest };
}

describe("email sign-in links", () => {
  it("sends a one-time link that signs the person in once", async () => {
    await withGuest();
    const visitor = new Client();
    expect((await visitor.get("/auth/email-link")).data).toEqual({ available: true, minutes: 15 });
    const r = await visitor.post("/auth/email-link", { email: "  Ananya.Kar@fastmail.com ", next: "/shared" });
    expect(r.status).toBe(200);
    expect(r.data.ok).toBe(true);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe("ananya.kar@fastmail.com");
    expect(outbox[0].text).toContain("http://drey.test/signin/link/");
    const token = tokenFrom(outbox[0]);

    const stored = getDb().prepare("select token_hash from email_links").all() as { token_hash: string }[];
    expect(stored).toHaveLength(1);
    expect(stored[0].token_hash).not.toBe(token);

    const done = await visitor.post("/auth/email-link/redeem", { token });
    expect(done.status).toBe(200);
    expect(done.data.user.email).toBe("ananya.kar@fastmail.com");
    expect(done.data.next).toBe("/shared");
    expect((await visitor.get("/state")).data.me.name).toBe("Ananya Kar");

    const again = await new Client().post("/auth/email-link/redeem", { token });
    expect(again.status).toBe(400);
    expect(again.data.error.code).toBe("link_invalid");
  });

  it("answers the same way for an unknown email and sends nothing", async () => {
    await withGuest();
    const known = await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    const unknown = await new Client().post("/auth/email-link", { email: "nobody@example.com" });
    expect(unknown.status).toBe(known.status);
    expect(Object.keys(unknown.data).sort()).toEqual(Object.keys(known.data).sort());
    expect(outbox.map((m) => m.to)).toEqual(["ananya.kar@fastmail.com"]);
  });

  it("ends after 15 minutes", async () => {
    await withGuest();
    vi.useFakeTimers({ toFake: ["Date"] });
    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1000);
    const r = await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) });
    expect(r.status).toBe(400);
    expect(r.data.error.code).toBe("link_invalid");
  });

  it("only the newest link works", async () => {
    await withGuest();
    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    expect((await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) })).status).toBe(400);
    expect((await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[1]) })).status).toBe(200);
  });

  it("rejects made-up and malformed tokens", async () => {
    await withGuest();
    expect((await new Client().post("/auth/email-link/redeem", { token: "made-up" })).status).toBe(400);
    expect((await new Client().post("/auth/email-link/redeem", {})).status).toBe(400);
    expect((await new Client().post("/auth/email-link", { email: "not-an-email" })).status).toBe(400);
  });

  it("limits requests per email and per address", async () => {
    await withGuest();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await new Client({ "x-forwarded-for": `10.0.0.${i}` }).post("/auth/email-link", { email: "nobody@example.com" })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);

    clearEmailLinkLimits();
    const fromOneIp = new Client({ "x-forwarded-for": "10.9.9.9" });
    const ipStatuses: number[] = [];
    for (let i = 0; i < 11; i++) ipStatuses.push((await fromOneIp.post("/auth/email-link", { email: `person${i}@example.com` })).status);
    expect(ipStatuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(ipStatuses[10]).toBe(429);
  });

  it("respects the passkey requirement", async () => {
    const { owner, guest } = await withGuest();
    getDb()
      .prepare("insert into passkeys (id, user_id, public_key, created_at) values (?, ?, ?, ?)")
      .run("cred-1", guest.id, new Uint8Array([1, 2, 3]), Date.now());

    await new Client().post("/auth/email-link", { email: guest.email });
    const before = tokenFrom(outbox[0]);
    expect((await owner.patch("/settings", { passkeys: { guests: true } })).status).toBe(200);
    const blocked = await new Client().post("/auth/email-link/redeem", { token: before });
    expect(blocked.status).toBe(401);
    expect(blocked.data.error.code).toBe("passkey_required");

    await new Client().post("/auth/email-link", { email: guest.email });
    expect(outbox[1].subject).toContain("passkey");
    expect(tokenFrom(outbox[1])).toBe("");
  });

  it("is hidden when email isn't set up, and the owner can turn it off", async () => {
    const { owner } = await withGuest();
    expect((await new Client().get("/settings/email-links")).status).toBe(401);
    expect((await owner.patch("/settings/email-links", { on: "yes" })).status).toBe(400);

    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    const off = await owner.patch("/settings/email-links", { on: false });
    expect(off.data).toEqual({ on: false, mail: true, address: true, minutes: 15 });
    expect((await new Client().get("/auth/email-link")).data.available).toBe(false);
    expect((await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" })).status).toBe(404);
    expect((await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) })).status).toBe(400);

    await owner.patch("/settings/email-links", { on: true });
    delete process.env.SMTP_URL;
    expect((await new Client().get("/auth/email-link")).data.available).toBe(false);
    expect((await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" })).status).toBe(404);
  });

  it("never builds the link from request headers", async () => {
    await withGuest();
    await new Client({ host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" }).post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    expect(outbox[0].text).toContain("http://drey.test/signin/link/");
    expect(outbox[0].text).not.toContain("evil.example");

    const saved = process.env.DREY_PUBLIC_URL;
    delete process.env.DREY_PUBLIC_URL;
    try {
      expect((await new Client().get("/auth/email-link")).data.available).toBe(false);
      expect((await new Client({ host: "evil.example" }).post("/auth/email-link", { email: "ananya.kar@fastmail.com" })).status).toBe(404);
      expect(outbox).toHaveLength(1);
    } finally {
      process.env.DREY_PUBLIC_URL = saved;
    }
  });

  it("drops unsafe next paths", async () => {
    await withGuest();
    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com", next: "//evil.test/" });
    const r = await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) });
    expect(r.data.next).toBeNull();
  });

  it("drops next paths that browsers would turn into another site", async () => {
    await withGuest();
    for (const next of ["/\t/evil.test/", "/\n/evil.test", "/\\evil.test", "/a\\..\\/evil.test"]) {
      clearEmailLinkLimits();
      outbox = [];
      await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com", next });
      const r = await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) });
      expect(r.data.next).toBeNull();
    }
    clearEmailLinkLimits();
    outbox = [];
    await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com", next: "/b/photos/My Trip" });
    expect((await new Client().post("/auth/email-link/redeem", { token: tokenFrom(outbox[0]) })).data.next).toBe("/b/photos/My Trip");
  });

  it("answers normally when sending fails and writes the full expiry date", async () => {
    await withGuest();
    setEmailLinkSender(async (to, subject, text) => {
      outbox.push({ to, subject, text });
      throw new Error("mail server down");
    });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await new Client().post("/auth/email-link", { email: "ananya.kar@fastmail.com" });
    expect(r.status).toBe(200);
    await new Promise((done) => setTimeout(done, 0));
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
    expect(outbox[0].text).toMatch(/until (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4} at \d{1,2}:\d{2}\u00a0(AM|PM)/);
  });

  it("still asks for the two-step code after the link when two-step is on", async () => {
    const { owner } = await withGuest();
    const setup = await owner.post("/me/two-step/setup");
    const secret = setup.data.secret as string;
    expect((await owner.post("/me/two-step/confirm", { code: totpCode(secret) })).status).toBe(200);

    const visitor = new Client();
    await visitor.post("/auth/email-link", { email: "ritika@example.com", next: "/shared" });
    const done = await visitor.post("/auth/email-link/redeem", { token: tokenFrom(outbox[outbox.length - 1]) });
    expect(done.status).toBe(200);
    expect(done.data.twoStep.ticket).toBeTruthy();
    expect(done.data.next).toBe("/shared");
    expect((await visitor.get("/state")).data.me).toBeNull();

    const ok = await visitor.post("/auth/two-step", { ticket: done.data.twoStep.ticket, code: totpCode(secret, Date.now() + STEP_MS) });
    expect(ok.status).toBe(200);
    expect((await visitor.get("/state")).data.me.email).toBe("ritika@example.com");
  });
});
