import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { STAR_LIMIT } from "@/lib/stars";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;

async function withFiles() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "aa");
  fake.put("family-drive", "Wedding 2026/haldi-02.jpg", "bbb");
  fake.put("family-drive", "Private/tax.pdf", "c");
  fake.put("family-drive", "notes.txt", "hello");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

async function inviteGuest(owner: Client, bucketId: number, target: string, role = "viewer") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: "ananya@example.com", role, endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  const guest = new Client();
  const token = s.data.url.split("/invite/")[1];
  expect((await guest.post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
  return { guest, shareId: s.data.share.id as number };
}

const keys = (r: { data: { items: { key: string }[] } }) => r.data.items.map((i) => i.key);

describe("starred", () => {
  it("stars files and folders and lists them with the library shape", async () => {
    const { owner, bucketId } = await withFiles();
    expect((await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" })).data).toMatchObject({ starred: true });
    expect((await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/" })).status).toBe(200);
    expect((await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" })).status).toBe(200);

    const r = await owner.get("/stars");
    expect(r.status).toBe(200);
    expect(r.data.items).toHaveLength(2);
    const file = r.data.items.find((i: { key: string }) => i.key === "Wedding 2026/haldi-01.jpg");
    expect(file).toMatchObject({ type: "file", name: "haldi-01.jpg", size: 2, kind: "image", bucket: { id: bucketId, name: "family-drive" }, starred: true });
    expect(typeof file.lastModified).toBe("number");
    const folder = r.data.items.find((i: { key: string }) => i.key === "Wedding 2026/");
    expect(folder).toMatchObject({ type: "folder", name: "Wedding 2026", kind: "folder", items: 2, size: 5 });

    const list = await owner.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`);
    expect(list.data.can.star).toBe(true);
    expect(list.data.files.find((f: { key: string }) => f.key === "Wedding 2026/haldi-01.jpg").starred).toBe(true);
    expect(list.data.files.find((f: { key: string }) => f.key === "Wedding 2026/haldi-02.jpg").starred).toBe(false);
    const top = await owner.get(`/list?bucket=${bucketId}&prefix=`);
    expect(top.data.folders.find((f: { key: string }) => f.key === "Wedding 2026/").starred).toBe(true);
    expect((await owner.get(`/object?bucket=${bucketId}&key=Wedding%202026/haldi-01.jpg`)).data.starred).toBe(true);
  });

  it("validates input and refuses things that aren't there", async () => {
    const { owner, bucketId } = await withFiles();
    expect((await owner.post("/stars", { bucket: bucketId })).status).toBe(400);
    expect((await owner.post("/stars", { bucket: "x", key: "notes.txt" })).status).toBe(400);
    expect((await owner.post("/stars", { bucket: bucketId, key: ".drey/secret" })).status).toBe(400);
    expect((await owner.post("/stars", { bucket: bucketId, key: "missing.txt" })).status).toBe(404);
    expect((await owner.post("/stars", { bucket: 999, key: "notes.txt" })).status).toBe(404);
    expect((await new Client().get("/stars")).status).toBe(401);
    expect((await new Client().post("/stars", { bucket: bucketId, key: "notes.txt" })).status).toBe(401);
  });

  it("keeps stars per person and only lists what a guest can still see", async () => {
    const { owner, bucketId } = await withFiles();
    const { guest, shareId } = await inviteGuest(owner, bucketId, "Wedding 2026/");
    expect((await guest.post("/stars", { bucket: bucketId, key: "Private/tax.pdf" })).status).toBe(403);
    expect((await guest.post("/stars", { bucket: bucketId, key: "notes.txt" })).status).toBe(403);
    expect((await guest.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-02.jpg" })).status).toBe(200);
    await owner.post("/stars", { bucket: bucketId, key: "Private/tax.pdf" });

    expect(keys(await guest.get("/stars"))).toEqual(["Wedding 2026/haldi-02.jpg"]);
    expect(keys(await owner.get("/stars"))).toEqual(["Private/tax.pdf"]);

    getDb().prepare("insert into stars (user_id, bucket_id, key, created_at) select id, ?, 'Private/tax.pdf', 1 from users where role = 'guest'").run(bucketId);
    expect(keys(await guest.get("/stars"))).toEqual(["Wedding 2026/haldi-02.jpg"]);

    await owner.del(`/shares/${shareId}`);
    expect((await guest.get("/stars")).data.items).toEqual([]);
  });

  it("refuses share links and scripts", async () => {
    const { owner, bucketId } = await withFiles();
    const link = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    expect((await visitor.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" })).status).toBe(403);
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).data.can.star).toBe(false);
    const t = await owner.post("/tokens", { name: "script", role: "viewer", bucket: bucketId, prefix: "" });
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    expect((await script.get("/stars")).status).toBe(403);
  });

  it("keeps the star when a file or folder moves or is renamed", async () => {
    const { owner, bucketId } = await withFiles();
    await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Albums" });
    await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" });
    await owner.post("/stars", { bucket: bucketId, key: "notes.txt" });

    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Wedding 2026/"], dest: "Albums/" })).status).toBe(200);
    expect((await owner.post("/files/rename", { bucket: bucketId, key: "notes.txt", name: "todo.txt" })).status).toBe(200);
    expect(keys(await owner.get("/stars")).sort()).toEqual(["Albums/Wedding 2026/haldi-01.jpg", "todo.txt"]);

    await owner.post("/stars", { bucket: bucketId, key: "Albums/Wedding 2026/" });
    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Albums/Wedding 2026/", name: "Wedding" })).status).toBe(200);
    expect(keys(await owner.get("/stars")).sort()).toEqual(["Albums/Wedding/", "Albums/Wedding/haldi-01.jpg", "todo.txt"]);
  });

  it("drops deleted things and unstars", async () => {
    const { owner, bucketId } = await withFiles();
    await owner.post("/stars", { bucket: bucketId, key: "notes.txt" });
    await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/" });
    await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-02.jpg" });
    await owner.post("/stars", { bucket: bucketId, key: "Private/tax.pdf" });

    await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/"] });
    expect(keys(await owner.get("/stars")).sort()).toEqual(["Private/tax.pdf", "notes.txt"]);
    const left = getDb().prepare("select key from stars order by key").all() as { key: string }[];
    expect(left.map((r) => r.key)).toEqual(["Private/tax.pdf", "notes.txt"]);

    fake.buckets.get("family-drive")!.keys.delete("Private/tax.pdf");
    await scan(owner, bucketId);
    expect(keys(await owner.get("/stars"))).toEqual(["notes.txt"]);

    expect((await owner.del("/stars", { bucket: bucketId, key: "notes.txt" })).data).toMatchObject({ starred: false });
    expect((await owner.del("/stars", { bucket: bucketId, key: "notes.txt" })).status).toBe(200);
    expect((await owner.get("/stars")).data.items).toEqual([]);
    expect((await owner.get(`/object?bucket=${bucketId}&key=notes.txt`)).data.starred).toBe(false);
  });

  it("follows unicode names through a rename without touching look-alike folders", async () => {
    const { owner, bucketId } = await withFiles();
    fake.put("family-drive", "Fotos/Ünïcödé 😀.jpg", "dd");
    fake.put("family-drive", "Fotos extra/other.jpg", "e");
    await scan(owner, bucketId);
    expect((await owner.post("/stars", { bucket: bucketId, key: "Fotos/Ünïcödé 😀.jpg" })).status).toBe(200);
    expect((await owner.post("/stars", { bucket: bucketId, key: "Fotos extra/other.jpg" })).status).toBe(200);

    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Fotos/", name: "Bilder ✨" })).status).toBe(200);
    expect(keys(await owner.get("/stars")).sort()).toEqual(["Bilder ✨/Ünïcödé 😀.jpg", "Fotos extra/other.jpg"]);
    const list = await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Bilder ✨/")}`);
    expect(list.data.files[0]).toMatchObject({ name: "Ünïcödé 😀.jpg", starred: true });
  });

  it("carries everyone's stars when a guest editor moves things", async () => {
    const { owner, bucketId } = await withFiles();
    const { guest } = await inviteGuest(owner, bucketId, "Wedding 2026/", "editor");
    await owner.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" });
    await guest.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" });
    expect((await guest.post("/files/rename", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg", name: "haldi-first.jpg" })).status).toBe(200);
    expect(keys(await owner.get("/stars"))).toEqual(["Wedding 2026/haldi-first.jpg"]);
    expect(keys(await guest.get("/stars"))).toEqual(["Wedding 2026/haldi-first.jpg"]);
  });

  it("frees the limit from stars that no longer show, and holds it otherwise", async () => {
    const { owner, bucketId } = await withFiles();
    const d = getDb();
    const ownerId = (d.prepare("select id from users where role = 'owner'").get() as { id: number }).id;
    const add = d.prepare("insert into stars (user_id, bucket_id, key, created_at) values (?, ?, ?, 1)");
    const object = d.prepare("insert into objects (bucket_id, key, parent, name, size, last_modified, kind) values (?, ?, 'Bulk/', ?, 1, 1, 'doc')");
    d.exec("begin");
    for (let i = 0; i < STAR_LIMIT; i++) add.run(ownerId, bucketId, `Gone/file-${i}.txt`);
    d.exec("commit");

    expect((await owner.post("/stars", { bucket: bucketId, key: "notes.txt" })).status).toBe(200);
    expect(keys(await owner.get("/stars"))).toEqual(["notes.txt"]);
    expect((d.prepare("select count(*) as n from stars").get() as { n: number }).n).toBe(1);

    d.exec("begin");
    for (let i = 1; i < STAR_LIMIT; i++) {
      object.run(bucketId, `Bulk/file-${i}.txt`, `file-${i}.txt`);
      add.run(ownerId, bucketId, `Bulk/file-${i}.txt`);
    }
    d.exec("commit");
    const full = await owner.post("/stars", { bucket: bucketId, key: "Private/tax.pdf" });
    expect(full.status).toBe(403);
    expect(full.data.error.message).toMatch(/up to 5,000/);
    expect((await owner.post("/stars", { bucket: bucketId, key: "notes.txt" })).status).toBe(200);
  });

  it("frees a guest's limit from stars on things no longer shared", async () => {
    const { owner, bucketId } = await withFiles();
    const { guest } = await inviteGuest(owner, bucketId, "Wedding 2026/");
    const d = getDb();
    const guestId = (d.prepare("select id from users where role = 'guest'").get() as { id: number }).id;
    const add = d.prepare("insert into stars (user_id, bucket_id, key, created_at) values (?, ?, ?, 1)");
    d.exec("begin");
    add.run(guestId, bucketId, "Private/tax.pdf");
    for (let i = 1; i < STAR_LIMIT; i++) add.run(guestId, bucketId, `Gone/file-${i}.txt`);
    d.exec("commit");
    expect((await guest.post("/stars", { bucket: bucketId, key: "Wedding 2026/haldi-01.jpg" })).status).toBe(200);
    const left = d.prepare("select key from stars where user_id = ?").all(guestId) as { key: string }[];
    expect(left.map((r) => r.key)).toEqual(["Wedding 2026/haldi-01.jpg"]);
  });
});
