import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { getOwner } from "@/lib/auth";
import { notify } from "@/lib/notifications";
import { flushEmails } from "@/lib/notification-mail";
import { cleanFolderPath, folderModeFor, folderModeForPayload } from "@/lib/notification-folders";

const mail = vi.hoisted(() => ({ on: true, sent: [] as { to: string; subject: string; text: string }[] }));

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...real,
    mailEnabled: () => mail.on,
    sendMail: async (to: string, subject: string, text: string) => {
      if (!mail.on) return false;
      mail.sent.push({ to, subject, text });
      return true;
    },
  };
});

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
  mail.on = true;
  mail.sent.length = 0;
});

const MB = 1024 ** 2;
const MINUTE = 60_000;
const DAY = 86400_000;
const OWNER = "ritika@example.com";

type Note = { id: number; type: string; count?: number; actor?: string; albumName?: string; note?: string | null; lastName?: string; readAt: number | null; eventId?: number };

const notes = async (c: Client) => (await c.get("/notifications")).data.notifications as Note[];
const toOwner = () => mail.sent.filter((m) => m.to === OWNER);

async function guestOn(owner: Client, bucketId: number, target: string, role = "uploader", email = "ananya@example.com", name = "Ananya Kar") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role, endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name, password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return guest;
}

async function guestUpload(c: Client, bucketId: number, prefix: string, name: string) {
  const up = await c.post("/uploads/start", { bucket: bucketId, prefix, path: name, size: 3 });
  expect(up.status).toBe(200);
  fake.put("family-drive", `${prefix}${name}`, "abc");
  expect((await c.post(`/uploads/${up.data.id}/complete`, {})).status).toBe(200);
}

async function albumUpload(c: Client, base: string, name: string) {
  const start = await c.post(`${base}/uploads/start`, { path: name, size: 3 });
  expect(start.status).toBe(200);
  const key = decodeURIComponent(new URL(start.data.url).pathname.split("/").slice(2).join("/"));
  fake.put("family-drive", key, "xyz");
  expect((await c.post(`${base}/uploads/${start.data.id}/complete`, {})).status).toBe(200);
  return key;
}

async function sharedAlbum() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/haldi-01.jpg", "a");
  await scan(ctx.owner, ctx.bucketId);
  const made = await ctx.owner.post("/albums", { name: "Family wedding", items: [{ bucket: ctx.bucketId, key: "Wedding/haldi-01.jpg" }] });
  expect(made.status).toBe(200);
  const albumId = made.data.album.id as number;
  const link = await ctx.owner.post(`/albums/${albumId}/links`, { endsAt: Date.now() + 7 * DAY, allowAdd: true });
  expect(link.status).toBe(200);
  const token = link.data.link.url.split("/a/")[1] as string;
  const visitor = new Client();
  expect((await visitor.post(`/album-links/${token}/join`, { name: "Mita Sen" })).status).toBe(200);
  return { ...ctx, albumId, token, visitor, base: `/album-links/${token}` };
}

describe("big videos in clean up", () => {
  it("lists only videos over the size the owner picks, biggest first", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/sangeet.mp4", "v".repeat(3 * MB));
    fake.put("family-drive", "Wedding/reception.mov", "v".repeat(6 * MB));
    fake.put("family-drive", "Wedding/teaser.mp4", "v".repeat(MB / 2));
    fake.put("family-drive", "Backups/disk.zip", "z".repeat(8 * MB));
    await scan(owner, bucketId);

    const r = await owner.get(`/cleanup/big-videos?min=${2 * MB}`);
    expect(r.status).toBe(200);
    expect(r.data.files.map((f: { key: string }) => f.key)).toEqual(["Wedding/reception.mov", "Wedding/sangeet.mp4"]);
    expect(r.data).toMatchObject({ min: 2 * MB, total: 2, bytes: 9 * MB });
    expect(r.data.files[0]).toMatchObject({ bucketId, bucketName: "family-drive", name: "reception.mov", kind: "video", duration: null });
    expect(r.data.recoverable[bucketId]).toBe(true);

    const bigger = await owner.get(`/cleanup/big-videos?min=${5 * MB}&bucket=${bucketId}`);
    expect(bigger.data.files.map((f: { name: string }) => f.name)).toEqual(["reception.mov"]);
    expect((await owner.get("/cleanup/big-videos")).data.min).toBe(250 * MB);
  });

  it("checks the size and keeps the list to the owner", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.get("/cleanup/big-videos?min=1000")).status).toBe(400);
    expect((await owner.get("/cleanup/big-videos?min=lots")).status).toBe(400);
    expect((await owner.get("/cleanup/big-videos?min=1.5")).status).toBe(400);
    expect((await owner.get(`/cleanup/big-videos?bucket=999`)).status).toBe(404);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const guest = await guestOn(owner, bucketId, "Wedding/");
    expect((await guest.get("/cleanup/big-videos")).status).toBe(403);
    expect((await new Client().get("/cleanup/big-videos")).status).toBe(401);
  });
});

describe("notifying the owner when people add to a shared album", () => {
  it("batches a contributor's adds into one notification and adds their note", async () => {
    const { owner, visitor, base, albumId } = await sharedAlbum();
    await albumUpload(visitor, base, "bidaai-01.jpg");
    let list = (await notes(owner)).filter((n) => n.type === "album_add");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ actor: "Mita Sen", albumName: "Family wedding", count: 1, lastName: "bidaai-01.jpg", albumId });

    await albumUpload(visitor, base, "bidaai-02.jpg");
    list = (await notes(owner)).filter((n) => n.type === "album_add");
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(2);

    expect((await visitor.post(`${base}/finish`, { note: "the bidaai ones!" })).data.added).toBe(2);
    list = (await notes(owner)).filter((n) => n.type === "album_add");
    expect(list[0].note).toBe("the bidaai ones!");

    // A new visit after finishing is a new batch, like the album's Latest list.
    await albumUpload(visitor, base, "bidaai-03.jpg");
    list = (await notes(owner)).filter((n) => n.type === "album_add");
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ count: 1, note: null });
    expect(list[0].eventId).not.toBe(list[1].eventId);
  });

  it("emails one gathered message when the owner's preferences say so", async () => {
    const { owner, visitor, base } = await sharedAlbum();
    const prefs = (await owner.get("/notifications/preferences")).data.preferences as { type: string; inApp: boolean; email?: boolean }[];
    expect(prefs.find((p) => p.type === "album_add")).toMatchObject({ inApp: true, email: true });

    await albumUpload(visitor, base, "bidaai-01.jpg");
    await albumUpload(visitor, base, "bidaai-02.jpg");
    await visitor.post(`${base}/finish`, { note: "the bidaai ones!" });
    expect(toOwner()).toHaveLength(0);
    expect(await flushEmails(Date.now() + 3 * MINUTE)).toBe(1);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0].subject).toBe("Sen Home: Mita Sen added 2 photos and videos to your album “Family wedding” and wrote “the bidaai ones!”");
    expect(toOwner()[0].text).toMatch(/http:\/\/drey\.test\/albums\/\d+/);
  });

  it("stays quiet in each place the owner turned off", async () => {
    const { owner, visitor, base } = await sharedAlbum();
    expect((await owner.patch("/notifications/preferences", { type: "album_add", email: false })).status).toBe(200);
    await albumUpload(visitor, base, "bidaai-01.jpg");
    expect((await notes(owner)).some((n) => n.type === "album_add")).toBe(true);
    await flushEmails(Date.now() + 3 * MINUTE);
    expect(toOwner()).toHaveLength(0);

    await owner.post("/notifications/read-all", {});
    await owner.patch("/notifications/preferences", { type: "album_add", inApp: false, email: true });
    await albumUpload(visitor, base, "bidaai-02.jpg");
    expect((await notes(owner)).filter((n) => n.type === "album_add" && !n.readAt)).toHaveLength(0);
    await flushEmails(Date.now() + 3 * MINUTE);
    expect(toOwner()).toHaveLength(1);
  });

  it("doesn't email straight away any more, and guests never see the album kind", async () => {
    const { owner, visitor, base, bucketId } = await sharedAlbum();
    await albumUpload(visitor, base, "bidaai-01.jpg");
    await visitor.post(`${base}/finish`, {});
    expect(mail.sent).toHaveLength(0);
    const guest = await guestOn(owner, bucketId, "Wedding/", "viewer");
    const guestPrefs = (await guest.get("/notifications/preferences")).data.preferences as { type: string }[];
    expect(guestPrefs.some((p) => p.type === "album_add")).toBe(false);
  });
});

describe("folder notification settings", () => {
  it("adds, changes, lists and removes folders, for the owner only", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
    await scan(owner, bucketId);

    expect((await owner.get("/notifications/preferences")).data.folders).toBe(0);
    const made = await owner.post("/notifications/folders", { bucket: bucketId, folder: " /Wedding 2026// ", mode: "mute" });
    expect(made.status).toBe(200);
    expect(made.data.folders).toEqual([expect.objectContaining({ id: made.data.id, bucketId, bucketName: "family-drive", prefix: "Wedding 2026/", mode: "mute", found: true })]);

    const again = await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding 2026", mode: "always" });
    expect(again.data.id).toBe(made.data.id);
    expect(again.data.folders).toHaveLength(1);
    expect(again.data.folders[0].mode).toBe("always");

    const whole = await owner.post("/notifications/folders", { bucket: bucketId, folder: "", mode: "mute" });
    const later = await owner.post("/notifications/folders", { bucket: bucketId, folder: "Not yet/Here", mode: "mute" });
    expect(later.data.folders.find((f: { prefix: string }) => f.prefix === "Not yet/Here/").found).toBe(false);
    expect(whole.data.folders.find((f: { prefix: string }) => f.prefix === "").found).toBe(true);
    expect((await owner.get("/notifications/preferences")).data.folders).toBe(3);

    const changed = await owner.patch(`/notifications/folders/${made.data.id}`, { mode: "mute" });
    expect(changed.data.folders.find((f: { id: number }) => f.id === made.data.id).mode).toBe("mute");
    const removed = await owner.del(`/notifications/folders/${made.data.id}`);
    expect(removed.data.folders).toHaveLength(2);
    expect((await owner.del(`/notifications/folders/${made.data.id}`)).status).toBe(404);

    expect((await owner.post("/notifications/folders", { bucket: bucketId, folder: "a/../b", mode: "mute" })).status).toBe(400);
    expect((await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding", mode: "loud" })).status).toBe(400);
    expect((await owner.post("/notifications/folders", { bucket: 999, folder: "Wedding", mode: "mute" })).status).toBe(404);
    expect((await owner.post("/notifications/folders", { bucket: bucketId, folder: 42, mode: "mute" })).status).toBe(400);
    expect((await owner.patch(`/notifications/folders/${later.data.id}`, { mode: "nope" })).status).toBe(400);

    const guest = await guestOn(owner, bucketId, "Wedding 2026/");
    expect((await guest.get("/notifications/folders")).status).toBe(403);
    expect((await guest.post("/notifications/folders", { bucket: bucketId, folder: "Wedding 2026", mode: "mute" })).status).toBe(403);
    expect((await guest.del(`/notifications/folders/${later.data.id}`)).status).toBe(403);
    expect((await guest.get("/notifications/preferences")).data.folders).toBeNull();
    expect((await new Client().get("/notifications/folders")).status).toBe(401);
  });

  it("mutes a folder in Drey and by email, and always shows one even when that kind is off", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
    fake.put("family-drive", "Site photos/kitchen.jpg", "b");
    await scan(owner, bucketId);
    const guest = await guestOn(owner, bucketId, "Wedding 2026/");
    const dev = await guestOn(owner, bucketId, "Site photos/", "uploader", "dev@example.com", "Dev Sen");
    await owner.patch("/notifications/preferences", { type: "upload", email: true });

    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding 2026", mode: "mute" });
    await guestUpload(guest, bucketId, "Wedding 2026/", "reception-1.jpg");
    expect((await notes(owner)).some((n) => n.type === "upload")).toBe(false);
    expect((getDb().prepare("select count(*) as n from notification_mail where type = 'upload'").get() as { n: number }).n).toBe(0);

    await owner.patch("/notifications/preferences", { type: "upload", inApp: false });
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Site photos", mode: "always" });
    await guestUpload(dev, bucketId, "Site photos/", "kitchen-2.jpg");
    const shown = (await notes(owner)).filter((n) => n.type === "upload");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ actor: "Dev Sen", lastName: "kitchen-2.jpg" });
    await flushEmails(Date.now() + 3 * MINUTE);
    expect(toOwner()).toHaveLength(1);
    expect(toOwner()[0].subject).toContain("Dev Sen added “kitchen-2.jpg”");
  });

  it("lets the closest folder win and keeps urgent ones coming", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const ownerId = getOwner()!.id;
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "", mode: "mute" });
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding/Haldi", mode: "always" });
    expect(folderModeFor(ownerId, bucketId, "Wedding/Haldi/01.jpg")).toBe("always");
    expect(folderModeFor(ownerId, bucketId, "Wedding/Haldi")).toBe("mute");
    expect(folderModeFor(ownerId, bucketId, "Wedding/Haldi-extra/01.jpg")).toBe("mute");
    expect(folderModeFor(ownerId, bucketId + 1, "Wedding/Haldi/01.jpg")).toBeNull();

    expect(folderModeForPayload(ownerId, "upload", { bucketId, lastKey: "Docs/a.pdf", target: "Wedding/Haldi/" })).toBe("mute");
    expect(folderModeForPayload(ownerId, "share_ending", { bucketId, target: "Wedding/Haldi/" })).toBe("always");
    expect(folderModeForPayload(ownerId, "big_delete", { bucketId, target: "Docs/" })).toBeNull();
    expect(folderModeForPayload(ownerId, "storage", { bucketId })).toBeNull();
    expect(notify(ownerId, "big_delete", { bucketId, target: "Docs/", files: 900, bytes: 1 })).not.toBeNull();
    expect(notify(ownerId, "share_ending", { bucketId, target: "Docs/", endsAt: Date.now() + DAY })).toBeNull();

    expect(cleanFolderPath("  Family / Wedding  ")).toBe("Family/Wedding/");
    expect(cleanFolderPath(null)).toBe("");
    expect(() => cleanFolderPath("../x")).toThrow();
  });

  it("follows a folder when it's moved or renamed in Drey, and goes when the storage does", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/Haldi/01.jpg", "a");
    fake.put("family-drive", "Wedding/notes.txt", "b");
    fake.put("family-drive", "Archive/keep.txt", "c");
    await scan(owner, bucketId);
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding", mode: "mute" });
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding/Haldi", mode: "always" });
    await owner.post("/notifications/folders", { bucket: bucketId, folder: "Archive", mode: "always" });

    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Wedding/", name: "Wedding 2026" })).status).toBe(200);
    let list = (await owner.get("/notifications/folders")).data.folders as { prefix: string; mode: string }[];
    expect(list.map((f) => `${f.prefix}:${f.mode}`).sort()).toEqual(["Archive/:always", "Wedding 2026/:mute", "Wedding 2026/Haldi/:always"]);

    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Wedding 2026/Haldi/"], dest: "Archive/" })).status).toBe(200);
    list = (await owner.get("/notifications/folders")).data.folders;
    expect(list.map((f) => f.prefix).sort()).toEqual(["Archive/", "Archive/Haldi/", "Wedding 2026/"]);

    getDb().prepare("delete from buckets where id = ?").run(bucketId);
    expect((getDb().prepare("select count(*) as n from notification_folders").get() as { n: number }).n).toBe(0);
  });
});

describe("who can reach the new clean up and folder setting routes", () => {
  it("turns away access tokens and link visitors, even a token for the whole storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const tok = await owner.post("/tokens", { name: "backup-script", role: "editor" });
    expect(tok.status).toBe(200);
    const script = new Client({ authorization: `Bearer ${tok.data.token}`, origin: "" });
    expect((await script.get("/cleanup/big-videos")).status).toBe(403);
    expect((await script.get("/notifications/folders")).status).toBe(403);
    expect((await script.post("/notifications/folders", { bucket: bucketId, folder: "Wedding", mode: "mute" })).status).toBe(403);

    const made = await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding", mode: "mute" });
    expect((await script.patch(`/notifications/folders/${made.data.id}`, { mode: "always" })).status).toBe(403);
    expect((await script.del(`/notifications/folders/${made.data.id}`)).status).toBe(403);

    const link = await owner.post("/shares", { bucket: bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    expect(link.status).toBe(200);
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    expect((await visitor.get("/cleanup/big-videos")).status).toBe(403);
    expect((await visitor.get("/notifications/folders")).status).toBe(403);
    expect((await owner.get("/notifications/folders")).data.folders[0].mode).toBe("mute");
  });

  it("keeps a folder name exactly as it is apart from the ends", () => {
    expect(cleanFolderPath("Trip  to Goa /Day\t1")).toBe("Trip  to Goa/Day\t1/");
    expect(cleanFolderPath("Fotos/Año nuevo 🎉")).toBe("Fotos/Año nuevo 🎉/");
  });
});
