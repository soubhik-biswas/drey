import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { networkText, parseIp, parseNetwork } from "@/lib/blocked-addresses";
import { sendReviewReminder } from "@/lib/access-review";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[] }));
vi.mock("nodemailer", () => {
  const createTransport = () => ({ sendMail: async (m: { to: string; subject: string }) => void mail.sent.push({ to: m.to, subject: m.subject }) });
  return { default: { createTransport }, createTransport };
});

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
  mail.sent = [];
});
afterEach(() => {
  delete process.env.SMTP_URL;
});

async function guestOf(owner: Client, bucketId: number) {
  const s = await owner.post("/shares", { bucket: bucketId, target: "Site photos/", kind: "user", email: "pritam@example.com", role: "editor", endsAt: Date.now() + 10 * 86400_000 });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Pritam", password: "long-enough-pass" });
  return guest;
}

const DAY = 86400_000;
const MB = 1024 ** 2;

async function drive() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi.jpg", "jpg");
  fake.put("family-drive", "Site photos/kitchen.jpg", "a");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

async function link(owner: Client, bucketId: number, target = "Wedding 2026/") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "link", role: "viewer", endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  return { token: s.data.url.split("/l/")[1] as string, shareId: s.data.share.id as number };
}

async function fileRequest(owner: Client, bucketId: number, extra: Record<string, unknown> = {}) {
  const made = await owner.post("/file-requests", { bucket: bucketId, target: "Wedding 2026/", title: "Reception photos", endsAt: Date.now() + 14 * DAY, ...extra });
  expect(made.status).toBe(200);
  return { id: made.data.request.id as number, token: new URL(made.data.url).pathname.split("/").pop()!, request: made.data.request };
}

async function startSend(c: Client, token: string, name: string, size: number) {
  return c.post(`/requests/${token}/uploads/start`, { path: name, size });
}

async function send(c: Client, token: string, name: string, size: number) {
  const start = await startSend(c, token, name, size);
  if (start.status !== 200) return { start, done: null };
  const key = decodeURIComponent(new URL(start.data.url).pathname.split("/").slice(2).join("/"));
  fake.put("family-drive", key, "x".repeat(size));
  const done = await c.post(`/requests/${token}/uploads/${start.data.id}/complete`, {});
  return { start, done, key };
}

describe("changing a file request after it is made", () => {
  it("adds, changes and removes the password, and old unlocks stop working", async () => {
    const { owner, bucketId } = await drive();
    const { id, token } = await fileRequest(owner, bucketId);
    const guest = new Client();
    expect((await guest.get(`/requests/${token}`)).data).toMatchObject({ needsPassword: false, unlocked: true });

    const on = await owner.patch(`/file-requests/${id}`, { password: "mehendi" });
    expect(on.status).toBe(200);
    expect(on.data.request.hasPassword).toBe(true);
    expect((await guest.get(`/requests/${token}`)).data).toMatchObject({ needsPassword: true, unlocked: false });
    expect((await guest.post(`/requests/${token}/unlock`, { password: "mehendi" })).status).toBe(200);
    expect((await guest.get(`/requests/${token}`)).data.unlocked).toBe(true);

    await owner.patch(`/file-requests/${id}`, { password: "sangeet" });
    expect((await guest.get(`/requests/${token}`)).data.unlocked).toBe(false);
    expect((await guest.post(`/requests/${token}/unlock`, { password: "mehendi" })).status).toBe(401);
    expect((await guest.post(`/requests/${token}/unlock`, { password: "sangeet" })).status).toBe(200);

    expect((await owner.patch(`/file-requests/${id}`, { password: "   " })).data.error.code).toBe("password_empty");
    expect((await owner.patch(`/file-requests/${id}`, { password: 42 })).status).toBe(400);
    const off = await owner.patch(`/file-requests/${id}`, { password: null });
    expect(off.data.request.hasPassword).toBe(false);
    expect((await new Client().get(`/requests/${token}`)).data).toMatchObject({ needsPassword: false, unlocked: true });
  });

  it("changes the size limit and end date, and keeps them consistent with the total", async () => {
    const { owner, bucketId } = await drive();
    const { id, token } = await fileRequest(owner, bucketId);
    const guest = new Client();
    await guest.post(`/requests/${token}/visit`, { name: "Neha" });
    expect((await startSend(guest, token, "big.mov", 3 * MB)).status).toBe(200);

    const limited = await owner.patch(`/file-requests/${id}`, { maxFileBytes: 2 * MB });
    expect(limited.data.request.maxFileBytes).toBe(2 * MB);
    expect((await startSend(guest, token, "big2.mov", 3 * MB)).data.error.code).toBe("too_large");
    expect((await owner.patch(`/file-requests/${id}`, { maxFileBytes: 10 })).status).toBe(400);

    expect((await owner.patch(`/file-requests/${id}`, { maxTotalBytes: MB })).data.error.code).toBe("total_below_file_limit");
    expect((await owner.patch(`/file-requests/${id}`, { maxTotalBytes: 50 * MB })).data.request.maxTotalBytes).toBe(50 * MB);
    expect((await owner.patch(`/file-requests/${id}`, { maxFileBytes: 60 * MB })).data.error.code).toBe("total_below_file_limit");
    const cleared = await owner.patch(`/file-requests/${id}`, { maxFileBytes: null, maxTotalBytes: null });
    expect(cleared.data.request).toMatchObject({ maxFileBytes: null, maxTotalBytes: null });

    const ends = Date.now() + 40 * DAY;
    const moved = await owner.patch(`/file-requests/${id}`, { endsAt: ends });
    expect(moved.data.request.endsAt).toBe(ends);

    const before = (await owner.get("/file-requests")).data.requests[0];
    expect((await owner.patch(`/file-requests/${id}`, { endsAt: Date.now() + DAY, maxFileBytes: 10 })).status).toBe(400);
    expect((await owner.get("/file-requests")).data.requests[0].endsAt).toBe(before.endsAt);

    await owner.del(`/file-requests/${id}`);
    expect((await owner.patch(`/file-requests/${id}`, { password: "late" })).status).toBe(400);
  });

  it("only lets the owner change a request", async () => {
    const { owner, bucketId } = await drive();
    const { id, token } = await fileRequest(owner, bucketId);
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "arnab@example.com", role: "editor", endsAt: Date.now() + DAY });
    const guest = new Client();
    await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Arnab", password: "long-enough-pass" });
    expect((await guest.patch(`/file-requests/${id}`, { password: null })).status).toBe(403);
    expect((await new Client().patch(`/file-requests/${id}`, { maxTotalBytes: null })).status).toBe(401);
    expect((await new Client({ "x-drey-link": token }).patch(`/file-requests/${id}`, { maxTotalBytes: null })).status).not.toBe(200);
  });
});

describe("a total size cap on a file request", () => {
  it("is set when the request is made and shown to visitors as room left", async () => {
    const { owner, bucketId } = await drive();
    expect((await owner.post("/file-requests", { bucket: bucketId, target: "Wedding 2026/", endsAt: Date.now() + DAY, maxTotalBytes: 10 })).status).toBe(400);
    expect(
      (await owner.post("/file-requests", { bucket: bucketId, target: "Wedding 2026/", endsAt: Date.now() + DAY, maxFileBytes: 5 * MB, maxTotalBytes: 2 * MB })).data.error.code,
    ).toBe("total_below_file_limit");
    const { token, request } = await fileRequest(owner, bucketId, { maxTotalBytes: 3 * MB });
    expect(request.maxTotalBytes).toBe(3 * MB);
    const info = await new Client().get(`/requests/${token}`);
    expect(info.data).toMatchObject({ maxTotalBytes: 3 * MB, roomLeft: 3 * MB });
  });

  it("refuses files that would go over the total, counting uploads still in flight", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await fileRequest(owner, bucketId, { maxTotalBytes: 2 * MB });
    const neha = new Client();
    await neha.post(`/requests/${token}/visit`, { name: "Neha" });
    const first = await send(neha, token, "a.jpg", MB);
    expect(first.done!.status).toBe(200);
    expect((await neha.get(`/requests/${token}`)).data.roomLeft).toBe(MB);

    const pending = await startSend(neha, token, "b.jpg", MB / 2);
    expect(pending.status).toBe(200);
    expect((await neha.get(`/requests/${token}`)).data.roomLeft).toBe(MB / 2);
    const over = await startSend(neha, token, "c.jpg", MB);
    expect(over.status).toBe(413);
    expect(over.data.error).toMatchObject({ code: "request_full", roomLeft: MB / 2 });

    await neha.post(`/requests/${token}/uploads/${pending.data.id}/abort`);
    expect((await neha.get(`/requests/${token}`)).data.roomLeft).toBe(MB);
    expect((await send(neha, token, "d.jpg", MB)).done!.status).toBe(200);
    const full = await startSend(new Client(), token, "e.jpg", 1);
    expect(full.status).not.toBe(200);
    const again = await startSend(neha, token, "e.jpg", 1);
    expect(again.data.error.code).toBe("request_full");
    expect(again.data.error.message).toContain("full");
  });

  it.each([true, false])("removes a file that finishes after the request filled up meanwhile (versioning %s)", async (versioning) => {
    const { owner, bucketId } = await setupOwner(fake, { versioning });
    fake.put("family-drive", "Wedding 2026/haldi.jpg", "jpg");
    await scan(owner, bucketId);
    const { id, token } = await fileRequest(owner, bucketId, { maxFileBytes: null, maxTotalBytes: null });
    const neha = new Client();
    await neha.post(`/requests/${token}/visit`, { name: "Neha" });
    const start = await startSend(neha, token, "late.jpg", MB);
    expect(start.status).toBe(200);
    await owner.patch(`/file-requests/${id}`, { maxTotalBytes: MB });
    getDb().prepare("update file_requests set byte_count = ? where id = ?").run(MB / 2, id);
    const key = decodeURIComponent(new URL(start.data.url).pathname.split("/").slice(2).join("/"));
    fake.put("family-drive", key, "x".repeat(MB));
    const done = await neha.post(`/requests/${token}/uploads/${start.data.id}/complete`, {});
    expect(done.status).toBe(413);
    expect(done.data.error.code).toBe("request_full");
    expect(fake.current("family-drive", key)).toBeFalsy();
    expect((await owner.get("/file-requests")).data.requests[0]).toMatchObject({ files: 0, bytes: MB / 2 });
  });
});

describe("putting off the access review", () => {
  async function due(owner: Client, bucketId: number) {
    await link(owner, bucketId);
    getDb()
      .prepare("insert into meta (key, value) values ('access_review_done_at', ?) on conflict(key) do update set value = excluded.value")
      .run(String(Date.now() - 91 * DAY));
    expect((await owner.get("/access/summary")).data.review.due).toBe(true);
  }

  it("snoozes the reminder and brings it back when asked or when done", async () => {
    const { owner, bucketId } = await drive();
    expect((await owner.post("/access/review/snooze", { days: 7 })).status).toBe(400);
    await due(owner, bucketId);
    expect((await owner.post("/access/review/snooze", { days: 3 })).status).toBe(400);
    const snoozed = await owner.post("/access/review/snooze", { days: 7 });
    expect(snoozed.status).toBe(200);
    expect(snoozed.data.settings.due).toBe(false);
    expect(snoozed.data.settings.snoozedUntil).toBeGreaterThan(Date.now() + 6 * DAY);
    expect((await owner.get("/access/summary")).data.review).toMatchObject({ due: false });

    const back = await owner.del("/access/review/snooze");
    expect(back.data.settings).toMatchObject({ due: true, snoozedUntil: null });

    await owner.post("/access/review/snooze", { days: 1 });
    getDb().prepare("update meta set value = ? where key = 'access_review_snoozed_until'").run(String(Date.now() - 1000));
    expect((await owner.get("/access/summary")).data.review).toMatchObject({ due: true, snoozedUntil: null });

    await owner.post("/access/review/snooze", { days: 30 });
    const done = await owner.post("/access/review/done");
    expect(done.data.settings).toMatchObject({ due: false, snoozedUntil: null });
    const actions = (await owner.get("/activity")).data.items.map((i: { action: string }) => i.action);
    expect(actions).toContain("access.review-snooze");
  });

  it("is only for the owner", async () => {
    const { owner, bucketId } = await drive();
    await due(owner, bucketId);
    expect((await new Client().post("/access/review/snooze", { days: 7 })).status).toBe(401);
    const guest = await guestOf(owner, bucketId);
    expect((await guest.post("/access/review/snooze", { days: 7 })).status).toBe(403);
    expect((await guest.del("/access/review/snooze")).status).toBe(403);
  });

  it("emails the reminder again once a snooze runs out, and not while it lasts", async () => {
    const { owner, bucketId } = await drive();
    process.env.SMTP_URL = "smtp://mail.test:587";
    await due(owner, bucketId);
    expect(await sendReviewReminder()).toBe(true);
    expect(await sendReviewReminder()).toBe(false);
    await owner.post("/access/review/snooze", { days: 1 });
    expect(await sendReviewReminder()).toBe(false);
    getDb().prepare("update meta set value = ? where key = 'access_review_reminded_at'").run(String(Date.now() - 2 * DAY));
    expect(await sendReviewReminder()).toBe(false);
    getDb().prepare("update meta set value = ? where key = 'access_review_snoozed_until'").run(String(Date.now() - 1000));
    expect(await sendReviewReminder()).toBe(true);
    expect(await sendReviewReminder()).toBe(false);
    expect(mail.sent.map((m) => m.to)).toEqual(["ritika@example.com", "ritika@example.com"]);
  });

  it("shows how many times each public link was opened", async () => {
    const { owner, bucketId } = await drive();
    const { token, shareId } = await link(owner, bucketId);
    await owner.post("/shares", { bucket: bucketId, target: "Site photos/", kind: "user", email: "dev@example.com", role: "viewer", endsAt: Date.now() + DAY });
    await new Client({ "x-drey-link": token }).get(`/links/${token}`);
    await new Client({ "x-drey-link": token }).get(`/links/${token}`);
    const items = (await owner.get("/access/review")).data.items as { id: string; kind: string; opens: number | null }[];
    expect(items.find((i) => i.id === `share:${shareId}`)!.opens).toBe(2);
    expect(items.find((i) => i.kind === "person")!.opens).toBeNull();
  });
});

describe("blocking addresses", () => {
  it("reads addresses and ranges the way people write them", () => {
    expect(networkText(parseNetwork("203.0.113.7"))).toBe("203.0.113.7");
    expect(networkText(parseNetwork(" 203.0.113.99/24 "))).toBe("203.0.113.0/24");
    expect(networkText(parseNetwork("203.0.*.*"))).toBe("203.0.0.0/16");
    expect(networkText(parseNetwork("2001:DB8:0:0:0:0:0:7"))).toBe("2001:db8::7");
    expect(networkText(parseNetwork("2001:db8:abcd::/48"))).toBe("2001:db8:abcd::/48");
    expect(networkText(parseNetwork("::ffff:198.51.100.2"))).toBe("198.51.100.2");
    expect(parseIp("[2001:db8::1]:443")).toEqual(parseIp("2001:db8::1"));
    expect(parseIp("198.51.100.2:8080")).toEqual(parseIp("198.51.100.2"));
    for (const bad of ["", "local", "256.1.1.1", "1.2.3", "10.0.0.0/4", "::/8", "1.2.*.4", "1::2::3", "10.0.0.0/33", "a.b.c.d"]) {
      expect(() => parseNetwork(bad), bad).toThrow();
    }
  });

  it("blocks a typed address or range from links and reports until unblocked", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const visitor = new Client({ "x-drey-link": token, "x-forwarded-for": "203.0.113.7" });
    const neighbour = new Client({ "x-drey-link": token, "x-forwarded-for": "203.0.113.8" });
    const elsewhere = new Client({ "x-drey-link": token, "x-forwarded-for": "198.51.100.1" });
    expect((await visitor.get(`/links/${token}`)).status).toBe(200);

    expect((await owner.post("/access/blocked", { address: "not an address" })).status).toBe(400);
    const one = await owner.post("/access/blocked", { address: "203.0.113.7", note: "Kept spamming reports" });
    expect(one.status).toBe(200);
    expect(one.data.block).toMatchObject({ address: "203.0.113.7", note: "Kept spamming reports", fromReport: false, refused: 0 });
    expect((await owner.post("/access/blocked", { address: "203.0.113.7" })).data.error.code).toBe("already_blocked");

    const refused = await visitor.get(`/links/${token}`);
    expect(refused.status).toBe(403);
    expect(refused.data.error.code).toBe("address_blocked");
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding 2026/`)).status).toBe(403);
    expect((await visitor.post(`/links/${token}/report`, { reason: "harmful" })).data.error.code).toBe("address_blocked");
    expect((await neighbour.get(`/links/${token}`)).status).toBe(200);

    const range = await owner.post("/access/blocked", { address: "203.0.113.0/24" });
    expect((await neighbour.get(`/links/${token}`)).status).toBe(403);
    expect((await elsewhere.get(`/links/${token}`)).status).toBe(200);

    const list = (await owner.get("/access/blocked")).data.blocked as { id: number; address: string; refused: number; lastRefusedAt: number | null }[];
    expect(list.map((b) => b.address)).toEqual(["203.0.113.0/24", "203.0.113.7"]);
    expect(list.find((b) => b.address === "203.0.113.7")!.refused).toBe(3);

    await owner.del(`/access/blocked/${range.data.block.id}`);
    await owner.del(`/access/blocked/${one.data.block.id}`);
    expect((await owner.del(`/access/blocked/${one.data.block.id}`)).status).toBe(404);
    expect((await visitor.get(`/links/${token}`)).status).toBe(200);
    expect((await neighbour.get(`/links/${token}`)).status).toBe(200);
  });

  it("blocks the sender of a report, dismisses their open reports, and leaves the owner alone", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const { token: other } = await link(owner, bucketId, "Site photos/");
    const spammer = new Client({ "x-forwarded-for": "192.0.2.50" });
    const honest = new Client({ "x-forwarded-for": "192.0.2.51" });
    expect((await spammer.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(200);
    expect((await spammer.post(`/links/${other}/report`, { reason: "private" })).status).toBe(200);
    expect((await honest.post(`/links/${token}/report`, { reason: "private" })).status).toBe(200);

    const reports = (await owner.get("/access/reports")).data.reports as { id: number; address: { known: boolean; blocked: boolean } }[];
    expect(reports.every((r) => r.address.known && !r.address.blocked)).toBe(true);
    const spam = reports.find((r) => r.id === 1)!;

    expect((await new Client().post(`/access/reports/${spam.id}/block`)).status).toBe(401);
    const blocked = await owner.post(`/access/reports/${spam.id}/block`);
    expect(blocked.status).toBe(200);
    expect(blocked.data.dismissed).toBe(2);
    expect(blocked.data.block).toMatchObject({ fromReport: true, address: null, note: "Sent a report about “Wedding 2026”" });
    const after = blocked.data.reports as { id: number; status: string; address: { blocked: boolean } }[];
    expect(after.filter((r) => r.address.blocked).map((r) => r.status)).toEqual(["dismissed", "dismissed"]);
    expect(after.find((r) => !r.address.blocked)!.status).toBe("open");
    expect((await owner.get("/access/summary")).data.reports).toBe(1);
    expect((await owner.post(`/access/reports/${spam.id}/block`)).status).toBe(200);
    expect((await owner.get("/access/blocked")).data.blocked).toHaveLength(1);

    expect((await spammer.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(403);
    expect((await new Client({ "x-drey-link": token, "x-forwarded-for": "192.0.2.50" }).get(`/links/${token}`)).status).toBe(403);
    expect((await spammer.post("/access/requests", { linkToken: token, name: "Spam", email: "spam@example.com" })).data.error.code).toBe("address_blocked");
    expect((await honest.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(200);

    owner.headers["x-forwarded-for"] = "192.0.2.50";
    owner.headers["x-drey-link"] = token;
    expect((await owner.get(`/links/${token}`)).status).toBe(200);
    delete owner.headers["x-drey-link"];
    expect((await owner.get("/access/reports")).status).toBe(200);

    const un = await owner.post(`/access/reports/${spam.id}/unblock`);
    expect(un.data.blocked).toHaveLength(0);
    expect((await spammer.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(200);
  });

  it("refuses to block a report sender it can't tell apart from everyone else", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    expect((await new Client().post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(200);
    const report = (await owner.get("/access/reports")).data.reports[0];
    expect(report.address.known).toBe(false);
    expect((await owner.post(`/access/reports/${report.id}/block`)).data.error.code).toBe("address_unknown");
  });

  it("also covers file request pages and album links, but not the owner's own pages", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await fileRequest(owner, bucketId);
    await owner.post("/access/blocked", { address: "2001:db8::/32" });
    const blocked = new Client({ "x-forwarded-for": "2001:db8::42" });
    expect((await blocked.get(`/requests/${token}`)).data.error.code).toBe("address_blocked");
    expect((await blocked.get(`/album-links/whatever`)).status).toBe(403);
    expect((await new Client({ "x-forwarded-for": "2001:db9::42" }).get(`/requests/${token}`)).status).toBe(200);
    owner.headers["x-forwarded-for"] = "2001:db8::42";
    expect((await owner.get("/file-requests")).status).toBe(200);
  });

  it("keeps the block list owner-only", async () => {
    const { owner, bucketId } = await drive();
    expect((await new Client().get("/access/blocked")).status).toBe(401);
    expect((await new Client().post("/access/blocked", { address: "203.0.113.7" })).status).toBe(401);
    const guest = await guestOf(owner, bucketId);
    expect((await guest.get("/access/blocked")).status).toBe(403);
    expect((await guest.post("/access/blocked", { address: "203.0.113.7" })).status).toBe(403);
    const { token } = await link(owner, bucketId);
    await new Client({ "x-forwarded-for": "192.0.2.70" }).post(`/links/${token}/report`, { reason: "harmful" });
    expect((await guest.post("/access/reports/1/block")).status).toBe(403);
    expect((await new Client({ "x-drey-link": token }).post("/access/reports/1/block")).status).toBe(403);
    expect((await owner.get("/access/blocked")).data.blocked).toHaveLength(0);
  });

  it("undoing a block reopens only the reports that blocking dismissed", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const spammer = new Client({ "x-forwarded-for": "192.0.2.80" });
    await spammer.post(`/links/${token}/report`, { reason: "harmful" });
    await spammer.post(`/links/${token}/report`, { reason: "private" });
    await new Client({ "x-forwarded-for": "192.0.2.81" }).post(`/links/${token}/report`, { reason: "harmful" });
    await owner.post("/access/reports/3/dismiss");
    await owner.post("/access/reports/2/dismiss");
    getDb().prepare("update abuse_reports set handled_at = handled_at - 60000 where id in (2, 3)").run();

    const blocked = await owner.post("/access/reports/1/block");
    expect(blocked.data.dismissedIds).toEqual([1]);
    expect((await owner.post("/access/reports/1/unblock", { reopen: "all" })).status).toBe(400);
    const undone = await owner.post("/access/reports/1/unblock", { reopen: [...blocked.data.dismissedIds, 2, 3] });
    expect(undone.status).toBe(200);
    expect(undone.data.blocked).toHaveLength(0);
    const statuses = Object.fromEntries((undone.data.reports as { id: number; status: string }[]).map((r) => [r.id, r.status]));
    expect(statuses).toEqual({ 1: "open", 2: "dismissed", 3: "dismissed" });
    expect(undone.data.reopened).toBe(1);
    expect((await owner.post("/access/reports/1/unblock")).status).toBe(404);
  });

  it("never refuses signing in, even with a link still attached from a blocked address", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    await owner.post("/access/blocked", { address: "198.51.100.0/24" });
    const visitor = new Client({ "x-drey-link": token, "x-forwarded-for": "198.51.100.9" });
    expect((await visitor.get(`/links/${token}`)).status).toBe(403);
    const signin = await visitor.post("/auth/signin", { email: "ritika@example.com", password: "correct-horse-staple" });
    expect(signin.status).toBe(200);
    delete visitor.headers["x-drey-link"];
    expect((await visitor.get("/access/blocked")).status).toBe(200);
  });

  it("keeps working after many ranges are blocked and one is removed", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const ids: number[] = [];
    for (let i = 0; i < 30; i++) ids.push((await owner.post("/access/blocked", { address: `10.${i}.0.0/16` })).data.block.id);
    const inside = new Client({ "x-drey-link": token, "x-forwarded-for": "10.29.4.4" });
    expect((await inside.get(`/links/${token}`)).status).toBe(403);
    await owner.del(`/access/blocked/${ids[29]}`);
    expect((await inside.get(`/links/${token}`)).status).toBe(200);
    expect((await new Client({ "x-drey-link": token, "x-forwarded-for": "10.3.9.9" }).get(`/links/${token}`)).status).toBe(403);
  });
});

describe("the owner's inbox count", () => {
  it("counts open access requests and reports", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    await new Client({ "x-forwarded-for": "192.0.2.60" }).post(`/links/${token}/report`, { reason: "harmful" });
    await new Client({ "x-forwarded-for": "192.0.2.61" }).post("/access/requests", { linkToken: token, name: "Arnab", email: "arnab@example.com" });
    expect((await owner.get("/access/summary")).data).toMatchObject({ requests: 1, reports: 1 });
  });
});
