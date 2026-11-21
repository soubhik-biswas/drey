import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function seeded() {
  const { owner, bucketId } = await setupOwner(fake);
  fake.put("family-drive", "Taxes/2026/form16.pdf", "f".repeat(200));
  fake.put("family-drive", "Taxes/2026/rent-receipt.pdf", "r".repeat(50));
  fake.put("family-drive", "Videos/reception.mp4", "v".repeat(5000), "STANDARD", new Date(Date.now() - 400 * DAY));
  fake.put("family-drive", "Wedding/haldi-01.jpg", "h");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "h");
  await scan(owner, bucketId);
  return { owner, bucketId };
}

async function invite(owner: Client, bucketId: number, target: string, role: string, email: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  return guest;
}

describe("tags", () => {
  it("creates, renames, recolours and deletes tags with validation", async () => {
    const { owner, bucketId } = await seeded();
    const t = await owner.post("/tags", { bucket: bucketId, name: "  Taxes  ", colour: "action" });
    expect(t.status).toBe(200);
    expect(t.data.tag).toMatchObject({ name: "Taxes", colour: "action", count: 0, bucketName: "family-drive" });
    expect((await owner.post("/tags", { bucket: bucketId, name: "taxes" })).status).toBe(409);
    expect((await owner.post("/tags", { bucket: bucketId, name: "" })).status).toBe(400);
    expect((await owner.post("/tags", { bucket: bucketId, name: "x".repeat(41) })).status).toBe(400);
    expect((await owner.post("/tags", { bucket: bucketId, name: "House", colour: "hotpink" })).status).toBe(400);
    const house = await owner.post("/tags", { bucket: bucketId, name: "House" });
    expect(house.data.tag.colour).toBeTruthy();
    const renamed = await owner.patch(`/tags/${t.data.tag.id}`, { name: "Tax papers", colour: "brass" });
    expect(renamed.data.tag).toMatchObject({ name: "Tax papers", colour: "brass" });
    expect((await owner.patch(`/tags/${t.data.tag.id}`, { name: "house" })).status).toBe(409);
    const list = await owner.get(`/tags?bucket=${bucketId}`);
    expect(list.data.tags.map((x: { name: string }) => x.name)).toEqual(["House", "Tax papers"]);
    expect(list.data.canManage).toBe(true);
    expect((await owner.del(`/tags/${house.data.tag.id}`)).status).toBe(200);
    expect((await owner.get(`/tags?bucket=${bucketId}`)).data.tags).toHaveLength(1);
    expect((await owner.del(`/tags/${house.data.tag.id}`)).status).toBe(404);
    expect((await new Client().get("/tags")).status).toBe(401);
  });

  it("tags and untags files, and rejects folders, missing files and foreign tags", async () => {
    const { owner, bucketId } = await seeded();
    const tax = (await owner.post("/tags", { bucket: bucketId, name: "Taxes" })).data.tag;
    const r = await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tax.id] });
    expect(r.data.tags).toEqual([tax.id]);
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/rent-receipt.pdf", add: [tax.id] });
    const folder = await owner.get(`/tags/folder?bucket=${bucketId}&prefix=Taxes/2026/`);
    expect(folder.data.files).toEqual({ "Taxes/2026/form16.pdf": [tax.id], "Taxes/2026/rent-receipt.pdf": [tax.id] });
    expect(folder.data.tags[0].count).toBe(2);
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Taxes/2026/form16.pdf`)).data.tags).toEqual([tax.id]);
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", remove: [tax.id] });
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Taxes/2026/form16.pdf`)).data.tags).toEqual([]);
    expect((await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/", add: [tax.id] })).status).toBe(400);
    expect((await owner.post("/tags/file", { bucket: bucketId, key: "nope.pdf", add: [tax.id] })).status).toBe(404);
    expect((await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: ["1"] })).status).toBe(400);
    fake.addBucket("second-drive");
    const b2 = await owner.post("/buckets", { name: "second-drive", region: "ap-south-1", auth: "key", accessKeyId: "AKIATEST", secretAccessKey: "secret" });
    const other = (await owner.post("/tags", { bucket: b2.data.bucket.id, name: "Elsewhere" })).data.tag;
    expect((await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [other.id] })).status).toBe(400);
  });

  it("follows renames and moves, and drops on delete", async () => {
    const { owner, bucketId } = await seeded();
    const tax = (await owner.post("/tags", { bucket: bucketId, name: "Taxes" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tax.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/rent-receipt.pdf", add: [tax.id] });
    await owner.post("/files/rename", { bucket: bucketId, key: "Taxes/2026/form16.pdf", name: "form-16.pdf" });
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Taxes/2026/form-16.pdf`)).data.tags).toEqual([tax.id]);
    await owner.post("/files/move", { bucket: bucketId, keys: ["Taxes/2026/form-16.pdf"], dest: "Wedding/" });
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Wedding/form-16.pdf`)).data.tags).toEqual([tax.id]);
    await owner.post("/files/rename", { bucket: bucketId, key: "Taxes/", name: "Tax" });
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Tax/2026/rent-receipt.pdf`)).data.tags).toEqual([tax.id]);
    const files = await owner.get(`/tags/${tax.id}/files`);
    expect(files.data.items.map((i: { key: string }) => i.key).sort()).toEqual(["Tax/2026/rent-receipt.pdf", "Wedding/form-16.pdf"]);
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/form-16.pdf"] });
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Tax/"] });
    expect((await owner.get(`/tags?bucket=${bucketId}`)).data.tags[0].count).toBe(0);
    fake.put("family-drive", "Wedding/form-16.pdf", "back");
    await scan(owner, bucketId);
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Wedding/form-16.pdf`)).data.tags).toEqual([]);
  });

  it("lets editors tag inside their share, keeps viewers read-only and hides other files", async () => {
    const { owner, bucketId } = await seeded();
    const tax = (await owner.post("/tags", { bucket: bucketId, name: "Taxes" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tax.id] });
    const editor = await invite(owner, bucketId, "Wedding/", "editor", "ed@example.com");
    const viewer = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    const seen = await editor.get(`/tags?bucket=${bucketId}`);
    expect(seen.data.tags).toEqual([expect.objectContaining({ name: "Taxes", count: 0 })]);
    expect(seen.data.canCreate).toBe(true);
    const fam = await editor.post("/tags", { bucket: bucketId, name: "Family" });
    expect(fam.status).toBe(200);
    expect((await editor.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [fam.data.tag.id] })).status).toBe(200);
    expect((await editor.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", remove: [tax.id] })).status).toBe(403);
    expect((await editor.patch(`/tags/${tax.id}`, { name: "Mine" })).status).toBe(403);
    expect((await editor.del(`/tags/${tax.id}`)).status).toBe(403);
    expect((await editor.get(`/tags/${tax.id}/files`)).data.items).toEqual([]);
    expect((await viewer.post("/tags", { bucket: bucketId, name: "Nope" })).status).toBe(403);
    expect((await viewer.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-02.jpg", add: [fam.data.tag.id] })).status).toBe(403);
    expect((await viewer.get(`/tags/folder?bucket=${bucketId}&prefix=Wedding/`)).data.files).toEqual({ "Wedding/haldi-01.jpg": [fam.data.tag.id] });
    expect((await viewer.get(`/tags/folder?bucket=${bucketId}&prefix=Taxes/2026/`)).status).toBe(403);
    expect((await viewer.get(`/tags/file?bucket=${bucketId}&key=Taxes/2026/form16.pdf`)).status).toBe(403);
  });
});

describe("smart folders", () => {
  it("matches rules, saves per person and filters by access", async () => {
    const { owner, bucketId } = await seeded();
    const tax = (await owner.post("/tags", { bucket: bucketId, name: "Taxes" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tax.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tax.id] });
    const keys = (r: { data: { items: { key: string }[] } }) => r.data.items.map((i) => i.key).sort();

    expect(keys(await owner.post("/smart-folders/preview", { rules: { kind: "video" } }))).toEqual(["Videos/reception.mp4"]);
    expect(keys(await owner.post("/smart-folders/preview", { rules: { tags: [tax.id], kind: "pdf" } }))).toEqual(["Taxes/2026/form16.pdf"]);
    expect(keys(await owner.post("/smart-folders/preview", { rules: { nameContains: "HALDI" } }))).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);
    expect(keys(await owner.post("/smart-folders/preview", { rules: { sizeOver: 100 } }))).toEqual(["Taxes/2026/form16.pdf", "Videos/reception.mp4"]);
    const recent = await owner.post("/smart-folders/preview", { rules: { modifiedWithinDays: 30, kind: "video" } });
    expect(recent.data.total).toBe(0);
    const big = await owner.post("/smart-folders/preview", { rules: { sizeOver: 1000 } });
    expect(big.data).toMatchObject({ total: 1, bytes: 5000 });
    expect(big.data.items[0]).toMatchObject({ bucketId, bucketName: "family-drive", name: "reception.mp4", kind: "video", tags: [] });

    expect((await owner.post("/smart-folders/preview", { rules: {} })).status).toBe(400);
    expect((await owner.post("/smart-folders/preview", { rules: { kind: "spreadsheet" } })).status).toBe(400);
    expect((await owner.post("/smart-folders/preview", { rules: { tags: [9999] } })).status).toBe(400);
    expect((await owner.post("/smart-folders/preview", { rules: { modifiedWithinDays: 0 } })).status).toBe(400);
    expect((await owner.post("/smart-folders", { name: "", rules: { kind: "video" } })).status).toBe(400);

    const saved = await owner.post("/smart-folders", { name: "Tax things", rules: { tags: [tax.id] } });
    expect(saved.data.folder).toMatchObject({ name: "Tax things", count: 2, rules: { tags: [tax.id] } });
    const id = saved.data.folder.id;
    expect(keys(await owner.get(`/smart-folders/${id}/files`))).toEqual(["Taxes/2026/form16.pdf", "Wedding/haldi-01.jpg"]);
    const edited = await owner.patch(`/smart-folders/${id}`, { name: "Tax PDFs", rules: { tags: [tax.id], kind: "pdf" } });
    expect(edited.data.folder).toMatchObject({ name: "Tax PDFs", count: 1 });
    expect((await owner.get("/smart-folders")).data.folders).toHaveLength(1);

    const guest = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await guest.get("/smart-folders")).data.folders).toEqual([]);
    expect((await guest.get(`/smart-folders/${id}/files`)).status).toBe(404);
    expect((await guest.patch(`/smart-folders/${id}`, { name: "Mine" })).status).toBe(404);
    expect((await guest.del(`/smart-folders/${id}`)).status).toBe(404);
    expect(keys(await guest.post("/smart-folders/preview", { rules: { tags: [tax.id] } }))).toEqual(["Wedding/haldi-01.jpg"]);
    expect(keys(await guest.post("/smart-folders/preview", { rules: { sizeOver: 0 } }))).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);
    const theirs = await guest.post("/smart-folders", { name: "Wedding photos", rules: { kind: "image" } });
    expect(theirs.data.folder.count).toBe(2);

    await owner.del(`/tags/${tax.id}`);
    expect((await owner.get(`/smart-folders/${id}`)).data.folder.rules).toEqual({ kind: "pdf" });
    const after = (await owner.get("/smart-folders")).data.folders[0];
    expect(after.rules).toEqual({ kind: "pdf" });
    expect(after.count).toBe(2);
    expect((await owner.del(`/smart-folders/${id}`)).status).toBe(200);
    expect((await owner.get("/smart-folders")).data.folders).toEqual([]);
    expect((await new Client().get("/smart-folders")).status).toBe(401);
  });
});

describe("tag privacy and cleanup", () => {
  it("shows read-only guests only the tags on files they can reach", async () => {
    const { owner, bucketId } = await seeded();
    const tax = (await owner.post("/tags", { bucket: bucketId, name: "Divorce papers" })).data.tag;
    const fam = (await owner.post("/tags", { bucket: bucketId, name: "Family" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tax.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [fam.id] });
    const viewer = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await viewer.get(`/tags?bucket=${bucketId}`)).data.tags.map((t: { name: string }) => t.name)).toEqual(["Family"]);
    expect((await viewer.get(`/tags/folder?bucket=${bucketId}&prefix=Wedding/`)).data.tags.map((t: { name: string }) => t.name)).toEqual(["Family"]);
    expect((await viewer.get(`/tags/${tax.id}/files`)).status).toBe(404);
    expect((await viewer.post("/smart-folders/preview", { rules: { tags: [tax.id] } })).status).toBe(400);
    const editor = await invite(owner, bucketId, "Wedding/", "editor", "ed@example.com");
    expect((await editor.get(`/tags?bucket=${bucketId}`)).data.tags).toHaveLength(2);
  });

  it("drops tags of files removed outside the app on the next scan", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Party" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tag.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-02.jpg", add: [tag.id] });
    fake.buckets.get("family-drive")!.keys.delete("Wedding/haldi-01.jpg");
    await scan(owner, bucketId);
    fake.put("family-drive", "Wedding/haldi-01.jpg", "new photo");
    await scan(owner, bucketId);
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Wedding/haldi-01.jpg`)).data.tags).toEqual([]);
    expect((await owner.get(`/tags/file?bucket=${bucketId}&key=Wedding/haldi-02.jpg`)).data.tags).toEqual([tag.id]);
  });
});
