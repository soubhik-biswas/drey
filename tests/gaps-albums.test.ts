import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function withAlbum() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/haldi-01.jpg", "a");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "b");
  fake.put("family-drive", "Wedding/sangeet.mp4", "c");
  fake.put("family-drive", "Private/passport.jpg", "e");
  await scan(ctx.owner, ctx.bucketId);
  const ref = (key: string) => ({ bucket: ctx.bucketId, key });
  const made = await ctx.owner.post("/albums", { name: "Family wedding", items: [ref("Wedding/haldi-01.jpg"), ref("Private/passport.jpg")] });
  expect(made.status).toBe(200);
  return { ...ctx, ref, albumId: made.data.album.id as number };
}

async function guestOn(owner: Client, bucketId: number, target: string, email = "ananya@example.com", name = "Ananya Kar") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role: "viewer", endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name, password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return guest;
}

async function linkFor(owner: Client, albumId: number, extra: Record<string, unknown> = {}) {
  const r = await owner.post(`/albums/${albumId}/links`, { endsAt: Date.now() + 7 * DAY, ...extra });
  expect(r.status).toBe(200);
  return { link: r.data.link, token: r.data.link.url.split("/a/")[1] as string };
}

async function upload(c: Client, base: string, name: string, size = 3) {
  const start = await c.post(`${base}/uploads/start`, { path: name, size });
  if (start.status !== 200) return { start, done: null, key: null };
  const key = decodeURIComponent(new URL(start.data.url).pathname.split("/").slice(2).join("/"));
  fake.put("family-drive", key, "x".repeat(size));
  const done = await c.post(`${base}/uploads/${start.data.id}/complete`, {});
  return { start, done, key };
}

const count = (sql: string, ...args: (string | number)[]) => (getDb().prepare(sql).get(...args) as { n: number }).n;

describe("album contributors through a link", () => {
  it("lets visitors add photos into the owner's folder and shows who added them", async () => {
    const { owner, albumId, bucketId } = await withAlbum();
    const plain = await linkFor(owner, albumId);
    expect(plain.link.allowAdd).toBe(false);
    const visitor = new Client();
    expect((await visitor.post(`/album-links/${plain.token}/join`, { name: "Mita" })).status).toBe(403);

    const { link, token } = await linkFor(owner, albumId, { allowAdd: true });
    expect(link.allowAdd).toBe(true);
    let detail = await owner.get(`/albums/${albumId}`);
    expect(detail.data.adding).toMatchObject({ open: true, off: false, folder: { bucketId, prefix: "Albums/Family wedding/" } });

    let info = await visitor.get(`/album-links/${token}`);
    expect(info.data).toMatchObject({ canAdd: true, me: null, contributors: [], latest: [] });
    expect((await visitor.post(`/album-links/${token}/uploads/start`, { path: "a.jpg", size: 3 })).status).toBe(401);
    expect((await visitor.post(`/album-links/${token}/join`, { name: "  " })).data.error.code).toBe("name_required");
    expect((await visitor.post(`/album-links/${token}/join`, { name: "Mita Sen" })).status).toBe(200);
    expect((await visitor.post(`/album-links/${token}/uploads/start`, { path: "notes.pdf", size: 3 })).data.error.code).toBe("not_media");

    const first = await upload(visitor, `/album-links/${token}`, "bidaai-01.jpg");
    expect(first.start.data.key).toBe("bidaai-01.jpg");
    expect(first.key).toBe("Albums/Family wedding/bidaai-01.jpg");
    expect(first.done!.status).toBe(200);
    const second = await upload(visitor, `/album-links/${token}`, "nested/bidaai-01.jpg");
    expect(second.key).toBe("Albums/Family wedding/bidaai-01 (1).jpg");
    expect((await visitor.post(`/album-links/${token}/finish`, { note: "the bidaai ones!" })).data.added).toBe(2);

    info = await visitor.get(`/album-links/${token}`);
    expect(info.data.me).toMatchObject({ name: "Mita Sen", stopped: false });
    expect(info.data.contributors).toEqual([expect.objectContaining({ name: "Mita Sen", via: "link", count: 2 })]);
    expect(info.data.latest[0]).toMatchObject({ name: "Mita Sen", count: 2, note: "the bidaai ones!" });
    const added = info.data.items.filter((i: { addedBy: string | null }) => i.addedBy === "Mita Sen");
    expect(added).toHaveLength(2);
    expect(JSON.stringify(info.data)).not.toContain("Albums/");

    detail = await owner.get(`/albums/${albumId}`);
    expect(detail.data.items.map((i: { key: string }) => i.key)).toContain("Albums/Family wedding/bidaai-01.jpg");
    expect(detail.data.contributors[0]).toMatchObject({ name: "Mita Sen", count: 2 });
    expect(fake.current("family-drive", "Albums/Family wedding/bidaai-01.jpg")).toBeTruthy();
    expect(count("select count(*) as n from objects where uploaded_by = 'Mita Sen' and uploaded_via = 'album'")).toBe(2);

    const other = new Client();
    expect((await other.post(`/album-links/${token}/uploads/${first.start.data.id}/complete`, {})).status).toBe(401);
  });

  it("turns adding off and back on, and removes one person's photos", async () => {
    const { owner, albumId } = await withAlbum();
    const { token } = await linkFor(owner, albumId, { allowAdd: true });
    const mita = new Client();
    const dev = new Client();
    await mita.post(`/album-links/${token}/join`, { name: "Mita" });
    await dev.post(`/album-links/${token}/join`, { name: "Dev" });
    await upload(mita, `/album-links/${token}`, "m1.jpg");
    await upload(mita, `/album-links/${token}`, "m2.jpg");
    await upload(dev, `/album-links/${token}`, "d1.mp4");

    expect((await new Client().patch(`/albums/${albumId}/adding`, { off: true })).status).toBe(401);
    expect((await owner.patch(`/albums/${albumId}/adding`, { off: "yes" })).status).toBe(400);
    expect((await owner.patch(`/albums/${albumId}/adding`, { off: true })).status).toBe(200);
    expect((await mita.get(`/album-links/${token}`)).data.canAdd).toBe(false);
    expect((await mita.post(`/album-links/${token}/uploads/start`, { path: "m3.jpg", size: 1 })).status).toBe(403);
    expect((await owner.get(`/albums/${albumId}`)).data.adding).toMatchObject({ open: false, off: true });
    await owner.patch(`/albums/${albumId}/adding`, { off: false });
    expect((await mita.post(`/album-links/${token}/uploads/start`, { path: "m3.jpg", size: 1 })).status).toBe(200);

    const detail = await owner.get(`/albums/${albumId}`);
    const mitaId = detail.data.contributors.find((c: { name: string }) => c.name === "Mita").id;
    expect((await new Client().post(`/albums/${albumId}/contributors/${mitaId}/remove`, {})).status).toBe(401);
    const removed = await owner.post(`/albums/${albumId}/contributors/${mitaId}/remove`, { stop: true });
    expect(removed.data.removed).toBe(2);
    const after = await owner.get(`/albums/${albumId}`);
    expect(after.data.album.count).toBe(3);
    expect(after.data.contributors.find((c: { name: string }) => c.name === "Mita")).toMatchObject({ count: 0, stopped: true });
    expect(after.data.latest.map((e: { name: string }) => e.name)).toEqual(["Dev"]);
    expect(fake.current("family-drive", "Albums/Family wedding/m1.jpg")).toBeTruthy();
    expect((await mita.post(`/album-links/${token}/uploads/start`, { path: "m4.jpg", size: 1 })).status).toBe(403);
    expect((await mita.get(`/album-links/${token}`)).data).toMatchObject({ canAdd: false, me: { stopped: true } });
    expect((await dev.post(`/album-links/${token}/uploads/start`, { path: "d2.jpg", size: 1 })).status).toBe(200);

    await owner.patch(`/albums/${albumId}/contributors/${mitaId}`, { stopped: false });
    expect((await mita.post(`/album-links/${token}/uploads/start`, { path: "m4.jpg", size: 1 })).status).toBe(200);
  });

  it("counts what link visitors add towards the monthly guest upload cap", async () => {
    const { owner, albumId } = await withAlbum();
    const { token } = await linkFor(owner, albumId, { allowAdd: true });
    await owner.patch("/protection", { guestUploads: true, guestUploadsGb: 0.1 });
    const visitor = new Client();
    await visitor.post(`/album-links/${token}/join`, { name: "Mita" });
    const small = await upload(visitor, `/album-links/${token}`, "m1.jpg", 5);
    expect(small.done?.status).toBe(200);
    expect(getDb().prepare("select principal, bytes from upload_usage").get()).toEqual({ principal: `album:${albumId}`, bytes: 5 });
    const big = await visitor.post(`/album-links/${token}/uploads/start`, { path: "m2.mov", size: 0.2 * 1024 ** 3 });
    expect(big.status).toBe(403);
    expect(big.data.error.code).toBe("guest_upload_limit");
  });

  it("puts new photos in the folder the owner picks and follows it when moved", async () => {
    const { owner, albumId, bucketId } = await withAlbum();
    const { link, token } = await linkFor(owner, albumId);
    expect((await owner.patch(`/albums/${albumId}/adding`, { bucket: bucketId, folder: "  " })).data.error.code).toBe("folder_required");
    expect((await owner.patch(`/albums/${albumId}/adding`, { bucket: bucketId, folder: "Family/../x" })).status).toBe(400);
    expect((await owner.patch(`/albums/${albumId}/adding`, { bucket: 999, folder: "Family" })).status).toBe(404);
    expect((await owner.patch(`/albums/${albumId}/adding`, { bucket: bucketId, folder: "/Family/ Wedding uploads /" })).status).toBe(200);
    expect((await owner.patch(`/albums/${albumId}/links/${link.id}`, { allowAdd: true })).data.link.allowAdd).toBe(true);
    const v = new Client();
    await v.post(`/album-links/${token}/join`, { name: "Neha" });
    expect((await upload(v, `/album-links/${token}`, "x.jpg")).key).toBe("Family/Wedding uploads/x.jpg");
    await scan(owner, bucketId);
    await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Old" });
    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Family/"], dest: "Old/" })).status).toBe(200);
    expect((await owner.get(`/albums/${albumId}`)).data.adding.folder.prefix).toBe("Old/Family/Wedding uploads/");
    expect((await upload(v, `/album-links/${token}`, "y.jpg")).key).toBe("Old/Family/Wedding uploads/y.jpg");
  });
});

describe("sharing an album with people", () => {
  it("shows the album to an invited guest, who can add photos only when allowed", async () => {
    const { owner, albumId, bucketId } = await withAlbum();
    const ananya = await guestOn(owner, bucketId, "Wedding/");
    const stranger = await guestOn(owner, bucketId, "Wedding/", "dev@example.com", "Dev Sen");
    expect((await ananya.get(`/albums/${albumId}`)).status).toBe(404);
    expect((await ananya.post(`/albums/${albumId}/people`, { email: "x@example.com" })).status).toBe(403);
    expect((await owner.post(`/albums/${albumId}/people`, { email: "nope" })).status).toBe(400);
    expect((await owner.post(`/albums/${albumId}/people`, { email: "ritika@example.com" })).status).toBe(400);

    const added = await owner.post(`/albums/${albumId}/people`, { email: "Ananya@Example.com" });
    expect(added.status).toBe(200);
    expect(added.data.person).toMatchObject({ name: "Ananya Kar", email: "ananya@example.com", pending: false, canAdd: false });
    expect(added.data.url).toBe(`http://drey.test/albums/${albumId}`);

    const list = await ananya.get("/albums");
    expect(list.data.albums).toEqual([]);
    expect(list.data.shared).toEqual([expect.objectContaining({ id: albumId, name: "Family wedding", count: 2, sharedBy: "Ritika Sen" })]);
    const view = await ananya.get(`/albums/${albumId}`);
    expect(view.data).toMatchObject({ role: "member", canShare: false, canAdd: false, links: [] });
    expect(view.data.items.map((i: { name: string }) => i.name)).toEqual(["haldi-01.jpg", "passport.jpg"]);
    expect(JSON.stringify(view.data)).not.toContain("Private/");
    expect(JSON.stringify(list.data.shared)).not.toContain("Wedding/");
    expect(view.data.adding.folder).toBeNull();
    expect(view.data.people).toEqual([expect.objectContaining({ name: "Ananya Kar", email: null })]);
    const passport = view.data.items[1].id;
    const file = await ananya.get(`/albums/${albumId}/items/${passport}/file`);
    expect(file.status).toBe(302);
    expect((await stranger.get(`/albums/${albumId}/items/${passport}/file`)).status).toBe(404);
    expect((await ananya.get(`/download?bucket=${bucketId}&key=Private/passport.jpg`)).status).toBe(403);

    expect((await ananya.patch(`/albums/${albumId}`, { name: "Mine now" })).status).toBe(404);
    expect((await ananya.del(`/albums/${albumId}`)).status).toBe(404);
    expect((await ananya.post(`/albums/${albumId}/order`, { ids: [passport] })).status).toBe(404);
    expect((await ananya.post(`/albums/${albumId}/items/remove`, { ids: [passport] })).status).toBe(404);
    expect((await ananya.post(`/albums/${albumId}/contribute/uploads/start`, { path: "a.jpg", size: 1 })).status).toBe(403);

    const pid = added.data.person.id;
    expect((await owner.patch(`/albums/${albumId}/people/${pid}`, { canAdd: true })).data.person.canAdd).toBe(true);
    expect((await ananya.get(`/albums/${albumId}`)).data.canAdd).toBe(true);
    const up = await upload(ananya, `/albums/${albumId}/contribute`, "mehendi.jpg");
    expect(up.key).toBe("Albums/Family wedding/mehendi.jpg");
    expect(up.done!.status).toBe(200);
    await ananya.post(`/albums/${albumId}/contribute/finish`, {});
    const owned = await owner.get(`/albums/${albumId}`);
    expect(owned.data.contributors).toEqual([expect.objectContaining({ name: "Ananya Kar", via: "person", count: 1 })]);
    expect(owned.data.items.find((i: { key: string }) => i.key === up.key)).toMatchObject({ addedBy: "Ananya Kar" });
    expect(owned.data.people).toEqual([expect.objectContaining({ email: "ananya@example.com", canAdd: true })]);

    const cid = owned.data.contributors[0].id;
    await owner.post(`/albums/${albumId}/contributors/${cid}/remove`, { stop: true });
    expect((await ananya.get(`/albums/${albumId}`)).data.canAdd).toBe(false);
    expect((await ananya.post(`/albums/${albumId}/contribute/uploads/start`, { path: "c.jpg", size: 1 })).status).toBe(403);
    await owner.patch(`/albums/${albumId}/contributors/${cid}`, { stopped: false });
    expect((await ananya.get(`/albums/${albumId}`)).data.canAdd).toBe(true);
    expect((await ananya.post(`/albums/${albumId}/contribute/uploads/start`, { path: "c.jpg", size: 1 })).status).toBe(200);
    await owner.post(`/albums/${albumId}/contributors/${cid}/remove`, { stop: true });
    await owner.patch(`/albums/${albumId}/people/${pid}`, { canAdd: true });
    expect((await ananya.post(`/albums/${albumId}/contribute/uploads/start`, { path: "d.jpg", size: 1 })).status).toBe(200);

    expect((await owner.del(`/albums/${albumId}/people/${pid}`)).status).toBe(200);
    expect((await ananya.get(`/albums/${albumId}`)).status).toBe(404);
    expect((await ananya.post(`/albums/${albumId}/contribute/uploads/start`, { path: "b.jpg", size: 1 })).status).toBe(404);
  });

  it("invites someone new by email and lets them set up a guest account", async () => {
    const { owner, albumId } = await withAlbum();
    const r = await owner.post(`/albums/${albumId}/people`, { email: "mita@example.com", canAdd: true });
    expect(r.data.person).toMatchObject({ pending: true, canAdd: true, name: null });
    const token = r.data.url.split("/a/join/")[1];
    expect(token).toBeTruthy();
    const visitor = new Client();
    expect((await visitor.get(`/album-invites/${token}`)).data).toMatchObject({ state: "ok", albumName: "Family wedding", email: "mita@example.com", canAdd: true, photos: 2, ownerName: "Ritika Sen" });
    expect((await visitor.get(`/album-invites/nope`)).data.state).toBe("unknown");
    expect((await visitor.post(`/album-invites/${token}/accept`, { name: "Mita Sen", password: "short" })).status).toBe(400);
    const ok = await visitor.post(`/album-invites/${token}/accept`, { name: "Mita Sen", password: "long-enough-pass" });
    expect(ok.data.albumId).toBe(albumId);
    expect((await visitor.get("/albums")).data.shared.map((a: { id: number }) => a.id)).toEqual([albumId]);
    expect((await visitor.get(`/albums/${albumId}`)).data).toMatchObject({ role: "member", canAdd: true });
    expect((await new Client().post(`/album-invites/${token}/accept`, { name: "Someone", password: "long-enough-pass" })).status).toBe(400);
    expect((await owner.get(`/albums/${albumId}`)).data.people[0]).toMatchObject({ name: "Mita Sen", pending: false });
  });
});

describe("album organising", () => {
  it("hides albums without losing them", async () => {
    const { owner, albumId, bucketId } = await withAlbum();
    expect((await owner.patch(`/albums/${albumId}`, { hidden: "yes" })).status).toBe(400);
    expect((await owner.patch(`/albums/${albumId}`, { hidden: true })).data.album.hidden).toBe(true);
    expect((await owner.get("/albums")).data.albums[0]).toMatchObject({ id: albumId, hidden: true });
    const guest = await guestOn(owner, bucketId, "Wedding/");
    expect((await guest.patch(`/albums/${albumId}`, { hidden: false })).status).toBe(404);
    expect((await owner.patch(`/albums/${albumId}`, { hidden: false })).data.album.hidden).toBe(false);
  });

  it("makes an album from photo search results, only from what the person can see", async () => {
    const { owner, bucketId } = await withAlbum();
    const r = await owner.post("/albums/from-search", { name: "Haldi", q: "haldi" });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ added: 2, total: 2, capped: false });
    expect(r.data.items.map((i: { key: string }) => i.key).sort()).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);
    const before = count("select count(*) as n from albums");
    expect((await owner.post("/albums/from-search", { name: "Nothing", q: "zzz" })).data.error.code).toBe("no_matches");
    expect((await owner.post("/albums/from-search", { name: "", q: "haldi" })).status).toBe(400);
    expect((await owner.post("/albums/from-search", { name: "Bad", bucket: "x" })).status).toBe(400);
    expect(count("select count(*) as n from albums")).toBe(before);

    const guest = await guestOn(owner, bucketId, "Wedding/");
    const g = await guest.post("/albums/from-search", { name: "Everything I see", kind: "image" });
    expect(g.data.items.map((i: { key: string }) => i.key).sort()).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);
    expect((await new Client().post("/albums/from-search", { name: "x" })).status).toBe(401);
  });

  it("saves a new order from drag and drop or the keyboard", async () => {
    const { owner, albumId, ref } = await withAlbum();
    await owner.post(`/albums/${albumId}/items`, { items: [ref("Wedding/haldi-02.jpg"), ref("Wedding/sangeet.mp4")] });
    const ids = (await owner.get(`/albums/${albumId}`)).data.items.map((i: { id: number }) => i.id);
    const moved = [ids[3], ids[0], ids[2], ids[1]];
    expect((await owner.post(`/albums/${albumId}/order`, { ids: moved })).data.order).toEqual(moved);
    expect((await owner.get(`/albums/${albumId}`)).data.items.map((i: { id: number }) => i.id)).toEqual(moved);
  });
});

describe("album contributor edge cases", () => {
  it("drops a file that finished after adding was turned off", async () => {
    const { owner, albumId } = await withAlbum();
    const { token } = await linkFor(owner, albumId, { allowAdd: true });
    const v = new Client();
    await v.post(`/album-links/${token}/join`, { name: "Mita" });
    const start = await v.post(`/album-links/${token}/uploads/start`, { path: "late.jpg", size: 3 });
    expect(start.status).toBe(200);
    fake.put("family-drive", "Albums/Family wedding/late.jpg", "xyz");
    await owner.patch(`/albums/${albumId}/adding`, { off: true });
    const done = await v.post(`/album-links/${token}/uploads/${start.data.id}/complete`, {});
    expect(done.status).toBe(403);
    expect(fake.current("family-drive", "Albums/Family wedding/late.jpg")).toBeFalsy();
    expect((await owner.get(`/albums/${albumId}`)).data.album.count).toBe(2);
  });

  it("keeps who was stopped between the owner and that person", async () => {
    const { owner, albumId } = await withAlbum();
    const { token } = await linkFor(owner, albumId, { allowAdd: true });
    const mita = new Client();
    const dev = new Client();
    await mita.post(`/album-links/${token}/join`, { name: "Mita" });
    await dev.post(`/album-links/${token}/join`, { name: "Dev" });
    await upload(mita, `/album-links/${token}`, "m1.jpg");
    await upload(dev, `/album-links/${token}`, "d1.jpg");
    const mitaId = (await owner.get(`/albums/${albumId}`)).data.contributors.find((c: { name: string }) => c.name === "Mita").id;
    await owner.patch(`/albums/${albumId}/contributors/${mitaId}`, { stopped: true });
    expect((await owner.get(`/albums/${albumId}`)).data.contributors.find((c: { id: number }) => c.id === mitaId).stopped).toBe(true);
    const seen = (await dev.get(`/album-links/${token}`)).data;
    expect(seen.contributors.map((c: { stopped: boolean }) => c.stopped)).toEqual([false, false]);
    expect((await mita.get(`/album-links/${token}`)).data.me.stopped).toBe(true);
  });

  it("limits how often new people join from one place and cleans names and notes", async () => {
    const { owner, albumId } = await withAlbum();
    const { token } = await linkFor(owner, albumId, { allowAdd: true });
    const v = new Client();
    expect((await v.post(`/album-links/${token}/join`, { name: "  Mi\u202eta\u0007  Sen " })).data.me.name).toBe("Mi ta Sen");
    await upload(v, `/album-links/${token}`, "a.jpg");
    await v.post(`/album-links/${token}/finish`, { note: "line one\r\nline two\u0000" });
    expect((await v.get(`/album-links/${token}`)).data.latest[0].note).toBe("line one line two");
    let last = 200;
    for (let n = 0; n < 25 && last === 200; n++) last = (await new Client().post(`/album-links/${token}/join`, { name: `Guest ${n}` })).status;
    expect(last).toBe(429);
    expect((await v.post(`/album-links/${token}/join`, { name: "Mita" })).status).toBe(200);
  });

  it("lets people who can only look still see new photos arrive, and serves single photos quickly", async () => {
    const { owner, albumId, bucketId } = await withAlbum();
    await guestOn(owner, bucketId, "Wedding/");
    const ananya = await guestOn(owner, bucketId, "Wedding/", "dev@example.com", "Dev Sen");
    await owner.post(`/albums/${albumId}/people`, { email: "dev@example.com" });
    let view = await ananya.get(`/albums/${albumId}`);
    expect(view.data.adding).toMatchObject({ open: false, live: false });
    await linkFor(owner, albumId, { allowAdd: true });
    view = await ananya.get(`/albums/${albumId}`);
    expect(view.data.adding).toMatchObject({ open: false, live: true });
    expect(view.data.canAdd).toBe(false);
    const missing = await ananya.get(`/albums/${albumId}/items/999999/file`);
    expect(missing.status).toBe(404);
    expect((await ananya.get(`/albums/${albumId}/items/${view.data.items[0].id}/file`)).status).toBe(302);
  });

  it("refuses album sharing to scripts with an access token", async () => {
    const { owner, albumId } = await withAlbum();
    const t = await owner.post("/tokens", { name: "backup-script", role: "editor" });
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    expect((await script.get(`/albums/${albumId}`)).status).toBe(401);
    expect((await script.post(`/albums/${albumId}/people`, { email: "x@example.com" })).status).toBe(403);
    expect((await script.patch(`/albums/${albumId}/adding`, { off: true })).status).toBe(403);
    expect((await script.get(`/albums/${albumId}/items/1/file`)).status).toBe(401);
    expect((await owner.patch(`/albums/${albumId}/links/1`, { allowAdd: "yes" })).status).toBe(400);
  });
});
