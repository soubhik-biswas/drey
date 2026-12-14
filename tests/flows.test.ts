import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;

describe("setup and sign in", () => {
  it("lets only the first person create the owner", async () => {
    const a = new Client();
    expect((await a.get("/state")).data.setup.owner).toBe(false);
    const r = await a.post("/setup/owner", { name: "Ritika", email: "r@example.com", password: "correct-horse-staple", dreyName: "Sen Home" });
    expect(r.status).toBe(200);
    expect((await a.get("/state")).data.me.role).toBe("owner");
    const b = new Client();
    const again = await b.post("/setup/owner", { name: "Mallory", email: "m@example.com", password: "correct-horse-staple" });
    expect(again.status).toBe(403);
  });

  it("checks passwords and rate limits", async () => {
    await setupOwner(fake);
    const c = new Client();
    expect((await c.post("/auth/signin", { email: "ritika@example.com", password: "nope-nope-nope" })).status).toBe(401);
    const ok = await c.post("/auth/signin", { email: "RITIKA@example.com", password: "correct-horse-staple" });
    expect(ok.status).toBe(200);
    for (let i = 0; i < 8; i++) await c.post("/auth/signin", { email: "ritika@example.com", password: "wrong-wrong-wrong" });
    expect((await c.post("/auth/signin", { email: "ritika@example.com", password: "correct-horse-staple" })).status).toBe(429);
  });

  it("refuses cross-site writes", async () => {
    const c = new Client({ origin: "https://evil.example" });
    expect((await c.post("/setup/owner", { name: "x", email: "x@x.co", password: "correct-horse-staple" })).status).toBe(403);
  });

  it("runs bucket checks and fixes CORS and versioning", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    const checks = await owner.post(`/buckets/${bucketId}/checks`);
    expect(checks.data.ready).toBe(false);
    expect(checks.data.checks.find((c: { id: string }) => c.id === "cors").status).toBe("fail");
    expect(checks.data.checks.find((c: { id: string }) => c.id === "versioning").status).toBe("warn");
    expect(fake.liveKeys("family-drive")).toEqual([]);
    const fixed = await owner.post(`/buckets/${bucketId}/cors`);
    expect(fixed.data.ready).toBe(true);
    const v = await owner.post(`/buckets/${bucketId}/versioning`);
    expect(v.data.checks.find((c: { id: string }) => c.id === "versioning").status).toBe("pass");
  });

  it("stores the AWS secret encrypted", async () => {
    await setupOwner(fake);
    const row = getDb().prepare("select secret_enc from buckets").get() as { secret_enc: string };
    expect(row.secret_enc).not.toContain("secret");
    expect(row.secret_enc.startsWith("v1.")).toBe(true);
  });
});

describe("library", () => {
  it("indexes the bucket and lists folders with counts", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/2026/goa.jpg", "jpg");
    fake.put("family-drive", "Photos/2026/beach.jpg", "jpg2");
    fake.put("family-drive", "Documents/");
    fake.put("family-drive", "readme.txt", "hello");
    fake.put("family-drive", ".drey/check-x", "hidden");
    await scan(owner, bucketId);
    const root = await owner.get(`/list?bucket=${bucketId}&prefix=`);
    expect(root.status).toBe(200);
    expect(root.data.folders.map((f: { name: string }) => f.name)).toEqual(["Documents", "Photos"]);
    expect(root.data.folders.find((f: { name: string }) => f.name === "Photos").items).toBe(2);
    expect(root.data.files.map((f: { name: string }) => f.name)).toEqual(["readme.txt"]);
    const sub = await owner.get(`/list?bucket=${bucketId}&prefix=Photos/2026/`);
    expect(sub.data.crumbs.map((c: { name: string }) => c.name)).toEqual(["family-drive", "Photos", "2026"]);
    expect(sub.data.files).toHaveLength(2);
  });

  it("picks up changes made outside Drey when a folder opens", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.txt");
    await scan(owner, bucketId);
    fake.put("family-drive", "b.txt");
    fake.buckets.get("family-drive")!.keys.delete("a.txt");
    const r = await owner.get(`/list?bucket=${bucketId}&prefix=&refresh=1`);
    expect(r.data.files.map((f: { name: string }) => f.name)).toEqual(["b.txt"]);
  });

  it("creates folders, renames, moves and deletes", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/a.jpg", "a");
    fake.put("family-drive", "Trip/sub/b.jpg", "b");
    await scan(owner, bucketId);
    expect((await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Archive" })).status).toBe(200);
    expect((await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Archive" })).status).toBe(409);
    const ren = await owner.post("/files/rename", { bucket: bucketId, key: "Trip/a.jpg", name: "first.jpg" });
    expect(ren.status).toBe(200);
    expect(fake.liveKeys("family-drive")).toContain("Trip/first.jpg");
    const mv = await owner.post("/files/move", { bucket: bucketId, keys: ["Trip/"], dest: "Archive/" });
    expect(mv.status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual(["Archive/", "Archive/Trip/", "Archive/Trip/first.jpg", "Archive/Trip/sub/b.jpg"]);
    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Archive/"], dest: "Archive/Trip/" })).status).toBe(400);
    const del = await owner.post("/files/delete", { bucket: bucketId, keys: ["Archive/Trip/"] });
    expect(del.data).toMatchObject({ deleted: 2, recoverable: true });
    expect(fake.liveKeys("family-drive")).toEqual(["Archive/"]);
  });

  it("moves brought-back Archive files as ready ones and keeps other classes", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/back.jpg", "back", "GLACIER");
    fake.finishRestore("family-drive", "Old/back.jpg");
    fake.put("family-drive", "Old/deep.jpg", "deep", "DEEP_ARCHIVE");
    fake.finishRestore("family-drive", "Old/deep.jpg");
    fake.put("family-drive", "Old/rare.jpg", "rare", "STANDARD_IA");
    fake.put("family-drive", "solo.jpg", "solo", "GLACIER");
    fake.finishRestore("family-drive", "solo.jpg");
    await scan(owner, bucketId);
    expect((await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Moved" })).status).toBe(200);
    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Old/"], dest: "Moved/" })).status).toBe(200);
    expect((await owner.post("/files/rename", { bucket: bucketId, key: "solo.jpg", name: "single.jpg" })).status).toBe(200);
    expect(fake.current("family-drive", "Moved/Old/back.jpg")?.storageClass).toBe("STANDARD");
    expect(fake.current("family-drive", "Moved/Old/deep.jpg")?.storageClass).toBe("STANDARD");
    expect(fake.current("family-drive", "Moved/Old/rare.jpg")?.storageClass).toBe("STANDARD_IA");
    expect(fake.current("family-drive", "single.jpg")?.storageClass).toBe("STANDARD");
    expect((await owner.post("/files/copy", { bucket: bucketId, keys: ["single.jpg"], dest: "Moved/" })).status).toBe(200);
  });

  it("brings deleted files back through versioning", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await owner.post(`/buckets/${bucketId}/checks`);
    fake.put("family-drive", "contract.pdf", "pdf");
    await scan(owner, bucketId);
    await owner.post("/files/delete", { bucket: bucketId, keys: ["contract.pdf"] });
    const list = await owner.get(`/deleted?bucket=${bucketId}`);
    expect(list.data.items).toHaveLength(1);
    const item = list.data.items[0];
    expect(item.size).toBe(3);
    await owner.post("/deleted/restore", { bucket: bucketId, key: item.key, versionId: item.versionId });
    expect(fake.liveKeys("family-drive")).toEqual(["contract.pdf"]);
    expect((await owner.get(`/list?bucket=${bucketId}&prefix=&refresh=1`)).data.files).toHaveLength(1);
  });

  it("searches names and paths", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Documents/venue-contract-signed.pdf");
    fake.put("family-drive", "Photos/venue.jpg");
    await scan(owner, bucketId);
    const r = await owner.get(`/search?q=venue%20contract`);
    expect(r.data.hits.map((h: { key: string }) => h.key)).toEqual(["Documents/venue-contract-signed.pdf"]);
    const folders = await owner.get(`/search?q=Docu`);
    expect(folders.data.hits[0]).toMatchObject({ folder: true, key: "Documents/" });
  });
});

describe("uploads", () => {
  it("uploads small files with one signed PUT and refuses silent overwrites", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const start = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "a.txt", size: 5, type: "text/plain" });
    expect(start.data.mode).toBe("single");
    expect(start.data.headers["If-None-Match"]).toBe("*");
    fake.put("family-drive", "a.txt", "hello");
    expect((await owner.post(`/uploads/${start.data.id}/complete`, {})).status).toBe(200);
    const again = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "a.txt", size: 5 });
    expect(again.status).toBe(409);
    expect(again.data.error).toMatchObject({ code: "upload_conflict", suggestion: "a (1).txt", canReplace: true });
    const both = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "a.txt", size: 5, onConflict: "keepBoth" });
    expect(both.data.key).toBe("a (1).txt");
    const skip = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "a.txt", size: 5, onConflict: "skip" });
    expect(skip.data.skipped).toBe(true);
  });

  it("skips backup files that are already there with the same size", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Phone backup/2026/11/IMG_1.jpg", "12345");
    await scan(owner, bucketId);
    const same = await owner.post("/uploads/start", { bucket: bucketId, prefix: "Phone backup/", path: "2026/11/IMG_1.jpg", size: 5, onConflict: "skipSame" });
    expect(same.data.skipped).toBe(true);
    const different = await owner.post("/uploads/start", { bucket: bucketId, prefix: "Phone backup/", path: "2026/11/IMG_1.jpg", size: 9, onConflict: "skipSame" });
    expect(different.data.key).toBe("Phone backup/2026/11/IMG_1 (1).jpg");
  });

  it("uploads big files in parts and can resume", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const size = 40 * 1024 ** 2;
    const start = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "Videos/clip.mov", size });
    expect(start.status).toBe(200);
    expect(start.data).toMatchObject({ mode: "multipart", partCount: 3, key: "Videos/clip.mov" });
    const signed = await owner.post(`/uploads/${start.data.id}/sign`, { partNumbers: [1, 2, 3] });
    expect(Object.keys(signed.data.urls)).toEqual(["1", "2", "3"]);
    const e1 = fake.uploadPart("family-drive", start.data.uploadId, 1, "part1");
    const parts = await owner.get(`/uploads/${start.data.id}/parts`);
    expect(parts.data.parts).toEqual([{ PartNumber: 1, ETag: e1, Size: 5 }]);
    const e2 = fake.uploadPart("family-drive", start.data.uploadId, 2, "part2");
    const e3 = fake.uploadPart("family-drive", start.data.uploadId, 3, "part3");
    const done = await owner.post(`/uploads/${start.data.id}/complete`, {
      parts: [
        { PartNumber: 3, ETag: e3 },
        { PartNumber: 1, ETag: e1 },
        { PartNumber: 2, ETag: e2 },
      ],
    });
    expect(done.status).toBe(200);
    expect(fake.current("family-drive", "Videos/clip.mov")!.body.toString()).toBe("part1part2part3");
    const other = new Client();
    expect((await other.post(`/uploads/${start.data.id}/sign`, { partNumbers: [1] })).status).toBe(404);
  });
});

describe("sharing", () => {
  async function withWedding() {
    const ctx = await setupOwner(fake);
    fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
    fake.put("family-drive", "Wedding 2026/haldi-02.jpg", "b");
    fake.put("family-drive", "Private/tax.pdf", "c");
    await scan(ctx.owner, ctx.bucketId);
    return ctx;
  }

  it("invites a guest who sees only the shared folder with their role", async () => {
    const { owner, bucketId } = await withWedding();
    const s = await owner.post("/shares", {
      bucket: bucketId,
      target: "Wedding 2026/",
      kind: "user",
      email: "ananya@example.com",
      role: "uploader",
      endsAt: Date.now() + 10 * DAY,
      message: "Add your photos",
    });
    expect(s.status).toBe(200);
    const token = s.data.url.split("/invite/")[1];
    const guest = new Client();
    const info = await guest.get(`/invites/${token}`);
    expect(info.data).toMatchObject({ state: "ok", role: "uploader", targetName: "Wedding 2026", stats: { photos: 2 } });
    const accepted = await guest.post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
    expect(accepted.status).toBe(200);
    expect((await guest.get(`/invites/${token}`)).data).toEqual({ state: "invalid" });
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(200);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Private/`)).status).toBe(403);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=`)).status).toBe(403);
    const up = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "reception.jpg", size: 10 });
    expect(up.status).toBe(200);
    const replace = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "haldi-01.jpg", size: 10, onConflict: "replace" });
    expect(replace.status).toBe(403);
    const conflict = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "haldi-01.jpg", size: 10 });
    expect(conflict.data.error.canReplace).toBe(false);
    expect((await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"] })).status).toBe(403);
    expect((await guest.get(`/search?q=tax`)).data.hits).toEqual([]);
    const guestSearch = await guest.get(`/search?q=haldi`);
    expect(guestSearch.data.hits).toHaveLength(2);
    expect(guestSearch.data.stats).toMatchObject({ names: 2, docs: 0 });
    expect((await owner.get(`/search?q=haldi`)).data.stats).toMatchObject({ names: 3 });
    expect((await guest.get("/people")).status).toBe(403);
  });

  it("ends access when the share ends or stops", async () => {
    const { owner, bucketId } = await withWedding();
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "dev@example.com", role: "editor", endsAt: Date.now() + DAY });
    const token = s.data.url.split("/invite/")[1];
    const guest = new Client();
    await guest.post(`/invites/${token}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(200);
    await owner.del(`/shares/${s.data.share.id}`);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(403);
  });

  it("requires an end date in the future", async () => {
    const { owner, bucketId } = await withWedding();
    const bad = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() - 1000 });
    expect(bad.status).toBe(400);
    const none = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer" });
    expect(none.status).toBe(400);
  });

  it("protects links with a password and extends them", async () => {
    const { owner, bucketId } = await withWedding();
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() + DAY, password: "mehendi" });
    const token = s.data.url.split("/l/")[1];
    const visitor = new Client({ "x-drey-link": token });
    expect((await visitor.get(`/links/${token}`)).data).toMatchObject({ state: "ok", needsPassword: true, unlocked: false });
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(401);
    expect((await visitor.post(`/links/${token}/unlock`, { password: "wrong" })).status).toBe(401);
    expect((await visitor.post(`/links/${token}/unlock`, { password: "mehendi" })).status).toBe(200);
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(200);
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Private/`)).status).toBe(403);
    expect((await visitor.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "x.jpg", size: 1 })).status).toBe(403);
    const ext = await owner.patch(`/shares/${s.data.share.id}`, { endsAt: Date.now() + 30 * DAY });
    expect(ext.data.share.status).toBe("active");
    const shares = await owner.get("/shares");
    expect(shares.data.shares).toHaveLength(1);
  });

  it("keeps storage diagnostics from link visitors when storage can't be reached", async () => {
    const { owner, bucketId } = await withWedding();
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": s.data.url.split("/l/")[1] });
    fake.buckets.delete("family-drive");
    const seen = await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/&refresh=1`);
    expect(seen.status).toBe(200);
    expect(seen.data.bucket).toMatchObject({ reachable: false, region: null, lastError: null, lastErrorCode: null, lastErrorAt: null });
    expect(seen.data.error).toBe("These files can't be opened right now. Try again in a little while.");
    const own = await owner.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/&refresh=1`);
    expect(own.data.bucket).toMatchObject({ reachable: false, region: "ap-south-1", lastErrorCode: "NoSuchBucket" });
    expect(own.data.bucket.lastError).toBeTruthy();
    expect(own.data.error).toBe(own.data.bucket.lastError);
  });

  it("counts a pending invite that ends this week as ending soon", async () => {
    const { owner, bucketId } = await withWedding();
    await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "mira@example.com", role: "viewer", endsAt: Date.now() + DAY });
    await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() + 30 * DAY });
    const shares = (await owner.get("/shares")).data.shares as { kind: string; status: string; endingSoon: boolean }[];
    expect(shares.find((x) => x.kind === "user")).toMatchObject({ status: "pending", endingSoon: true });
    expect(shares.find((x) => x.kind === "link")).toMatchObject({ status: "active", endingSoon: false });
    expect((await owner.get("/state")).data.nav.endingSoon).toBe(shares.filter((x) => x.endingSoon).length);
  });

  it("lets the owner send a reset link and remove a guest", async () => {
    const { owner, bucketId } = await withWedding();
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "dev@example.com", role: "viewer", endsAt: Date.now() + DAY });
    const guest = new Client();
    await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
    const people = await owner.get("/people");
    expect(people.data.people).toHaveLength(1);
    const id = people.data.people[0].id;
    const reset = await owner.post(`/people/${id}/reset-link`);
    const rt = reset.data.url.split("/reset/")[1];
    const anon = new Client();
    expect((await anon.post(`/reset/${rt}`, { password: "brand-new-password" })).status).toBe(200);
    expect((await anon.post(`/reset/${rt}`, { password: "brand-new-password" })).status).toBe(400);
    expect((await new Client().post("/auth/signin", { email: "dev@example.com", password: "brand-new-password" })).status).toBe(200);
    await owner.del(`/people/${id}`);
    expect((await anon.get("/state")).data.me).toBeNull();
    const activity = await owner.get("/activity");
    expect(activity.data.items.map((a: { action: string }) => a.action)).toContain("people.remove");
  });
});
