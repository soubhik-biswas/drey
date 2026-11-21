import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { notifyEndingShares, notifyStorage } from "@/lib/notifications";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function withGuest(role = "uploader") {
  const { owner, bucketId } = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
  fake.put("family-drive", "Private/tax.pdf", "b");
  await scan(owner, bucketId);
  const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "ananya@example.com", role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  return { owner, guest, bucketId, shareId: s.data.share.id as number };
}

async function upload(c: Client, bucketId: number, name: string) {
  const up = await c.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: name, size: 3 });
  expect(up.status).toBe(200);
  fake.put("family-drive", `Wedding 2026/${name}`, "abc");
  expect((await c.post(`/uploads/${up.data.id}/complete`, {})).status).toBe(200);
}

describe("notification centre", () => {
  it("tells the owner when an invite is accepted and when files are added, merging a burst of uploads", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await upload(guest, bucketId, "reception-1.jpg");
    await upload(guest, bucketId, "reception-2.jpg");
    const list = await owner.get("/notifications");
    expect(list.status).toBe(200);
    expect(list.data.unread).toBe(2);
    const [up, accepted] = list.data.notifications;
    expect(up).toMatchObject({ type: "upload", actor: "Ananya Kar", count: 2, targetName: "Wedding 2026", lastName: "reception-2.jpg", readAt: null });
    expect(accepted).toMatchObject({ type: "invite_accepted", actor: "Ananya Kar", bucketName: "family-drive" });
    expect((await guest.get("/notifications")).data.notifications.some((n: { type: string }) => n.type === "upload")).toBe(false);

    expect((await guest.post(`/notifications/${up.id}/read`)).status).toBe(404);
    const read = await owner.post(`/notifications/${up.id}/read`);
    expect(read.data.unread).toBe(1);
    expect((await owner.get("/notifications/unread")).data.unread).toBe(1);
    await upload(guest, bucketId, "reception-3.jpg");
    expect((await owner.get("/notifications")).data.notifications[0]).toMatchObject({ type: "upload", count: 1, readAt: null });
    expect((await owner.post("/notifications/read-all")).data.marked).toBe(2);
    expect((await owner.get("/notifications/unread")).data.unread).toBe(0);
    expect((await owner.post("/notifications/abc/read")).status).toBe(400);
  });

  it("moves a merged upload burst back to the top of the list", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await upload(guest, bucketId, "reception-1.jpg");
    notifyStorage(bucketId, "unreachable", "Timed out");
    await upload(guest, bucketId, "reception-2.jpg");
    const list = (await owner.get("/notifications")).data.notifications;
    expect(list.map((n: { type: string }) => n.type)).toEqual(["upload", "storage", "invite_accepted"]);
    expect(list[0]).toMatchObject({ count: 2, lastName: "reception-2.jpg" });
    expect((await owner.get("/notifications/unread")).data.unread).toBe(3);
  });

  it("doesn't notify the owner about their own uploads and pages through older items", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const up = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "mine.txt", size: 3 });
    fake.put("family-drive", "mine.txt", "abc");
    await owner.post(`/uploads/${up.data.id}/complete`, {});
    expect((await owner.get("/notifications")).data.notifications).toEqual([]);
    const ownerId = (getDb().prepare("select id from users where role = 'owner'").get() as { id: number }).id;
    const ins = getDb().prepare("insert into notifications (user_id, type, payload, created_at) values (?, 'storage', ?, ?)");
    for (let i = 0; i < 5; i++) ins.run(ownerId, JSON.stringify({ bucketId, bucketName: "family-drive", reason: "unreachable" }), Date.now() - i);
    const first = await owner.get("/notifications?limit=3");
    expect(first.data.notifications).toHaveLength(3);
    const next = await owner.get(`/notifications?limit=3&before=${first.data.notifications[2].id}`);
    expect(next.data.notifications).toHaveLength(2);
    expect((await owner.get("/notifications?limit=0")).status).toBe(400);
  });

  it("tells a guest when something new is shared with them", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    fake.put("family-drive", "Recipes/dal.md", "c");
    await scan(owner, bucketId);
    await owner.post("/shares", { bucket: bucketId, target: "Recipes/", kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + 5 * DAY });
    const list = await guest.get("/notifications");
    expect(list.data.notifications[0]).toMatchObject({ type: "share_received", actor: "Ritika Sen", targetName: "Recipes", targetType: "folder", role: "viewer" });
  });

  it("warns once when a share or link ends within a day, for the owner and the guest", async () => {
    const { owner, guest, bucketId, shareId } = await withGuest("viewer");
    await owner.patch(`/shares/${shareId}`, { endsAt: Date.now() + 12 * 3600_000 });
    await owner.post("/shares", { bucket: bucketId, target: "Private/tax.pdf", kind: "link", role: "viewer", endsAt: Date.now() + 20 * 3600_000 });
    await owner.post("/shares", { bucket: bucketId, target: "Private/", kind: "link", role: "viewer", endsAt: Date.now() + 5 * DAY });
    expect(notifyEndingShares()).toBe(3);
    expect(notifyEndingShares()).toBe(0);
    const ownerItems = (await owner.get("/notifications")).data.notifications.filter((n: { type: string }) => n.type === "share_ending");
    expect(ownerItems).toHaveLength(2);
    expect(ownerItems.map((n: { kind: string }) => n.kind).sort()).toEqual(["link", "user"]);
    expect(ownerItems.find((n: { kind: string }) => n.kind === "user")).toMatchObject({ who: "Ananya Kar", audience: "owner", shareId });
    const guestItems = (await guest.get("/notifications")).data.notifications;
    expect(guestItems).toHaveLength(1);
    expect(guestItems[0]).toMatchObject({ type: "share_ending", audience: "guest", targetName: "Wedding 2026" });
    await owner.patch(`/shares/${shareId}`, { endsAt: Date.now() + 18 * 3600_000 });
    expect(notifyEndingShares()).toBe(2);
  });

  it("tells the owner once when storage stops answering", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    (fake as unknown as { buckets: Map<string, unknown> }).buckets.delete("family-drive");
    await scan(owner, bucketId);
    await scan(owner, bucketId);
    const items = (await owner.get("/notifications")).data.notifications;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: "storage", reason: "scan", bucketName: "family-drive" });
    expect(items[0].error).toBeTruthy();
  });

  it("needs a signed-in person", async () => {
    const anon = new Client();
    expect((await anon.get("/notifications")).status).toBe(401);
    expect((await anon.post("/notifications/read-all")).status).toBe(401);
    expect((await anon.get("/notifications/preferences")).status).toBe(401);
    expect((await anon.get("/opens")).status).toBe(401);
  });
});

describe("notification preferences", () => {
  it("lists only the kinds that apply to each person and stops new ones when turned off", async () => {
    const { owner, guest, bucketId } = await withGuest();
    const ownerPrefs = (await owner.get("/notifications/preferences")).data.preferences;
    expect(ownerPrefs.map((p: { type: string }) => p.type)).toEqual(["upload", "album_add", "invite_accepted", "share_ending", "access_request", "storage", "budget", "big_delete", "guard"]);
    expect(ownerPrefs.every((p: { inApp: boolean }) => p.inApp)).toBe(true);
    const guestPrefs = (await guest.get("/notifications/preferences")).data.preferences;
    expect(guestPrefs.map((p: { type: string }) => p.type)).toEqual(["share_received", "share_ending", "guard"]);

    expect((await guest.patch("/notifications/preferences", { type: "upload", inApp: false })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { type: "nope", inApp: false })).status).toBe(400);
    expect((await owner.patch("/notifications/preferences", { type: "upload", inApp: "no" })).status).toBe(400);
    const off = await owner.patch("/notifications/preferences", { type: "upload", inApp: false });
    expect(off.data.preferences.find((p: { type: string }) => p.type === "upload").inApp).toBe(false);

    await owner.post("/notifications/read-all");
    await upload(guest, bucketId, "quiet.jpg");
    expect((await owner.get("/notifications/unread")).data.unread).toBe(0);
    await owner.patch("/notifications/preferences", { type: "upload", inApp: true });
    await upload(guest, bucketId, "loud.jpg");
    expect((await owner.get("/notifications/unread")).data.unread).toBe(1);
  });
});

describe("continue where you left off", () => {
  it("records each person's own opens, newest first, and only shows files they can still reach", async () => {
    const { owner, guest, bucketId, shareId } = await withGuest("viewer");
    expect((await owner.post("/opens", { bucket: bucketId, key: "Private/tax.pdf" })).data.recorded).toBe(true);
    expect((await owner.post("/opens", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" })).data.recorded).toBe(true);
    const mine = (await owner.get("/opens")).data.files;
    expect(mine.map((f: { key: string }) => f.key)).toEqual(["Wedding 2026/haldi-01.jpg", "Private/tax.pdf"]);
    expect(mine[0]).toMatchObject({ bucketName: "family-drive", name: "haldi-01.jpg", folder: "Wedding 2026/", kind: "image" });

    expect((await guest.post("/opens", { bucket: bucketId, key: "Private/tax.pdf" })).status).toBe(403);
    expect((await guest.post("/opens", { bucket: bucketId, key: "Wedding 2026/missing.jpg" })).status).toBe(404);
    expect((await guest.post("/opens", { bucket: bucketId, key: "Wedding 2026/" })).status).toBe(400);
    expect((await guest.post("/opens", { bucket: "x", key: "Wedding 2026/haldi-01.jpg" })).status).toBe(400);
    await guest.post("/opens", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" });
    expect((await guest.get("/opens")).data.files.map((f: { key: string }) => f.key)).toEqual(["Wedding 2026/haldi-01.jpg"]);

    await owner.del(`/shares/${shareId}`);
    expect((await guest.get("/opens")).data.files).toEqual([]);
    expect((await owner.get("/opens")).data.files).toHaveLength(2);
  });

  it("doesn't record opens for people on a link", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const link = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    expect((await visitor.post("/opens", { bucket: bucketId, key: "Wedding/a.jpg" })).data.recorded).toBe(false);
    expect((await visitor.get("/opens")).status).toBe(401);
  });
});
