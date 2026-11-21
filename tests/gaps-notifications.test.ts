import { describe, expect, it, beforeEach, vi } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { checkBudget, estimate } from "@/lib/cost";
import { notify, notifyStorage } from "@/lib/notifications";
import { getOwner } from "@/lib/auth";
import { flushEmails, inQuietHours, minuteOfDay, quietLabel } from "@/lib/notification-mail";
import { getSettings } from "@/lib/settings";

const mail = vi.hoisted(() => ({ on: true, ok: true, sent: [] as { to: string; subject: string; text: string }[], during: null as null | (() => Promise<void>) }));

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...real,
    mailEnabled: () => mail.on,
    sendMail: async (to: string, subject: string, text: string) => {
      if (!mail.on) return false;
      const during = mail.during;
      mail.during = null;
      if (during) await during();
      if (!mail.ok) return false;
      mail.sent.push({ to, subject, text });
      return true;
    },
  };
});

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
  mail.on = true;
  mail.ok = true;
  mail.sent.length = 0;
  mail.during = null;
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const OWNER = "ritika@example.com";

const toOwner = () => mail.sent.filter((m) => m.to === OWNER);

async function withGuest(role = "uploader") {
  const { owner, bucketId } = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
  fake.put("family-drive", "Site photos/kitchen.jpg", "b");
  await scan(owner, bucketId);
  const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "ananya@example.com", role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  return { owner, guest, bucketId };
}

async function upload(c: Client, bucketId: number, name: string) {
  const up = await c.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: name, size: 3 });
  expect(up.status).toBe(200);
  fake.put("family-drive", `Wedding 2026/${name}`, "abc");
  expect((await c.post(`/uploads/${up.data.id}/complete`, {})).status).toBe(200);
}

type Pref = { type: string; inApp: boolean; email?: boolean; urgent?: boolean };

describe("notification preferences with email", () => {
  it("lists the new rows and an email choice for the owner only", async () => {
    const { owner, guest } = await withGuest();
    const r = await owner.get("/notifications/preferences");
    expect(r.status).toBe(200);
    const prefs = r.data.preferences as Pref[];
    expect(prefs.map((p) => p.type)).toEqual(["upload", "album_add", "invite_accepted", "share_ending", "access_request", "storage", "budget", "big_delete", "guard"]);
    expect(Object.fromEntries(prefs.map((p) => [p.type, p.email]))).toEqual({
      upload: false,
      album_add: true,
      invite_accepted: false,
      share_ending: false,
      access_request: true,
      storage: true,
      budget: true,
      big_delete: true,
      guard: true,
    });
    expect(prefs.find((p) => p.type === "storage")?.urgent).toBe(true);
    expect(prefs.find((p) => p.type === "guard")?.urgent).toBe(true);
    expect(r.data.email).toMatchObject({ available: true, quiet: { on: false, start: 22 * 60, end: 7 * 60 } });

    const g = await guest.get("/notifications/preferences");
    expect(g.data.email).toBeNull();
    expect((g.data.preferences as Pref[]).every((p) => p.email === undefined)).toBe(true);
    expect((await guest.patch("/notifications/preferences", { type: "share_received", email: true })).status).toBe(400);
    expect((await guest.patch("/notifications/preferences", { quiet: { on: true } })).status).toBe(400);
    expect((await guest.patch("/notifications/preferences", { type: "budget", inApp: false })).status).toBe(400);
  });

  it("validates and saves email choices, keeping the in-app choice apart", async () => {
    const { owner } = await withGuest();
    expect((await owner.patch("/notifications/preferences", { type: "upload", email: "yes" })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { type: "nope", email: true })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { type: "upload" })).status).toBe(400);
    await owner.patch("/notifications/preferences", { type: "upload", inApp: false });
    const r = await owner.patch("/notifications/preferences", { type: "upload", email: true });
    expect(r.status).toBe(200);
    expect((r.data.preferences as Pref[]).find((p) => p.type === "upload")).toMatchObject({ inApp: false, email: true });
    const back = await owner.patch("/notifications/preferences", { type: "upload", inApp: true });
    expect((back.data.preferences as Pref[]).find((p) => p.type === "upload")).toMatchObject({ inApp: true, email: true });
  });

  it("shares the budget email switch with the protection settings", async () => {
    const { owner } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "budget", email: false });
    expect((await owner.get("/protection")).data.protection.budgetEmail).toBe(false);
    await owner.patch("/protection", { budgetEmail: true });
    const prefs = (await owner.get("/notifications/preferences")).data.preferences as Pref[];
    expect(prefs.find((p) => p.type === "budget")?.email).toBe(true);
  });

  it("says when email isn't set up", async () => {
    const { owner } = await withGuest();
    mail.on = false;
    expect((await owner.get("/notifications/preferences")).data.email.available).toBe(false);
  });
});

describe("quiet hours", () => {
  it("validates the window", async () => {
    const { owner } = await withGuest();
    expect((await owner.patch("/notifications/preferences", { quiet: { on: "yes" } })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { quiet: { start: 600, end: 600 } })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { quiet: { start: 601 } })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { quiet: { start: 1440 } })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { quiet: "on" })).status).toBe(400);
    const r = await owner.patch("/notifications/preferences", { quiet: { on: true, start: 23 * 60, end: 6 * 60 + 30 } });
    expect(r.status).toBe(200);
    expect(r.data.email.quiet).toEqual({ on: true, start: 1380, end: 390 });
    expect(typeof r.data.email.quietNow).toBe("boolean");
  });

  it("works across midnight in the owner's time zone", () => {
    const q = { on: true, start: 22 * 60, end: 7 * 60 };
    const at = (h: number, m = 0) => Date.UTC(2026, 10, 21, h, m);
    expect(inQuietHours(at(23), q, "UTC")).toBe(true);
    expect(inQuietHours(at(6, 59), q, "UTC")).toBe(true);
    expect(inQuietHours(at(7), q, "UTC")).toBe(false);
    expect(inQuietHours(at(12), q, "UTC")).toBe(false);
    expect(inQuietHours(at(17), q, "Asia/Kolkata")).toBe(true);
    expect(inQuietHours(at(12), { on: true, start: 9 * 60, end: 17 * 60 }, "UTC")).toBe(true);
    expect(inQuietHours(at(23), { ...q, on: false }, "UTC")).toBe(false);
    expect(minuteOfDay(at(0, 30), "UTC")).toBe(30);
    expect(quietLabel(q)).toBe("10:00 PM to 7:00 AM");
  });
});

describe("batched notification emails", () => {
  it("gathers a burst into one email and sends at most one per type an hour", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "upload", email: true });
    await upload(guest, bucketId, "reception-1.jpg");
    await upload(guest, bucketId, "reception-2.jpg");
    await upload(guest, bucketId, "reception-3.jpg");
    const start = Date.now();
    expect(await flushEmails(start)).toBe(0);
    expect(await flushEmails(start + 3 * MINUTE)).toBe(1);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0].subject).toBe("Sen Home: Ananya Kar added 3 files to “Wedding 2026”");
    expect(toOwner()[0].text).toContain("http://drey.test/b/family-drive/Wedding%202026");
    expect(toOwner()[0].text).toContain("http://drey.test/account#notifications");

    const other = new Client();
    const s = await owner.post("/shares", { bucket: bucketId, target: "Site photos/", kind: "user", email: "dev@example.com", role: "uploader", endsAt: Date.now() + 10 * DAY });
    await other.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
    const up = await other.post("/uploads/start", { bucket: bucketId, prefix: "Site photos/", path: "tiles.jpg", size: 3 });
    fake.put("family-drive", "Site photos/tiles.jpg", "abc");
    await other.post(`/uploads/${up.data.id}/complete`, {});
    expect(await flushEmails(start + 30 * MINUTE)).toBe(0);
    expect(await flushEmails(start + 64 * MINUTE)).toBe(1);
    expect(toOwner()).toHaveLength(2);
    expect(toOwner()[1].subject).toBe("Sen Home: Dev Sen added “tiles.jpg” to “Site photos”");
    expect(await flushEmails(start + 3 * HOUR)).toBe(0);
  });

  it("emails a type even when it's hidden in Drey, and never one that's switched off", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "upload", inApp: false, email: true });
    await upload(guest, bucketId, "a.jpg");
    expect((await owner.get("/notifications")).data.notifications.some((n: { type: string }) => n.type === "upload")).toBe(false);
    await flushEmails(Date.now() + 3 * MINUTE);
    expect(toOwner()).toHaveLength(1);

    await owner.patch("/notifications/preferences", { type: "upload", email: false });
    await upload(guest, bucketId, "b.jpg");
    expect(await flushEmails(Date.now() + 2 * HOUR)).toBe(0);
    expect(toOwner()).toHaveLength(1);
  });

  it("drops what was waiting when the owner switches a type off before it goes", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "upload", email: true });
    await upload(guest, bucketId, "a.jpg");
    await owner.patch("/notifications/preferences", { type: "upload", email: false });
    expect(await flushEmails(Date.now() + 3 * MINUTE)).toBe(0);
    expect((getDb().prepare("select count(*) as n from notification_mail where sent_at is null").get() as { n: number }).n).toBe(0);
  });

  it("holds ordinary emails in quiet hours but lets urgent ones through", async () => {
    const { owner, guest, bucketId } = await withGuest();
    const m = minuteOfDay(Date.now(), getSettings().timeZone);
    const start = Math.floor(m / 15) * 15;
    await owner.patch("/notifications/preferences", { quiet: { on: true, start, end: (start + 120) % 1440 } });
    await owner.patch("/notifications/preferences", { type: "upload", email: true });
    await upload(guest, bucketId, "a.jpg");
    notifyStorage(bucketId, "unreachable", "Timed out");
    expect(await flushEmails(Date.now() + 3 * MINUTE)).toBe(1);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0].subject).toBe("Sen Home: family-drive can’t be reached: Timed out");
    expect(toOwner()[0].text).toContain("unless it’s urgent");

    await owner.patch("/notifications/preferences", { quiet: { on: false } });
    expect(await flushEmails(Date.now() + 4 * MINUTE)).toBe(1);
    expect(toOwner()[1].subject).toContain("added “a.jpg”");
  });

  it("keeps an upload that lands while an email is going out for the next email", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "upload", email: true });
    await upload(guest, bucketId, "a.jpg");
    mail.during = () => upload(guest, bucketId, "b.jpg");
    const start = Date.now();
    expect(await flushEmails(start + 3 * MINUTE)).toBe(1);
    expect(toOwner()[0].subject).toContain("added “a.jpg”");
    expect(await flushEmails(start + 30 * MINUTE)).toBe(0);
    expect(await flushEmails(start + 64 * MINUTE)).toBe(1);
    expect(toOwner()[1].subject).toContain("added “b.jpg”");
  });

  it("keeps a failed email waiting with everything that arrived meanwhile", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/notifications/preferences", { type: "upload", email: true });
    await upload(guest, bucketId, "a.jpg");
    mail.ok = false;
    mail.during = () => upload(guest, bucketId, "b.jpg");
    const start = Date.now();
    expect(await flushEmails(start + 3 * MINUTE)).toBe(0);
    mail.ok = true;
    expect(await flushEmails(start + 20 * MINUTE)).toBe(1);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0].subject).toBe("Sen Home: 2 updates about files added to your folders");
    expect(toOwner()[0].text).toContain("added “a.jpg”");
    expect(toOwner()[0].text).toContain("added “b.jpg”");
  });

  it("keeps the subject on one line when a message has line breaks", async () => {
    const { guest, bucketId } = await withGuest("viewer");
    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/", message: "Hi\r\nBcc: x@example.com\n\nThanks 🙏 ".repeat(20) });
    await flushEmails(Date.now());
    const sent = toOwner().filter((m) => m.subject.includes("asked for access"));
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).not.toMatch(/[\r\n]/);
    expect(Array.from(sent[0].subject).length).toBeLessThanOrEqual(178);
    expect(sent[0].subject).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("backs off when sending fails and tries again later", async () => {
    const { bucketId } = await withGuest();
    mail.ok = false;
    notifyStorage(bucketId, "unreachable", "Timed out");
    const t = Date.now();
    expect(await flushEmails(t)).toBe(0);
    mail.ok = true;
    expect(await flushEmails(t + MINUTE)).toBe(0);
    expect(await flushEmails(t + 16 * MINUTE)).toBe(1);
  });
});

describe("who can use the notification settings", () => {
  it("turns away API tokens and signed-out visitors", async () => {
    const { owner } = await withGuest();
    const t = await owner.post("/tokens", { name: "backup-script", role: "editor" });
    const script = new Client({ authorization: `Bearer ${t.data.token}` });
    const visitor = new Client();
    for (const c of [script, visitor]) {
      expect((await c.get("/notifications")).status).toBe(401);
      expect((await c.get("/notifications/preferences")).status).toBe(401);
      expect((await c.patch("/notifications/preferences", { quiet: { on: true } })).status).toBe(401);
      expect((await c.get("/access/requests")).status).not.toBe(200);
    }
  });
});

describe("access requests in the notification centre", () => {
  it("notifies the owner, counts open requests and clears once answered", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    const ask = await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/", message: "For the tiles" });
    expect(ask.status).toBe(200);

    const list = await owner.get("/notifications");
    expect(list.data.requests).toBe(1);
    expect((await owner.get("/notifications/unread")).data.requests).toBe(1);
    expect((await guest.get("/notifications/unread")).data.requests).toBeNull();
    const n = list.data.notifications[0];
    expect(n).toMatchObject({ type: "access_request", name: "Ananya Kar", email: "ananya@example.com", targetName: "Site photos", status: "open", message: "For the tiles", readAt: null });

    await flushEmails(Date.now());
    const sent = toOwner().filter((m) => m.subject.includes("asked for access"));
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("http://drey.test/notifications?tab=requests");

    expect((await guest.post(`/access/requests/${n.requestId}/approve`, { role: "viewer", endsAt: Date.now() + DAY })).status).toBe(403);
    const ok = await owner.post(`/access/requests/${n.requestId}/approve`, { role: "viewer", endsAt: Date.now() + 30 * DAY });
    expect(ok.status).toBe(200);
    const after = await owner.get("/notifications");
    expect(after.data.requests).toBe(0);
    expect(after.data.notifications[0]).toMatchObject({ type: "access_request", status: "approved" });
    expect(after.data.notifications[0].readAt).not.toBeNull();
  });

  it("marks a declined request's notification read", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    const n = (await owner.get("/notifications")).data.notifications[0];
    expect((await owner.post(`/access/requests/${n.requestId}/decline`)).status).toBe(200);
    const after = (await owner.get("/notifications")).data.notifications[0];
    expect(after).toMatchObject({ status: "declined" });
    expect(after.readAt).not.toBeNull();
  });

  it("returns only newer items for live updates", async () => {
    const { owner, guest, bucketId } = await withGuest();
    notifyStorage(bucketId, "unreachable", "one");
    const first = (await owner.get("/notifications")).data.notifications[0].id as number;
    expect((await owner.get(`/notifications?after=${first}`)).data.notifications).toEqual([]);
    await upload(guest, bucketId, "new.jpg");
    const newer = await owner.get(`/notifications?after=${first}`);
    expect(newer.data.notifications.map((x: { type: string }) => x.type)).toEqual(["upload"]);
    notify(getOwner()!.id, "storage", { bucketId, bucketName: "family-drive", reason: "scan", error: "two" });
    const page = (await owner.get(`/notifications?after=${first}&limit=1`)).data.notifications;
    expect(page.map((x: { type: string }) => x.type)).toEqual(["upload"]);
    const rest = (await owner.get(`/notifications?after=${page[0].id}&limit=1`)).data.notifications;
    expect(rest.map((x: { type: string }) => x.type)).toEqual(["storage"]);
    expect((await owner.get(`/notifications?after=${first}&before=${first + 5}`)).status).toBe(400);
    expect((await owner.get("/notifications?after=zero")).status).toBe(400);
  });
});

describe("cost guard notifications", () => {
  it("raises a budget warning in Drey and by email", async () => {
    const { owner, bucketId } = await withGuest();
    fake.put("family-drive", "big.bin", "x");
    await scan(owner, bucketId);
    getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(1000 * GB, bucketId, "big.bin");
    await owner.patch("/protection", { budgetUsd: estimate().usd / 0.9 });
    expect(await checkBudget()).toBe("near");
    const n = (await owner.get("/notifications")).data.notifications[0];
    expect(n).toMatchObject({ type: "budget", level: "near" });
    expect(n.budget).toBeGreaterThan(n.usd);
    await flushEmails(Date.now());
    expect(toOwner().filter((m) => m.subject.includes("storage estimate"))).toHaveLength(1);
    await checkBudget();
    expect((await owner.get("/notifications")).data.notifications.filter((x: { type: string }) => x.type === "budget")).toHaveLength(1);
  });

  it("skips the budget email when it's switched off", async () => {
    const { owner, bucketId } = await withGuest();
    fake.put("family-drive", "big.bin", "x");
    await scan(owner, bucketId);
    getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(1000 * GB, bucketId, "big.bin");
    await owner.patch("/protection", { budgetUsd: estimate().usd / 2, budgetEmail: false });
    expect(await checkBudget()).toBe("over");
    expect((await owner.get("/notifications")).data.notifications[0]).toMatchObject({ type: "budget", level: "over" });
    await flushEmails(Date.now());
    expect(toOwner()).toHaveLength(0);
  });

  it("tells the owner when someone else's big deletion is paused", async () => {
    const { owner, guest, bucketId } = await withGuest("editor");
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Wedding 2026/p${i}.jpg`, "x");
    await scan(owner, bucketId);
    await owner.patch("/protection", { deleteFiles: 10 });

    const mine = await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/"] });
    expect(mine.status).toBe(409);
    expect((await owner.get("/notifications")).data.notifications.some((n: { type: string }) => n.type === "big_delete")).toBe(false);

    const theirs = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/"] });
    expect(theirs.status).toBe(409);
    await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/"], confirm: "delete 2" });
    const list = (await owner.get("/notifications")).data.notifications.filter((n: { type: string }) => n.type === "big_delete");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ actor: "Ananya Kar", files: 13, targetName: "Wedding 2026", targetType: "folder" });
    expect((await guest.get("/notifications")).data.notifications.some((n: { type: string }) => n.type === "big_delete")).toBe(false);

    const t = await owner.post("/tokens", { name: "cleanup-script", role: "editor" });
    const script = new Client({ authorization: `Bearer ${t.data.token}` });
    expect((await script.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/"] })).status).toBe(409);
    const both = (await owner.get("/notifications")).data.notifications.filter((n: { type: string }) => n.type === "big_delete");
    expect(both.map((n: { actor: string }) => n.actor)).toEqual(["cleanup-script", "Ananya Kar"]);

    await flushEmails(Date.now());
    const sent = toOwner().filter((m) => m.subject.includes("big deletions paused"));
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Ananya Kar tried to delete 13 files");
    expect(sent[0].text).toContain("cleanup-script tried to delete 13 files");
  });
});
