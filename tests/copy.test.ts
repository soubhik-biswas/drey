import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { copyName } from "@/lib/paths";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;
const BUCKET = "family-drive";

async function withFiles() {
  const ctx = await setupOwner(fake);
  fake.put(BUCKET, "Wedding 2026/", "");
  fake.put(BUCKET, "Wedding 2026/haldi-01.jpg", "haldi");
  fake.put(BUCKET, "Wedding 2026/Video/sangeet.mp4", "dance");
  fake.put(BUCKET, "Albums/", "");
  fake.put(BUCKET, "Private/tax.pdf", "tax");
  fake.put(BUCKET, "notes", "plain");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

async function guestWith(owner: Client, bucketId: number, target: string, role: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: `${role}@example.com`, role, endsAt: Date.now() + DAY });
  expect(s.status).toBe(200);
  const guest = new Client();
  const accepted = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: `Guest ${role}`, password: "long-enough-pass" });
  expect(accepted.status).toBe(200);
  return guest;
}

const names = async (c: Client, bucketId: number, prefix: string) => {
  const r = await c.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`);
  return { folders: r.data.folders.map((f: { name: string }) => f.name), files: r.data.files.map((f: { name: string }) => f.name), raw: r.data };
};

describe("copy", () => {
  it("copies a file to another folder, keeps the original and indexes the copy", async () => {
    const { owner, bucketId } = await withFiles();
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"], dest: "Albums/" });
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ copied: 1, to: ["Albums/haldi-01.jpg"], skipped: [] });
    expect(fake.current(BUCKET, "Albums/haldi-01.jpg")?.body.toString()).toBe("haldi");
    expect(fake.current(BUCKET, "Wedding 2026/haldi-01.jpg")).not.toBeNull();
    expect(fake.calls).toContain("CopyObject");
    const listed = await names(owner, bucketId, "Albums/");
    expect(listed.files).toEqual(["haldi-01.jpg"]);
    expect(listed.raw.files[0].uploadedBy).toBe("Ritika Sen");
    const log = getDb().prepare("select * from activity where action = 'file.copy'").get() as { key: string; detail: string };
    expect(log.key).toBe("Wedding 2026/haldi-01.jpg");
    expect(JSON.parse(log.detail)).toMatchObject({ dest: "Albums/", count: 1 });
  });

  it("copies a whole folder with everything inside it", async () => {
    const { owner, bucketId } = await withFiles();
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/"], dest: "Albums/" });
    expect(r.status).toBe(200);
    expect(r.data.copied).toBe(2);
    expect(r.data.to).toEqual(["Albums/Wedding 2026/"]);
    expect(fake.liveKeys(BUCKET).filter((k) => k.startsWith("Albums/Wedding 2026/"))).toEqual([
      "Albums/Wedding 2026/",
      "Albums/Wedding 2026/Video/sangeet.mp4",
      "Albums/Wedding 2026/haldi-01.jpg",
    ]);
    expect(fake.liveKeys(BUCKET)).toContain("Wedding 2026/Video/sangeet.mp4");
    expect((await names(owner, bucketId, "Albums/")).folders).toEqual(["Wedding 2026"]);
    expect((await names(owner, bucketId, "Albums/Wedding 2026/Video/")).files).toEqual(["sangeet.mp4"]);
  });

  it("names clashes “name (copy).ext”, then “name (copy 2).ext”", async () => {
    const { owner, bucketId } = await withFiles();
    const copy = (keys: string[], dest: string) => owner.post("/files/copy", { bucket: bucketId, keys, dest });
    expect((await copy(["Wedding 2026/haldi-01.jpg"], "Wedding 2026/")).data.to).toEqual(["Wedding 2026/haldi-01 (copy).jpg"]);
    expect((await copy(["Wedding 2026/haldi-01.jpg"], "Wedding 2026/")).data.to).toEqual(["Wedding 2026/haldi-01 (copy 2).jpg"]);
    expect((await copy(["Wedding 2026/haldi-01 (copy).jpg"], "Wedding 2026/")).data.to).toEqual(["Wedding 2026/haldi-01 (copy 3).jpg"]);
    expect((await copy(["notes"], "")).data.to).toEqual(["notes (copy)"]);
    expect((await copy(["Wedding 2026/"], "")).data.to).toEqual(["Wedding 2026 (copy)/"]);
    expect(fake.liveKeys(BUCKET)).toContain("Wedding 2026 (copy)/Video/sangeet.mp4");
    expect((await names(owner, bucketId, "Wedding 2026/")).files).toEqual(["haldi-01 (copy 2).jpg", "haldi-01 (copy 3).jpg", "haldi-01 (copy).jpg", "haldi-01.jpg"]);
    expect(copyName("v1.2", () => false, { folder: true })).toBe("v1.2 (copy)");
  });

  it("refuses a guest who can view but not add files", async () => {
    const { owner, bucketId } = await withFiles();
    const viewer = await guestWith(owner, bucketId, "Wedding 2026/", "viewer");
    const r = await viewer.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"], dest: "Wedding 2026/" });
    expect(r.status).toBe(403);
    expect(fake.liveKeys(BUCKET).filter((k) => k.includes("(copy)"))).toEqual([]);
  });

  it("lets an uploader copy inside their share but nowhere else", async () => {
    const { owner, bucketId } = await withFiles();
    const uploader = await guestWith(owner, bucketId, "Wedding 2026/", "uploader");
    const inside = await uploader.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"], dest: "Wedding 2026/Video/" });
    expect(inside.status).toBe(200);
    expect(fake.current(BUCKET, "Wedding 2026/Video/haldi-01.jpg")).not.toBeNull();
    expect((await uploader.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"], dest: "Albums/" })).status).toBe(403);
    expect((await uploader.post("/files/copy", { bucket: bucketId, keys: ["Private/tax.pdf"], dest: "Wedding 2026/" })).status).toBe(403);
    expect(fake.current(BUCKET, "Wedding 2026/tax.pdf")).toBeNull();
  });

  it("rejects bad requests with a clear message", async () => {
    const { owner, bucketId } = await withFiles();
    const copy = (body: Record<string, unknown>) => owner.post("/files/copy", { bucket: bucketId, ...body });
    expect((await copy({ keys: [], dest: "" })).status).toBe(400);
    expect((await copy({ keys: "Wedding 2026/", dest: "" })).status).toBe(400);
    expect((await copy({ keys: ["Wedding 2026/"], dest: "Wedding 2026/Video/" })).data.error.message).toMatch(/into itself/);
    expect((await copy({ keys: ["Wedding 2026/haldi-01.jpg"], dest: "Nowhere/" })).status).toBe(404);
    expect((await copy({ keys: ["Wedding 2026/gone.jpg"], dest: "Albums/" })).status).toBe(404);
    expect((await copy({ keys: [".drey/secret"], dest: "Albums/" })).status).toBe(400);
  });

  it("refuses archived files and leaves them out of folder copies", async () => {
    const { owner, bucketId } = await withFiles();
    fake.put(BUCKET, "Wedding 2026/old.jpg", "old", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    const single = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/old.jpg"], dest: "Albums/" });
    expect(single.status).toBe(409);
    expect(single.data.error.message).toMatch(/Deep freeze/);
    const folder = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/"], dest: "Albums/" });
    expect(folder.status).toBe(200);
    expect(folder.data).toMatchObject({ copied: 2, skipped: ["Wedding 2026/old.jpg"] });
    expect(fake.current(BUCKET, "Albums/Wedding 2026/old.jpg")).toBeNull();
  });

  it("copies files over 5 GB in parts", async () => {
    await withFiles();
    const { copyObject } = await import("@/lib/files");
    const { getBucket } = await import("@/lib/buckets");
    const bucket = getBucket(1);
    await copyObject(bucket, "Wedding 2026/haldi-01.jpg", "Albums/big.jpg", 6 * 1024 ** 3);
    expect(fake.calls).toContain("UploadPartCopy");
    expect(fake.calls).not.toContain("CopyObject");
    expect(fake.current(BUCKET, "Albums/big.jpg")?.body.toString()).toBe("haldi");
  });

  it("keeps the extension's case in copy names", () => {
    expect(copyName("Photo.JPG", () => false)).toBe("Photo (copy).JPG");
    expect(copyName("Photo (copy).JPG", (c) => c === "Photo (copy).JPG")).toBe("Photo (copy 2).JPG");
    expect(copyName(".env", () => false)).toBe(".env (copy)");
  });

  it("gives copies running at the same time different names", async () => {
    const { owner, bucketId } = await withFiles();
    const copy = () => owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/haldi-01.jpg"], dest: "Wedding 2026/" });
    const [a, b] = await Promise.all([copy(), copy()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([...a.data.to, ...b.data.to].sort()).toEqual(["Wedding 2026/haldi-01 (copy 2).jpg", "Wedding 2026/haldi-01 (copy).jpg"]);
  });

  it("keeps the storage class, and copies brought-back Archive files as ready ones", async () => {
    const { owner, bucketId } = await withFiles();
    fake.put(BUCKET, "Wedding 2026/rare.jpg", "rare", "STANDARD_IA");
    fake.put(BUCKET, "Wedding 2026/back.jpg", "back", "GLACIER");
    fake.finishRestore(BUCKET, "Wedding 2026/back.jpg");
    await scan(owner, bucketId);
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/"], dest: "Albums/" });
    expect(r.status).toBe(200);
    expect(r.data.skipped).toEqual([]);
    expect(fake.current(BUCKET, "Albums/Wedding 2026/rare.jpg")?.storageClass).toBe("STANDARD_IA");
    expect(fake.current(BUCKET, "Albums/Wedding 2026/back.jpg")?.storageClass).toBe("STANDARD");
    const single = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/back.jpg"], dest: "Albums/" });
    expect(single.status).toBe(200);
  });

  it("stops listing a folder once it has too many files", async () => {
    const { owner, bucketId } = await withFiles();
    for (let i = 0; i < 10_050; i++) fake.put(BUCKET, `Big/${String(i).padStart(5, "0")}.txt`, "x");
    await scan(owner, bucketId);
    fake.calls.length = 0;
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Big/"], dest: "Albums/" });
    expect(r.status).toBe(400);
    expect(r.data.error.message).toMatch(/10,000 files/);
    expect(fake.calls).not.toContain("CopyObject");
  });

  it("refuses a folder whose copied paths would be too long", async () => {
    const { owner, bucketId } = await withFiles();
    fake.put(BUCKET, `Deep/${"a".repeat(250)}/${"b".repeat(250)}/${"c".repeat(250)}/eeeee/${"d".repeat(255)}`, "x");
    await scan(owner, bucketId);
    fake.calls.length = 0;
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Deep/"], dest: "Albums/" });
    expect(r.status).toBe(400);
    expect(r.data.error.message).toMatch(/paths must be/i);
    expect(fake.calls).not.toContain("CopyObject");
  });

  it("logs a copy that stopped part way and says how far it got", async () => {
    const { owner, bucketId } = await withFiles();
    const real = fake.handle.bind(fake);
    fake.handle = async (op, i) => {
      if (op === "CopyObject" && String(i.Key).endsWith("sangeet.mp4")) throw Object.assign(new Error("SlowDown"), { name: "SlowDown", $metadata: { httpStatusCode: 503 } });
      return real(op, i);
    };
    const r = await owner.post("/files/copy", { bucket: bucketId, keys: ["Wedding 2026/"], dest: "Albums/" });
    expect(r.status).toBe(502);
    expect(r.data.error.copied).toBe(1);
    expect(r.data.error.message).toMatch(/Copied 1 file/);
    const log = getDb().prepare("select detail from activity where action = 'file.copy'").get() as { detail: string };
    expect(JSON.parse(log.detail)).toMatchObject({ count: 1, partial: true });
  });

  it("keeps the file type when copying in parts", async () => {
    await withFiles();
    fake.put(BUCKET, "Wedding 2026/film.mov", "film", "STANDARD", new Date(), "video/quicktime");
    const { copyObject } = await import("@/lib/files");
    const { getBucket } = await import("@/lib/buckets");
    await copyObject(getBucket(1), "Wedding 2026/film.mov", "Albums/film.mov", 6 * 1024 ** 3, "STANDARD_IA");
    const copy = fake.current(BUCKET, "Albums/film.mov");
    expect(copy?.contentType).toBe("video/quicktime");
    expect(copy?.storageClass).toBe("STANDARD_IA");
  });
});
