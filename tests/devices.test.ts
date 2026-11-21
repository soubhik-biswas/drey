import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { closeDb, getDb, MIGRATIONS } from "@/lib/db";
import { parseDevice } from "@/lib/devices";
import { sha256 } from "@/lib/crypto";

const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const DAY = 86400_000;

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
afterEach(() => {
  vi.useRealTimers();
});

async function ownerOn(ua: string, ip: string) {
  const c = new Client({ "user-agent": ua, "x-forwarded-for": ip });
  const r = await c.post("/auth/signin", { email: "ritika@example.com", password: "correct-horse-staple" });
  expect(r.status).toBe(200);
  return c;
}

async function guestOf(owner: Client, bucketId: number, email: string, ua = MAC_CHROME) {
  const s = await owner.post("/shares", { bucket: bucketId, target: "", kind: "user", email, role: "viewer", endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  const guest = new Client({ "user-agent": ua });
  const a = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
  expect(a.status).toBe(200);
  return guest;
}

describe("device names", () => {
  it("reads common browsers and systems", () => {
    expect(parseDevice(MAC_CHROME)).toEqual({ name: "Chrome on macOS", kind: "desktop" });
    expect(parseDevice(IPHONE_SAFARI)).toEqual({ name: "Safari on iPhone", kind: "phone" });
    expect(parseDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0").name).toBe(
      "Edge on Windows",
    );
    expect(parseDevice("Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0").name).toBe("Firefox on Linux");
    expect(parseDevice("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")).toEqual({
      name: "Chrome on Android",
      kind: "phone",
    });
    expect(parseDevice("Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1")).toEqual({
      name: "Chrome on iPad",
      kind: "tablet",
    });
    expect(parseDevice("curl/8.7.1").name).toBe("curl");
    expect(parseDevice("node")).toEqual({ name: "Script", kind: "other" });
    expect(parseDevice(null)).toEqual({ name: "Unknown device", kind: "other" });
  });
});

describe("signed-in devices", () => {
  it("lists this account's devices with the current one first", async () => {
    const { owner } = await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    await ownerOn(IPHONE_SAFARI, "198.51.100.7");

    const r = await mac.get("/me/sessions");
    expect(r.status).toBe(200);
    const sessions = r.data.sessions as { id: string; device: string; ip: string | null; current: boolean; createdAt: number; lastSeenAt: number }[];
    expect(sessions).toHaveLength(3);
    expect(sessions[0]).toMatchObject({ device: "Chrome on macOS", kind: "desktop", ip: "203.0.113.5", current: true });
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions.map((s) => s.device)).toContain("Safari on iPhone");
    expect(sessions.every((s) => s.createdAt > 0 && s.lastSeenAt >= s.createdAt)).toBe(true);

    const hashes = (getDb().prepare("select id from sessions").all() as { id: string }[]).map((x) => x.id);
    for (const s of sessions) expect(hashes).not.toContain(s.id);
    expect(sha256(owner.cookies.get("drey_session")!)).not.toBe(sessions[0].id);

    expect((await new Client().get("/me/sessions")).status).toBe(401);
  });

  it("updates last seen at most once a minute", async () => {
    await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    const first = (await mac.get("/me/sessions")).data.sessions[0].lastSeenAt as number;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(first + 30_000);
    expect((await mac.get("/me/sessions")).data.sessions[0].lastSeenAt).toBe(first);
    vi.setSystemTime(first + 90_000);
    await mac.get("/state");
    expect((await mac.get("/me/sessions")).data.sessions[0].lastSeenAt).toBe(first + 90_000);
  });

  it("signs out another device so its session stops working", async () => {
    await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    const phone = await ownerOn(IPHONE_SAFARI, "198.51.100.7");
    const target = (await mac.get("/me/sessions")).data.sessions.find((s: { device: string }) => s.device === "Safari on iPhone");

    const r = await mac.del(`/me/sessions/${target.id}`);
    expect(r.status).toBe(200);
    expect(r.data.signedOut).toBe(false);
    expect(r.data.sessions.map((s: { id: string }) => s.id)).not.toContain(target.id);
    expect((await phone.get("/me/sessions")).status).toBe(401);
    expect((await phone.get("/state")).data.me).toBeNull();
    expect((await mac.get("/me/sessions")).status).toBe(200);

    const logged = (await mac.get("/activity?action=auth.signout")).data.items[0];
    expect(logged).toMatchObject({ action: "auth.signout-device" });
    expect(JSON.parse(logged.detail)).toEqual({ device: "Safari on iPhone" });

    expect((await mac.del(`/me/sessions/${target.id}`)).status).toBe(404);
    expect((await mac.del("/me/sessions/not-a-real-id")).status).toBe(404);
    expect((await mac.del(`/me/sessions/${encodeURIComponent("' or 1=1 --")}`)).status).toBe(404);
  });

  it("signing out the current device clears its cookie", async () => {
    await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    const me = (await mac.get("/me/sessions")).data.sessions.find((s: { current: boolean }) => s.current);
    const r = await mac.del(`/me/sessions/${me.id}`);
    expect(r.data.signedOut).toBe(true);
    expect(mac.cookies.has("drey_session")).toBe(false);
    expect((await mac.get("/me/sessions")).status).toBe(401);
  });

  it("cannot sign out someone else's device", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const guest = await guestOf(owner, bucketId, "dev@example.com", IPHONE_SAFARI);
    const ownerSession = (await owner.get("/me/sessions")).data.sessions[0];
    const guestSessions = (await guest.get("/me/sessions")).data.sessions;
    expect(guestSessions).toHaveLength(1);
    expect(guestSessions[0]).toMatchObject({ device: "Safari on iPhone", current: true });
    expect(guestSessions.map((s: { id: string }) => s.id)).not.toContain(ownerSession.id);

    expect((await guest.del(`/me/sessions/${ownerSession.id}`)).status).toBe(404);
    expect((await owner.get("/me/sessions")).status).toBe(200);
    expect((await owner.del(`/me/sessions/${guestSessions[0].id}`)).status).toBe(404);
    expect((await guest.get("/me/sessions")).status).toBe(200);

    expect((await guest.post("/me/sessions/signout-others")).data.count).toBe(0);
    expect((await owner.get("/me/sessions")).status).toBe(200);
  });

  it("signs out everywhere else and keeps this device", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    const phone = await ownerOn(IPHONE_SAFARI, "198.51.100.7");
    const guest = await guestOf(owner, bucketId, "dev@example.com");

    const r = await mac.post("/me/sessions/signout-others");
    expect(r.status).toBe(200);
    expect(r.data.count).toBe(2);
    expect(r.data.sessions).toHaveLength(1);
    expect(r.data.sessions[0]).toMatchObject({ device: "Chrome on macOS", current: true });
    expect((await mac.get("/me/sessions")).status).toBe(200);
    expect((await phone.get("/me/sessions")).status).toBe(401);
    expect((await owner.get("/me/sessions")).status).toBe(401);
    expect((await guest.get("/me/sessions")).status).toBe(200);

    const acts = await mac.get("/activity?action=auth.signout");
    expect(acts.data.items[0]).toMatchObject({ action: "auth.signout-others" });
    expect(JSON.parse(acts.data.items[0].detail)).toEqual({ devices: 2 });
  });

  it("refuses cross-site sign-out requests", async () => {
    await setupOwner(fake);
    const mac = await ownerOn(MAC_CHROME, "203.0.113.5");
    mac.headers.origin = "https://evil.example";
    expect((await mac.post("/me/sessions/signout-others")).status).toBe(403);
  });

  it("refuses API tokens and leaves sessions alone", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const t = await owner.post("/tokens", { name: "backup-script", role: "editor", bucket: bucketId, prefix: "" });
    expect(t.status).toBe(200);
    const bot = new Client({ authorization: `Bearer ${t.data.token}` });
    const mine = (await owner.get("/me/sessions")).data.sessions[0];

    expect((await bot.get("/me/sessions")).status).toBe(401);
    expect((await bot.del(`/me/sessions/${mine.id}`)).status).toBe(401);
    expect((await bot.post("/me/sessions/signout-others")).status).toBe(401);
    expect((await owner.get("/me/sessions")).status).toBe(200);
  });
});

describe("upgrading an older database", () => {
  it("gives existing sessions a public id and a last seen time", () => {
    closeDb();
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "drey-upgrade-")), "drey.db");
    const at = MIGRATIONS.findIndex((m) => m.includes("add column public_id"));
    const old = new DatabaseSync(file);
    for (const m of MIGRATIONS.slice(0, at)) old.exec(m);
    old.exec(`create table schema_version (version integer not null); insert into schema_version values (${at});`);
    old.exec("insert into users (id, email, name, role, created_at) values (1, 'ritika@example.com', 'Ritika Sen', 'owner', 1000)");
    old.exec("insert into sessions (id, user_id, created_at, expires_at) values ('hash-a', 1, 5000, 9e15), ('hash-b', 1, 6000, 9e15)");
    old.close();

    process.env.DREY_DB_FILE = file;
    try {
      const rows = getDb().prepare("select id, public_id, last_seen_at, created_at from sessions order by id").all() as {
        id: string;
        public_id: string;
        last_seen_at: number;
        created_at: number;
      }[];
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => /^[0-9a-f]{32}$/.test(r.public_id) && r.last_seen_at === r.created_at)).toBe(true);
      expect(rows[0].public_id).not.toBe(rows[1].public_id);
    } finally {
      closeDb();
      delete process.env.DREY_DB_FILE;
    }
  });
});
