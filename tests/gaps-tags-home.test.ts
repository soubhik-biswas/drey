import { beforeEach, describe, expect, it } from "vitest";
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
  fake.put("family-drive", "Taxes/2025/old-form16.pdf", "o".repeat(120));
  fake.put("family-drive", "Videos/reception.mp4", "v".repeat(5000));
  fake.put("family-drive", "Wedding/haldi-01.jpg", "h1");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "h2");
  fake.put("family-drive", "Wedding/Sangeet/dance.mp4", "d".repeat(300));
  await scan(owner, bucketId);
  return { owner, bucketId };
}

async function invite(owner: Client, bucketId: number, target: string, role: string, email: string, endsAt = Date.now() + 30 * DAY) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role, endsAt });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  return guest;
}

const keys = (r: { data: { items: { key: string }[] } }) => r.data.items.map((i) => i.key).sort();

describe("smart folder where rule", () => {
  it("limits matches to a chosen folder and reports the place", async () => {
    const { owner, bucketId } = await seeded();
    const anywhere = await owner.post("/smart-folders/preview", { rules: { kind: "pdf" } });
    expect(keys(anywhere)).toEqual(["Taxes/2025/old-form16.pdf", "Taxes/2026/form16.pdf"]);
    const inside = await owner.post("/smart-folders/preview", { rules: { kind: "pdf", where: { bucket: bucketId, prefix: "Taxes/2026" } } });
    expect(keys(inside)).toEqual(["Taxes/2026/form16.pdf"]);
    const whole = await owner.post("/smart-folders/preview", { rules: { where: { bucket: bucketId, prefix: "Wedding/" } } });
    expect(keys(whole)).toEqual(["Wedding/Sangeet/dance.mp4", "Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);

    const saved = await owner.post("/smart-folders", { name: "This year's tax", rules: { kind: "pdf", where: { bucket: bucketId, prefix: "Taxes/2026/" } } });
    expect(saved.status).toBe(200);
    expect(saved.data.folder.rules.where).toEqual({ bucket: bucketId, prefix: "Taxes/2026/" });
    expect(saved.data.folder.place).toEqual({ bucketId, bucketName: "family-drive", prefix: "Taxes/2026/" });
    expect(saved.data.folder.count).toBe(1);

    const cleared = await owner.patch(`/smart-folders/${saved.data.folder.id}`, { rules: { kind: "pdf" } });
    expect(cleared.data.folder.place).toBeNull();
    expect(cleared.data.folder.count).toBe(2);
  });

  it("rejects places that don't exist or can't be opened", async () => {
    const { owner, bucketId } = await seeded();
    const bad = (where: unknown) => owner.post("/smart-folders/preview", { rules: { kind: "pdf", where } });
    expect((await bad({ bucket: 999, prefix: "" })).status).toBe(400);
    expect((await bad({ bucket: bucketId, prefix: "Nowhere/" })).status).toBe(400);
    expect((await bad({ bucket: "x" })).status).toBe(400);
    expect((await bad("Taxes/")).status).toBe(400);
    expect((await bad({ bucket: bucketId, prefix: 4 })).status).toBe(400);
    expect((await owner.post("/smart-folders/preview", { rules: { where: null } })).status).toBe(400);

    const guest = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await guest.post("/smart-folders/preview", { rules: { where: { bucket: bucketId, prefix: "Taxes/" } } })).status).toBe(400);
    const theirs = await guest.post("/smart-folders/preview", { rules: { where: { bucket: bucketId, prefix: "Wedding/Sangeet/" } } });
    expect(keys(theirs)).toEqual(["Wedding/Sangeet/dance.mp4"]);
  });

  it("follows the folder when it moves", async () => {
    const { owner, bucketId } = await seeded();
    const saved = await owner.post("/smart-folders", { name: "Sangeet", rules: { where: { bucket: bucketId, prefix: "Wedding/Sangeet/" } } });
    const mv = await owner.post("/files/move", { bucket: bucketId, keys: ["Wedding/"], dest: "Videos/" });
    expect(mv.status).toBe(200);
    const after = await owner.get(`/smart-folders/${saved.data.folder.id}`);
    expect(after.data.folder.rules.where).toEqual({ bucket: bucketId, prefix: "Videos/Wedding/Sangeet/" });
    expect(keys(await owner.get(`/smart-folders/${saved.data.folder.id}/files`))).toEqual(["Videos/Wedding/Sangeet/dance.mp4"]);
  });

  it("lists places and folders to pick from, within each person's access", async () => {
    const { owner, bucketId } = await seeded();
    expect((await owner.get("/smart-folders/places")).data.places).toEqual([{ bucketId, bucketName: "family-drive", prefix: "" }]);
    const top = await owner.get(`/smart-folders/places?bucket=${bucketId}`);
    expect(top.data.folders.map((f: { prefix: string }) => f.prefix)).toEqual(["Taxes/", "Videos/", "Wedding/"]);
    const sub = await owner.get(`/smart-folders/places?bucket=${bucketId}&prefix=Wedding/`);
    expect(sub.data.folders).toEqual([{ prefix: "Wedding/Sangeet/", name: "Sangeet" }]);

    const guest = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await guest.get("/smart-folders/places")).data.places).toEqual([{ bucketId, bucketName: "family-drive", prefix: "Wedding/" }]);
    expect((await guest.get(`/smart-folders/places?bucket=${bucketId}`)).status).toBe(404);
    expect((await guest.get(`/smart-folders/places?bucket=${bucketId}&prefix=Wedding/`)).data.folders).toHaveLength(1);
    expect((await new Client().get("/smart-folders/places")).status).toBe(401);
  });
});

describe("creating tags from the tags page", () => {
  it("lists the storages each person may add tags to", async () => {
    const { owner, bucketId } = await seeded();
    expect((await owner.get("/tags")).data.creatable).toEqual([{ id: bucketId, name: "family-drive" }]);
    const editor = await invite(owner, bucketId, "Wedding/", "editor", "ed@example.com");
    const viewer = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await editor.get("/tags")).data.creatable).toEqual([{ id: bucketId, name: "family-drive" }]);
    expect((await viewer.get("/tags")).data.creatable).toEqual([]);
    const made = await editor.post("/tags", { bucket: bucketId, name: "Family", colour: "ok" });
    expect(made.status).toBe(200);
    expect((await editor.get("/tags")).data.tags.map((t: { name: string }) => t.name)).toEqual(["Family"]);
  });
});

describe("tag activity", () => {
  it("logs making, renaming, recolouring, deleting and tagging", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Taxes", colour: "action" })).data.tag;
    await owner.patch(`/tags/${tag.id}`, { name: "Tax papers" });
    await owner.patch(`/tags/${tag.id}`, { colour: "brass" });
    await owner.patch(`/tags/${tag.id}`, { name: "Tax papers", colour: "brass" });
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tag.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tag.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", remove: [tag.id] });
    await owner.del(`/tags/${tag.id}`);
    expect((await owner.del(`/tags/${tag.id}`)).status).toBe(404);

    const log = await owner.get("/activity?action=tag.");
    const rows = (log.data.items as { action: string; key: string | null; bucket_name: string; detail: string }[]).reverse();
    expect(rows.map((r) => r.action)).toEqual(["tag.create", "tag.rename", "tag.colour", "tag.file", "tag.file", "tag.delete"]);
    expect(rows.every((r) => r.bucket_name === "family-drive")).toBe(true);
    const detail = rows.map((r) => JSON.parse(r.detail));
    expect(detail[0]).toEqual({ tag: "Taxes", colour: "action" });
    expect(detail[1]).toEqual({ tag: "Tax papers", from: "Taxes" });
    expect(detail[2]).toEqual({ tag: "Tax papers", colour: "brass" });
    expect(rows[3].key).toBe("Taxes/2026/form16.pdf");
    expect(detail[3]).toEqual({ tagged: ["Tax papers"], untagged: [] });
    expect(detail[4]).toEqual({ tagged: [], untagged: ["Tax papers"] });
    expect(detail[5]).toEqual({ tag: "Tax papers", count: 0 });
  });

  it("doesn't log refused changes", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Taxes" })).data.tag;
    const viewer = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    expect((await viewer.patch(`/tags/${tag.id}`, { name: "Mine" })).status).toBe(403);
    expect((await viewer.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tag.id] })).status).toBe(403);
    expect((await owner.post("/tags", { bucket: bucketId, name: "taxes" })).status).toBe(409);
    const log = await owner.get("/activity?action=tag.");
    expect(log.data.items.map((r: { action: string }) => r.action)).toEqual(["tag.create"]);
  });
});

describe("tags in search and photos", () => {
  it("adds tag ids to file results but not folders", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Haldi" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tag.id] });
    const r = await owner.get("/search?q=haldi");
    const byKey = Object.fromEntries(r.data.hits.map((h: { key: string; tags?: number[] }) => [h.key, h.tags]));
    expect(byKey["Wedding/haldi-01.jpg"]).toEqual([tag.id]);
    expect(byKey["Wedding/haldi-02.jpg"]).toEqual([]);
    const folders = await owner.get("/search?q=wedding");
    const folder = folders.data.hits.find((h: { folder: boolean }) => h.folder);
    expect(folder).toBeTruthy();
    expect(folder.tags).toBeUndefined();
  });

  it("adds tags to photos, counts them and filters by tag within access", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Haldi" })).data.tag;
    const other = (await owner.post("/tags", { bucket: bucketId, name: "Dance" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tag.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/Sangeet/dance.mp4", add: [other.id] });
    await owner.post("/tags/file", { bucket: bucketId, key: "Taxes/2026/form16.pdf", add: [tag.id] });

    const all = await owner.get("/photos");
    const tagsOf = Object.fromEntries(all.data.items.map((i: { key: string; tags: number[] }) => [i.key, i.tags]));
    expect(tagsOf["Wedding/haldi-01.jpg"]).toEqual([tag.id]);
    expect(tagsOf["Wedding/haldi-02.jpg"]).toEqual([]);
    expect(all.data.tagCounts).toEqual(expect.arrayContaining([{ id: tag.id, count: 1 }, { id: other.id, count: 1 }]));

    const filtered = await owner.get(`/photos?tag=${tag.id}`);
    expect(keys(filtered)).toEqual(["Wedding/haldi-01.jpg"]);
    expect(filtered.data.counts.all).toBe(1);
    expect((await owner.get("/photos?tag=abc")).status).toBe(400);

    const guest = await invite(owner, bucketId, "Wedding/Sangeet/", "viewer", "view@example.com");
    const theirs = await guest.get("/photos");
    expect(keys(theirs)).toEqual(["Wedding/Sangeet/dance.mp4"]);
    expect(theirs.data.tagCounts).toEqual([{ id: other.id, count: 1 }]);
    expect(keys(await guest.get(`/photos?tag=${tag.id}`))).toEqual([]);
  });
});

describe("home", () => {
  it("starts with every tile, and saves order and hidden tiles per person", async () => {
    const { owner, bucketId } = await seeded();
    const first = await owner.get("/home");
    expect(first.status).toBe(200);
    expect(first.data.layout).toEqual({ order: ["cover", "actions", "continue", "pinned", "memory", "suggestion", "storage"], hidden: [], custom: false });
    expect(first.data.storage).toMatchObject({ ready: 5624, archive: 0, freeze: 0, storages: 1 });
    expect(first.data.storage.bytes).toBe(5624);

    const saved = await owner.call("PUT", "/home/layout", { order: ["memory", "pinned"], hidden: ["storage"] });
    expect(saved.data.layout).toEqual({ order: ["cover", "actions", "memory", "pinned", "continue", "suggestion", "storage"], hidden: ["storage"], custom: true });
    expect((await owner.get("/home")).data.layout.order[2]).toBe("memory");
    expect((await owner.call("PUT", "/home/layout", { order: ["memory", "memory"] })).status).toBe(400);
    expect((await owner.call("PUT", "/home/layout", { order: ["weather"] })).status).toBe(400);
    expect((await owner.call("PUT", "/home/layout", { hidden: "storage" })).status).toBe(400);
    expect((await owner.call("PUT", "/home/layout", { hidden: [] })).data.layout.order[2]).toBe("memory");

    const guest = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com");
    const theirs = await guest.get("/home");
    expect(theirs.data.layout.order).toEqual(["cover", "actions", "continue", "pinned", "memory", "suggestion"]);
    expect(theirs.data.storage).toBeNull();
    expect((await guest.call("PUT", "/home/layout", { hidden: ["storage"] })).status).toBe(400);
    await guest.call("PUT", "/home/layout", { hidden: ["memory"] });
    expect((await owner.get("/home")).data.layout.hidden).toEqual([]);

    const reset = await owner.del("/home/layout");
    expect(reset.data.layout).toEqual({ order: ["cover", "actions", "continue", "pinned", "memory", "suggestion", "storage"], hidden: [], custom: false });
    expect((await guest.get("/home")).data.layout.hidden).toEqual(["memory"]);
    expect((await new Client().get("/home")).status).toBe(401);
    expect((await new Client().call("PUT", "/home/layout", { hidden: [] })).status).toBe(401);
  });

  it("suggests the share ending soonest, then duplicates, and remembers Not now", async () => {
    const { owner, bucketId } = await seeded();
    expect((await owner.get("/home")).data.suggestion).toBeNull();
    fake.put("family-drive", "Wedding/haldi-01-copy.jpg", "h1");
    await scan(owner, bucketId);
    const dup = (await owner.get("/home")).data.suggestion;
    expect(dup).toMatchObject({ id: "duplicates", kind: "duplicates", extraCopies: 1, wasted: 2 });

    const endsAt = Date.now() + 2 * DAY;
    await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt });
    await owner.post("/shares", { bucket: bucketId, target: "Taxes/", kind: "link", role: "viewer", endsAt: Date.now() + 20 * DAY });
    const ending = (await owner.get("/home")).data.suggestion;
    expect(ending).toMatchObject({ kind: "share-ending", shareKind: "link", targetName: "Wedding", target: "Wedding/", bucketName: "family-drive" });

    const next = await owner.post("/home/suggestion/dismiss", { id: ending.id });
    expect(next.data.suggestion.kind).toBe("duplicates");
    expect((await owner.get("/home")).data.suggestion.kind).toBe("duplicates");
    expect((await owner.post("/home/suggestion/dismiss", { id: "duplicates" })).data.suggestion).toBeNull();
    expect((await owner.get("/home")).data.suggestion).toBeNull();
    expect((await owner.post("/home/suggestion/dismiss", { id: "share-ending:999:1" })).status).toBe(404);
    expect((await owner.post("/home/suggestion/dismiss", { id: 5 })).status).toBe(400);
    expect((await owner.get("/home")).data.layout.custom).toBe(false);
  });

  it("tells guests when their access ends soon, and keeps owner suggestions to the owner", async () => {
    const { owner, bucketId } = await seeded();
    const guest = await invite(owner, bucketId, "Wedding/", "viewer", "view@example.com", Date.now() + 3 * DAY);
    fake.put("family-drive", "Wedding/haldi-01-copy.jpg", "h1");
    await scan(owner, bucketId);
    const s = (await guest.get("/home")).data.suggestion;
    expect(s).toMatchObject({ kind: "access-ending", targetName: "Wedding", target: "Wedding/", targetType: "folder" });
    expect((await guest.post("/home/suggestion/dismiss", { id: "duplicates" })).status).toBe(404);
    expect((await guest.post("/home/suggestion/dismiss", { id: s.id })).data.suggestion).toBeNull();
    expect((await owner.get("/home")).data.suggestion.kind).toBe("share-ending");
  });
});

describe("people who aren't signed in", () => {
  it("keeps Home, places and tags away from scripts and link visitors", async () => {
    const { owner, bucketId } = await seeded();
    const tag = (await owner.post("/tags", { bucket: bucketId, name: "Haldi ✨ 祭り" })).data.tag;
    await owner.post("/tags/file", { bucket: bucketId, key: "Wedding/haldi-01.jpg", add: [tag.id] });
    const t = await owner.post("/tokens", { name: "photo-script", role: "viewer", bucket: bucketId, prefix: "" });
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    const link = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + 30 * DAY });
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });

    for (const who of [script, visitor]) {
      expect((await who.get("/home")).status).toBe(401);
      expect((await who.call("PUT", "/home/layout", { hidden: [] })).status).toBe(401);
      expect((await who.post("/home/suggestion/dismiss", { id: "duplicates" })).status).toBe(401);
      expect((await who.get("/smart-folders/places")).status).toBe(401);
      expect((await who.get(`/photos?tag=${tag.id}`)).status).toBe(400);
      const photos = await who.get("/photos");
      expect(photos.status).toBe(200);
      expect(photos.data.items.length).toBeGreaterThan(0);
      expect(photos.data.items.every((i: { tags?: unknown }) => i.tags === undefined)).toBe(true);
      expect(photos.data.tagCounts).toEqual([]);
    }
    const found = await script.get("/search?q=haldi");
    expect(found.data.hits.length).toBeGreaterThan(0);
    expect(found.data.hits.every((h: { tags?: unknown }) => h.tags === undefined)).toBe(true);

    const log = await owner.get("/activity?action=tag.");
    expect(JSON.parse(log.data.items.at(-1).detail)).toEqual({ tag: "Haldi ✨ 祭り", colour: tag.colour });
  });

  it("can put off copies while a share ending soon is still showing", async () => {
    const { owner, bucketId } = await seeded();
    fake.put("family-drive", "Wedding/haldi-01-copy.jpg", "h1");
    await scan(owner, bucketId);
    await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + 2 * DAY });
    const ending = (await owner.get("/home")).data.suggestion;
    expect(ending.kind).toBe("share-ending");
    const after = await owner.post("/home/suggestion/dismiss", { id: "duplicates" });
    expect(after.status).toBe(200);
    expect(after.data.suggestion.id).toBe(ending.id);
    expect((await owner.post("/home/suggestion/dismiss", { id: ending.id })).data.suggestion).toBeNull();
  });
});
