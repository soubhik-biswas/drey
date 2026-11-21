import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { createResetLink } from "@/lib/auth";
import { base32Decode, base32Encode, hotp, STEP_MS, totpCode } from "@/lib/two-step";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
afterEach(() => {
  vi.useRealTimers();
});

const DAY = 86400_000;
const OWNER = { email: "ritika@example.com", password: "correct-horse-staple" };
const later = (steps: number) => Date.now() + steps * STEP_MS;

async function enrol(c: Client) {
  const setup = await c.post("/me/two-step/setup");
  expect(setup.status).toBe(200);
  expect(setup.data.uri).toMatch(/^otpauth:\/\/totp\//);
  const secret = setup.data.secret as string;
  const confirm = await c.post("/me/two-step/confirm", { code: totpCode(secret) });
  expect(confirm.status).toBe(200);
  return { secret, codes: confirm.data.codes as string[] };
}

async function passwordStep(c: Client, creds = OWNER) {
  const r = await c.post("/auth/signin", creds);
  expect(r.status).toBe(200);
  return r.data.twoStep?.ticket as string | undefined;
}

async function invite(owner: Client, bucketId: number, email: string, role: string) {
  fake.put("family-drive", "Wedding/haldi.jpg", "jpg");
  await scan(owner, bucketId);
  const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email, role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return guest;
}

describe("time-based codes", () => {
  it("matches the RFC 6238 test vector", () => {
    const secret = Buffer.from("12345678901234567890");
    expect(base32Decode(base32Encode(secret)).equals(secret)).toBe(true);
    expect(hotp(secret, Math.floor(59 / 30))).toBe("287082");
    expect(hotp(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(hotp(secret, Math.floor(20000000000 / 30))).toBe("353130");
  });
});

describe("two-step sign-in", () => {
  it("enrols, then asks for a code after the password", async () => {
    const { owner } = await setupOwner(fake);
    expect((await owner.get("/me/two-step")).data.enabled).toBe(false);
    const { secret, codes } = await enrol(owner);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    const status = (await owner.get("/me/two-step")).data;
    expect(status).toMatchObject({ enabled: true, recovery: { total: 10, left: 10 } });
    const stored = getDb().prepare("select code_hash from recovery_codes").all() as { code_hash: string }[];
    expect(stored.some((r) => codes.includes(r.code_hash))).toBe(false);
    const sealed = getDb().prepare("select secret_enc from two_step").get() as { secret_enc: string };
    expect(sealed.secret_enc).not.toContain(secret);

    const c = new Client();
    const ticket = await passwordStep(c);
    expect(ticket).toBeTruthy();
    expect((await c.get("/state")).data.me).toBeNull();
    const ok = await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(1)) });
    expect(ok.status).toBe(200);
    expect(ok.data.user.email).toBe(OWNER.email);
    expect((await c.get("/state")).data.me.role).toBe("owner");
    expect((await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(1)) })).data.error.code).toBe("two_step_expired");
  });

  it("refuses a wrong code and locks after repeated tries", async () => {
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    const c = new Client();
    const ticket = await passwordStep(c);
    const wrong = await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(10)) });
    expect(wrong.status).toBe(401);
    expect((await c.post("/auth/two-step", { ticket, code: "12ab" })).status).toBe(400);
    for (let i = 0; i < 4; i++) await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(20 + i)) });
    const locked = await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(1)) });
    expect(locked.status).toBe(429);
    expect((await c.get("/state")).data.me).toBeNull();
  });

  it("keeps the lockout for 15 minutes from the try that triggers it", async () => {
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    const c = new Client();
    const ticket = await passwordStep(c);
    for (let i = 0; i < 4; i++) await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(20 + i)) });
    getDb().prepare("update two_step set failed_until = ?").run(Date.now() + 60_000);
    expect((await c.post("/auth/two-step", { ticket, code: totpCode(secret, later(30)) })).status).toBe(401);
    const row = getDb().prepare("select failed_until from two_step").get() as { failed_until: number };
    expect(row.failed_until).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect((await c.post("/auth/two-step", { ticket, code: totpCode(secret) })).status).toBe(429);
  });

  it("refuses the same code twice in its time step", async () => {
    // A slow run could cross into the next time step between the two tries.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Math.floor(Date.now() / STEP_MS) * STEP_MS + 1000);
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    const a = new Client();
    const replayOfSetup = await a.post("/auth/two-step", { ticket: await passwordStep(a), code: totpCode(secret) });
    expect(replayOfSetup.status).toBe(401);
    expect(replayOfSetup.data.error.message).toMatch(/already used/);
    const code = totpCode(secret, later(1));
    expect((await a.post("/auth/two-step", { ticket: await passwordStep(a), code })).status).toBe(200);
    const b = new Client();
    expect((await b.post("/auth/two-step", { ticket: await passwordStep(b), code })).status).toBe(401);
  });

  it("lets each recovery code work once", async () => {
    const { owner } = await setupOwner(fake);
    const { codes } = await enrol(owner);
    const a = new Client();
    const first = await a.post("/auth/two-step", { ticket: await passwordStep(a), recoveryCode: codes[3].toLowerCase().replace("-", " ") });
    expect(first.status).toBe(200);
    expect(first.data.recoveryLeft).toBe(9);
    const b = new Client();
    expect((await b.post("/auth/two-step", { ticket: await passwordStep(b), recoveryCode: codes[3] })).status).toBe(401);
    const status = (await owner.get("/me/two-step")).data;
    expect(status.recovery.left).toBe(9);
    expect(status.recovery.used).toHaveLength(1);
  });

  it("makes new recovery codes only with a current code, cancelling the old ones", async () => {
    const { owner } = await setupOwner(fake);
    const { secret, codes } = await enrol(owner);
    expect((await owner.post("/me/two-step/recovery-codes", {})).status).toBe(400);
    const fresh = await owner.post("/me/two-step/recovery-codes", { code: totpCode(secret, later(1)) });
    expect(fresh.status).toBe(200);
    expect(fresh.data.codes).toHaveLength(10);
    const c = new Client();
    expect((await c.post("/auth/two-step", { ticket: await passwordStep(c), recoveryCode: codes[0] })).status).toBe(401);
    expect((await c.post("/auth/two-step", { ticket: await passwordStep(c), recoveryCode: fresh.data.codes[0] })).status).toBe(200);
  });

  it("trusts a computer for 30 days when asked", async () => {
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    const c = new Client();
    await c.post("/auth/two-step", { ticket: await passwordStep(c), code: totpCode(secret, later(1)), trust: true });
    expect(c.cookies.get("drey_trust")).toBeTruthy();
    await c.post("/auth/signout");
    const again = await c.post("/auth/signin", OWNER);
    expect(again.data.user.email).toBe(OWNER.email);
    expect(again.data.twoStep).toBeUndefined();
  });

  it("needs a current code to turn off", async () => {
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    expect((await owner.post("/me/two-step/off", {})).status).toBe(400);
    expect((await owner.post("/me/two-step/off", { code: totpCode(secret, later(10)) })).status).toBe(401);
    expect((await owner.post("/me/two-step/off", { code: totpCode(secret, later(1)) })).status).toBe(200);
    expect((await owner.get("/me/two-step")).data.enabled).toBe(false);
    expect(getDb().prepare("select count(*) as n from recovery_codes").get()).toEqual({ n: 0 });
    const c = new Client();
    expect((await c.post("/auth/signin", OWNER)).data.user.email).toBe(OWNER.email);
  });

  it("asks for the code after a password reset too", async () => {
    const { owner } = await setupOwner(fake);
    const { secret } = await enrol(owner);
    const token = createResetLink(1);
    const c = new Client();
    const r = await c.post(`/reset/${token}`, { password: "another-long-password" });
    expect(r.data.twoStep.ticket).toBeTruthy();
    expect((await c.get("/state")).data.me).toBeNull();
    expect((await c.post("/auth/two-step", { ticket: r.data.twoStep.ticket, code: totpCode(secret, later(1)) })).status).toBe(200);
  });

  it("signs straight in when two-step is off", async () => {
    await setupOwner(fake);
    const c = new Client();
    const r = await c.post("/auth/signin", OWNER);
    expect(r.data.user.email).toBe(OWNER.email);
    expect(r.data.twoStep).toBeUndefined();
  });
});

describe("two-step policy", () => {
  it("needs the owner to have it on before requiring it", async () => {
    const { owner } = await setupOwner(fake);
    const r = await owner.patch("/settings/two-step", { policy: "everyone", graceDays: 0 });
    expect(r.status).toBe(400);
    expect(r.data.error.code).toBe("owner_two_step_off");
    await enrol(owner);
    expect((await owner.patch("/settings/two-step", { policy: "sometimes" })).status).toBe(400);
    expect((await owner.patch("/settings/two-step", { graceDays: 5 })).status).toBe(400);
  });

  it("gives people a notice and grace period, then holds them to it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await enrol(owner);
    const guest = await invite(owner, bucketId, "dev@example.com", "viewer");
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);

    await owner.patch("/settings/two-step", { policy: "everyone", graceDays: 7 });
    const notice = (await guest.get("/me/two-step")).data;
    expect(notice).toMatchObject({ required: true, enabled: false, blocked: false });
    expect(notice.deadline).toBeGreaterThan(Date.now() + 6 * DAY);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);

    await owner.patch("/settings/two-step", { graceDays: 0 });
    const blocked = await guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`);
    expect(blocked.status).toBe(403);
    expect(blocked.data.error.code).toBe("two_step_required");
    expect((await guest.get("/me/two-step")).data.blocked).toBe(true);

    const people = (await owner.get("/settings/two-step")).data.people;
    expect(people.find((p: { email: string }) => p.email === "dev@example.com")).toMatchObject({ required: true, enabled: false });

    const { secret } = await enrol(guest);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
    expect((await guest.post("/me/two-step/off", { code: totpCode(secret, later(1)) })).status).toBe(403);
    expect((await owner.post("/me/two-step/off", { code: "123456" })).status).toBe(403);

    await owner.patch("/settings/two-step", { policy: "off" });
    expect((await guest.post("/me/two-step/off", { code: totpCode(secret, later(1)) })).status).toBe(200);
  });

  it("covers only editors under the editors policy", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await enrol(owner);
    const viewer = await invite(owner, bucketId, "view@example.com", "viewer");
    const editor = await invite(owner, bucketId, "edit@example.com", "editor");
    await owner.patch("/settings/two-step", { policy: "editors", graceDays: 0 });
    expect((await viewer.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
    expect((await editor.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);
  });

  it("gives someone who becomes an editor later their own grace period", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await enrol(owner);
    expect((await owner.patch("/settings/two-step", { policy: "editors", graceDays: 7 })).status).toBe(200);
    getDb().prepare("update meta set value = ? where key = 'two_step_since'").run(String(Date.now() - 30 * DAY));
    const editor = await invite(owner, bucketId, "late@example.com", "editor");
    const status = (await editor.get("/me/two-step")).data;
    expect(status.blocked).toBe(false);
    expect(status.deadline).toBeGreaterThan(Date.now() + 6 * DAY);
  });

  it("lets the owner turn it off for someone who lost their phone", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await enrol(owner);
    const guest = await invite(owner, bucketId, "dev@example.com", "viewer");
    await enrol(guest);
    const id = (getDb().prepare("select id from users where email = ?").get("dev@example.com") as { id: number }).id;
    expect((await guest.post(`/people/${id}/two-step/off`)).status).toBe(403);
    expect((await owner.post(`/people/${id}/two-step/off`)).status).toBe(200);
    const c = new Client();
    expect((await c.post("/auth/signin", { email: "dev@example.com", password: "long-enough-pass" })).data.user).toBeTruthy();
  });
});
