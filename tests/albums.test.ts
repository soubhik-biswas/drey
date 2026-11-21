import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function withPhotos() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/haldi-01.jpg", "a");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "b");
  fake.put("family-drive", "Wedding/sangeet.mp4", "c");
  fake.put("family-drive", "Wedding/menu.pdf", "d");
  fake.put("family-drive", "Private/passport.jpg", "e");
  await scan(ctx.owner, ctx.bucketId);
  const ref = (key: string) => ({ bucket: ctx.bucketId, key });
  return { ...ctx, ref };
}

async function guestOn(owner: Client, bucketId: number, target: string, email = "ananya@example.com") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role: "viewer", endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return { guest, shareId: s.data.share.id as number };
}

describe("albums", () => {
  it("creates, fills, orders and removes albums without copying files", async () => {
    const { owner, ref } = await withPhotos();
    expect((await owner.post("/albums", { name: "   " })).status).toBe(400);
    expect((await owner.post("/albums", { name: "x".repeat(121) })).status).toBe(400);
    const made = await owner.post("/albums", { name: "  Wedding   highlights ", items: [ref("Wedding/haldi-01.jpg")] });
    expect(made.status).toBe(200);
    expect(made.data.album).toMatchObject({ name: "Wedding highlights", count: 1, photos: 1 });
    const id = made.data.album.id;

    const add = await owner.post(`/albums/${id}/items`, {
      items: [ref("Wedding/haldi-01.jpg"), ref("Wedding/haldi-02.jpg"), ref("Wedding/sangeet.mp4"), ref("Wedding/menu.pdf"), ref("Wedding/haldi-02.jpg")],
    });
    expect(add.data).toMatchObject({ added: 2, skipped: 2 });
    expect((await owner.post(`/albums/${id}/items`, { items: [ref("Wedding/nope.jpg")] })).status).toBe(404);
    expect((await owner.post(`/albums/${id}/items`, { items: [] })).status).toBe(400);
    expect((await owner.post(`/albums/${id}/items`, { items: [{ bucket: "x", key: "" }] })).status).toBe(400);
    expect(fake.calls.filter((c) => c.startsWith("Copy"))).toEqual([]);

    let detail = await owner.get(`/albums/${id}`);
    expect(detail.data.items.map((i: { key: string }) => i.key)).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg", "Wedding/sangeet.mp4"]);
    expect(detail.data.album).toMatchObject({ count: 3, photos: 2, videos: 1 });
    expect(detail.data.album.cover.key).toBe("Wedding/haldi-01.jpg");
    const [a, b, c] = detail.data.items.map((i: { id: number }) => i.id);

    await owner.post(`/albums/${id}/order`, { ids: [c, a] });
    await owner.patch(`/albums/${id}`, { name: "Best of the wedding", cover: b });
    detail = await owner.get(`/albums/${id}`);
    expect(detail.data.items.map((i: { id: number }) => i.id)).toEqual([c, a, b]);
    expect(detail.data.album).toMatchObject({ name: "Best of the wedding" });
    expect(detail.data.album.cover.id).toBe(b);
    expect((await owner.patch(`/albums/${id}`, { cover: 99999 })).status).toBe(404);

    const list = await owner.get(`/albums?bucket=${detail.data.items[0].bucketId}&key=Wedding/sangeet.mp4`);
    expect(list.data.albums).toHaveLength(1);
    expect(list.data.albums[0]).toMatchObject({ contains: true, count: 3 });
    expect(list.data.albums[0].previews).toHaveLength(3);

    expect((await owner.post(`/albums/${id}/items/remove`, { ids: [b] })).data.removed).toBe(1);
    detail = await owner.get(`/albums/${id}`);
    expect(detail.data.album.count).toBe(2);
    expect(detail.data.album.cover.id).toBe(c);

    expect((await owner.del(`/albums/${id}`)).status).toBe(200);
    expect((await owner.get(`/albums/${id}`)).status).toBe(404);
    expect((getDb().prepare("select count(*) as n from album_items").get() as { n: number }).n).toBe(0);
    expect(fake.current("family-drive", "Wedding/haldi-02.jpg")).toBeTruthy();
  });

  it("follows moves and renames and drops deleted files", async () => {
    const { owner, bucketId, ref } = await withPhotos();
    const made = await owner.post("/albums", { name: "Haldi", items: [ref("Wedding/haldi-01.jpg"), ref("Wedding/haldi-02.jpg"), ref("Wedding/sangeet.mp4")] });
    const id = made.data.album.id;
    const first = made.data.items[0].id;
    await owner.patch(`/albums/${id}`, { cover: first });

    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Wedding/haldi-01.jpg", name: "haldi-best.jpg" })).status).toBe(200);
    await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Archive" });
    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Wedding/"], dest: "Archive/" })).status).toBe(200);
    let detail = await owner.get(`/albums/${id}`);
    expect(detail.data.items.map((i: { key: string }) => i.key)).toEqual(["Archive/Wedding/haldi-best.jpg", "Archive/Wedding/haldi-02.jpg", "Archive/Wedding/sangeet.mp4"]);
    expect(detail.data.album.cover).toMatchObject({ id: first, key: "Archive/Wedding/haldi-best.jpg" });

    await owner.post("/files/delete", { bucket: bucketId, keys: ["Archive/Wedding/haldi-02.jpg"] });
    detail = await owner.get(`/albums/${id}`);
    expect(detail.data.album.count).toBe(2);

    await fake.handle("DeleteObject", { Bucket: "family-drive", Key: "Archive/Wedding/sangeet.mp4" });
    await scan(owner, bucketId);
    detail = await owner.get(`/albums/${id}`);
    expect(detail.data.items.map((i: { key: string }) => i.key)).toEqual(["Archive/Wedding/haldi-best.jpg"]);
    expect((getDb().prepare("select count(*) as n from album_items").get() as { n: number }).n).toBe(1);
  });

  it("follows a folder move when the path has emoji and accents", async () => {
    const ctx = await setupOwner(fake);
    fake.put("family-drive", "📷 Trip/café-01.jpg", "a");
    fake.put("family-drive", "📷 Trip/🎉/party.jpg", "b");
    await scan(ctx.owner, ctx.bucketId);
    const made = await ctx.owner.post("/albums", {
      name: "Trip",
      items: [{ bucket: ctx.bucketId, key: "📷 Trip/café-01.jpg" }, { bucket: ctx.bucketId, key: "📷 Trip/🎉/party.jpg" }],
    });
    const id = made.data.album.id;
    await ctx.owner.patch(`/albums/${id}`, { cover: made.data.items[1].id });
    expect((await ctx.owner.post("/files/rename", { bucket: ctx.bucketId, key: "📷 Trip/", name: "🌍 Trip" })).status).toBe(200);
    const detail = await ctx.owner.get(`/albums/${id}`);
    expect(detail.data.items.map((i: { key: string }) => i.key)).toEqual(["🌍 Trip/café-01.jpg", "🌍 Trip/🎉/party.jpg"]);
    expect(detail.data.album.cover.key).toBe("🌍 Trip/🎉/party.jpg");
  });

  it("does not leave an empty album behind when adding on create fails", async () => {
    const { owner, ref } = await withPhotos();
    expect((await owner.post("/albums", { name: "Broken", items: [ref("Wedding/nope.jpg")] })).status).toBe(404);
    expect((await owner.get("/albums")).data.albums).toEqual([]);
  });

  it("keeps albums private and only shows what the person can still see", async () => {
    const { owner, bucketId, ref } = await withPhotos();
    const mine = await owner.post("/albums", { name: "Owner only", items: [ref("Private/passport.jpg")] });
    const { guest, shareId } = await guestOn(owner, bucketId, "Wedding/");

    expect((await guest.get("/albums")).data.albums).toEqual([]);
    expect((await guest.get(`/albums/${mine.data.album.id}`)).status).toBe(404);
    expect((await guest.post(`/albums/${mine.data.album.id}/items`, { items: [ref("Wedding/haldi-01.jpg")] })).status).toBe(404);
    expect((await guest.del(`/albums/${mine.data.album.id}`)).status).toBe(404);

    const theirs = await guest.post("/albums", { name: "Haldi picks" });
    const gid = theirs.data.album.id;
    expect((await guest.post(`/albums/${gid}/items`, { items: [ref("Private/passport.jpg")] })).status).toBe(403);
    expect((await guest.post(`/albums/${gid}/items`, { items: [ref("Wedding/haldi-01.jpg"), ref("Wedding/haldi-02.jpg")] })).data.added).toBe(2);
    expect((await guest.get(`/albums/${gid}`)).data).toMatchObject({ canShare: false, album: { count: 2 } });
    expect((await guest.post(`/albums/${gid}/links`, { endsAt: Date.now() + DAY })).status).toBe(403);
    expect((await owner.get(`/albums/${gid}`)).status).toBe(404);

    await owner.del(`/shares/${shareId}`);
    const after = await guest.get(`/albums/${gid}`);
    expect(after.data.album.count).toBe(0);
    expect((getDb().prepare("select count(*) as n from album_items where album_id = ?").get(gid) as { n: number }).n).toBe(2);
    expect((await new Client().get("/albums")).status).toBe(401);
  });
});

describe("shared albums", () => {
  async function sharedAlbum() {
    const ctx = await withPhotos();
    const made = await ctx.owner.post("/albums", { name: "Family wedding album", items: [ctx.ref("Wedding/haldi-01.jpg"), ctx.ref("Wedding/sangeet.mp4")] });
    return { ...ctx, id: made.data.album.id as number, items: made.data.items as { id: number }[] };
  }

  it("shares an album by link with a password, pause, end date and opens count", async () => {
    const { owner, id, items } = await sharedAlbum();
    expect((await owner.post(`/albums/${id}/links`, { endsAt: Date.now() - 1000 })).status).toBe(400);
    const made = await owner.post(`/albums/${id}/links`, { endsAt: Date.now() + 7 * DAY, password: "bidaai", allowDownload: false });
    expect(made.status).toBe(200);
    const link = made.data.link;
    expect(link).toMatchObject({ state: "active", hasPassword: true, allowDownload: false });
    const token = link.url.split("/a/")[1];

    const visitor = new Client();
    expect((await visitor.get(`/album-links/${token}`)).data).toMatchObject({ state: "active", needsPassword: true, unlocked: false, albumName: "Family wedding album" });
    expect((await visitor.get(`/album-links/${token}`)).data.items).toBeUndefined();
    expect((await visitor.get(`/album-links/${token}/items/${items[0].id}/file`)).status).toBe(401);
    expect((await visitor.post(`/album-links/${token}/unlock`, { password: "wrong" })).status).toBe(401);
    expect((await visitor.post(`/album-links/${token}/unlock`, { password: "bidaai" })).status).toBe(200);

    const info = await visitor.get(`/album-links/${token}`);
    expect(info.data).toMatchObject({ unlocked: true, allowDownload: false, ownerName: "Ritika Sen" });
    expect(info.data.items.map((i: { name: string }) => i.name)).toEqual(["haldi-01.jpg", "sangeet.mp4"]);
    expect(info.data.items[0].key).toBeUndefined();

    const view = await visitor.get(`/album-links/${token}/items/${items[0].id}/file`);
    expect(view.status).toBe(302);
    expect(view.headers.get("location")).toContain("haldi-01.jpg");
    expect((await visitor.get(`/album-links/${token}/items/${items[0].id}/file?download=1`)).status).toBe(404);
    expect((await visitor.get(`/album-links/${token}/items/${items[0].id}/thumb`)).status).toBe(404);

    const other = await owner.post("/albums", { name: "Other", items: [{ bucket: 1, key: "Private/passport.jpg" }] });
    expect((await visitor.get(`/album-links/${token}/items/${other.data.items[0].id}/file`)).status).toBe(404);

    let listed = (await owner.get(`/albums/${id}`)).data.links;
    expect(listed[0].opens).toBe(1);

    await owner.patch(`/albums/${id}/links/${link.id}`, { paused: true });
    expect((await visitor.get(`/album-links/${token}`)).data).toEqual(expect.objectContaining({ state: "paused" }));
    expect((await visitor.get(`/album-links/${token}`)).data.items).toBeUndefined();
    expect((await visitor.get(`/album-links/${token}/items/${items[0].id}/file`)).status).toBe(404);
    await owner.patch(`/albums/${id}/links/${link.id}`, { paused: false, allowDownload: true, password: null });

    const fresh = new Client();
    expect((await fresh.get(`/album-links/${token}`)).data).toMatchObject({ state: "active", unlocked: true, allowDownload: true });
    expect((await fresh.get(`/album-links/${token}/items/${items[1].id}/file?download=1`)).status).toBe(302);

    await owner.del(`/albums/${id}/links/${link.id}`);
    expect((await fresh.get(`/album-links/${token}`)).data.state).toBe("stopped");
    listed = (await owner.get(`/albums/${id}`)).data.links;
    expect(listed).toEqual([]);
    expect((await new Client().get("/album-links/not-a-token")).data.state).toBe("unknown");
  });

  it("slows down password guessing on a link", async () => {
    const { owner, id } = await sharedAlbum();
    const made = await owner.post(`/albums/${id}/links`, { endsAt: Date.now() + DAY, password: "mehendi" });
    const token = made.data.link.url.split("/a/")[1];
    const visitor = new Client();
    for (let n = 0; n < 8; n++) expect((await visitor.post(`/album-links/${token}/unlock`, { password: `guess-${n}` })).status).toBe(401);
    expect((await visitor.post(`/album-links/${token}/unlock`, { password: "mehendi" })).status).toBe(429);
  });

  it("accepts the password with stray spaces, as it was saved trimmed", async () => {
    const { owner, id } = await sharedAlbum();
    const made = await owner.post(`/albums/${id}/links`, { endsAt: Date.now() + DAY, password: " mehendi " });
    const token = made.data.link.url.split("/a/")[1];
    expect((await new Client().post(`/album-links/${token}/unlock`, { password: "mehendi " })).status).toBe(200);
  });

  it("ends on its end date and stops when the album is deleted", async () => {
    const { owner, id } = await sharedAlbum();
    const made = await owner.post(`/albums/${id}/links`, { endsAt: Date.now() + DAY });
    const token = made.data.link.url.split("/a/")[1];
    getDb().prepare("update album_links set ends_at = ? where id = ?").run(Date.now() - 1, made.data.link.id);
    expect((await new Client().get(`/album-links/${token}`)).data.state).toBe("ended");
    await owner.del(`/albums/${id}`);
    expect((await new Client().get(`/album-links/${token}`)).data.state).toBe("unknown");
  });
});
