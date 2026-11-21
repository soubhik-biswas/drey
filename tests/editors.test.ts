import crypto from "node:crypto";
import { describe, expect, it, beforeEach } from "vitest";
import { zipSync, strToU8 } from "fflate";
import sharp from "sharp";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { setS3Factory, type S3Port } from "@/lib/s3";
import { getDb } from "@/lib/db";
import { editedName, MAX_RENDERS, parseImageEdit, renderEdit } from "@/lib/editors";
import { parseCentral } from "@/lib/zip";

let fake: FakeS3;
let gets: { key: string; range: string | null }[];
const B = "family-drive";
const etagOf = (b: Buffer) => crypto.createHash("md5").update(b).digest("hex");

// The shared fake ignores Range and If-Match, so these tests add both on top of it.
function withRanges(f: FakeS3): S3Port {
  const base = f.port();
  return {
    presign: base.presign,
    send: async (command: { constructor: { name: string }; input: Record<string, any> }) => {
      const op = command.constructor.name;
      const i = command.input;
      if (op === "PutObjectCommand" && i.IfMatch) {
        const cur = f.current(i.Bucket, i.Key);
        if (!cur || `"${etagOf(cur.body)}"` !== i.IfMatch)
          throw Object.assign(new Error("PreconditionFailed"), { name: "PreconditionFailed", $metadata: { httpStatusCode: 412 } });
      }
      if (op !== "GetObjectCommand") return base.send(command);
      const r = await base.send(command);
      const full = Buffer.from(await r.Body.transformToByteArray());
      gets.push({ key: i.Key, range: i.Range ?? null });
      const m = /^bytes=(\d+)-(\d+)$/.exec(i.Range ?? "");
      const body = m ? full.subarray(Number(m[1]), Number(m[2]) + 1) : full;
      return {
        ...r,
        ContentLength: body.length,
        Body: {
          transformToByteArray: async () => new Uint8Array(body),
          transformToString: async () => body.toString(),
          transformToWebStream: () => new Blob([new Uint8Array(body)]).stream(),
        },
      };
    },
  };
}

beforeEach(() => {
  ({ fake } = freshEnv());
  gets = [];
  setS3Factory(() => withRanges(fake));
});

async function tokenClient(owner: Client, role: "viewer" | "editor", bucketId: number) {
  const t = await owner.post("/tokens", { name: `${role}-script`, role, bucket: bucketId, prefix: "" });
  return new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
}

describe("text editor", () => {
  it("opens text, saves a new version and keeps line endings", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Documents/notes.md", "﻿# To do\r\n- caterer\r\n");
    await scan(owner, bucketId);
    const open = await owner.get(`/edit/text?bucket=${bucketId}&key=Documents/notes.md`);
    expect(open.status).toBe(200);
    expect(open.data).toMatchObject({ text: "# To do\n- caterer\n", eol: "crlf", bom: true, versioning: true });
    const saved = await owner.post("/edit/text", {
      bucket: bucketId,
      key: "Documents/notes.md",
      text: "# To do\n- caterer\n- invites\n",
      baseEtag: open.data.etag,
      eol: "crlf",
      bom: true,
    });
    expect(saved.status).toBe(200);
    expect(fake.current(B, "Documents/notes.md")!.body.toString()).toBe("﻿# To do\r\n- caterer\r\n- invites\r\n");
    expect(saved.data.etag).not.toBe(open.data.etag);
    expect(fake.buckets.get(B)!.keys.get("Documents/notes.md")).toHaveLength(2);
    const row = getDb().prepare("select uploaded_by, size from objects where key = 'Documents/notes.md'").get() as { uploaded_by: string; size: number };
    expect(row.uploaded_by).toBe("Ritika Sen");
    expect(row.size).toBe(saved.data.size);
  });

  it("refuses a save when the file changed since it was opened, unless told to overwrite", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "todo.txt", "one");
    await scan(owner, bucketId);
    const open = await owner.get(`/edit/text?bucket=${bucketId}&key=todo.txt`);
    fake.put(B, "todo.txt", "changed on the laptop");
    const clash = await owner.post("/edit/text", { bucket: bucketId, key: "todo.txt", text: "two", baseEtag: open.data.etag });
    expect(clash.status).toBe(409);
    expect(clash.data.error.code).toBe("edit_conflict");
    expect(clash.data.error.etag).toBe(etagOf(Buffer.from("changed on the laptop")));
    expect(fake.current(B, "todo.txt")!.body.toString()).toBe("changed on the laptop");
    const forced = await owner.post("/edit/text", { bucket: bucketId, key: "todo.txt", text: "two", force: true });
    expect(forced.status).toBe(200);
    expect(fake.current(B, "todo.txt")!.body.toString()).toBe("two");
  });

  it("checks size, type, encoding and permission", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "big.txt", "a".repeat(2 * 1024 ** 2 + 1));
    fake.put(B, "photo.jpg", "jpg");
    fake.put(B, "latin.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    fake.put(B, "ok.txt", "hello");
    await scan(owner, bucketId);
    expect((await owner.get(`/edit/text?bucket=${bucketId}&key=big.txt`)).data.error.code).toBe("too_big");
    expect((await owner.get(`/edit/text?bucket=${bucketId}&key=photo.jpg`)).data.error.code).toBe("not_text");
    expect((await owner.get(`/edit/text?bucket=${bucketId}&key=latin.txt`)).data.error.code).toBe("not_text");
    const open = await owner.get(`/edit/text?bucket=${bucketId}&key=ok.txt`);
    const tooBig = await owner.post("/edit/text", { bucket: bucketId, key: "ok.txt", text: "é".repeat(1024 ** 2 + 1), baseEtag: open.data.etag });
    expect(tooBig.data.error.code).toBe("too_big");
    expect((await owner.post("/edit/text", { bucket: bucketId, key: "ok.txt", text: 5, baseEtag: open.data.etag })).status).toBe(400);

    const viewer = await tokenClient(owner, "viewer", bucketId);
    expect((await viewer.get(`/edit/text?bucket=${bucketId}&key=ok.txt`)).status).toBe(200);
    expect((await viewer.post("/edit/text", { bucket: bucketId, key: "ok.txt", text: "x", baseEtag: open.data.etag })).status).toBe(403);
    const editor = await tokenClient(owner, "editor", bucketId);
    expect((await editor.post("/edit/text", { bucket: bucketId, key: "ok.txt", text: "by script", baseEtag: open.data.etag })).status).toBe(200);
    expect(fake.current(B, "ok.txt")!.body.toString()).toBe("by script");
  });
});

async function photo(width = 40, height = 20) {
  const left = await sharp({ create: { width: width / 2, height, channels: 3, background: { r: 180, g: 0, b: 0 } } })
    .png()
    .toBuffer();
  return sharp({ create: { width, height, channels: 3, background: { r: 0, g: 0, b: 180 } } })
    .composite([{ input: left, left: 0, top: 0 }])
    .png()
    .toBuffer();
}

async function pixel(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return { r: data[i], g: data[i + 1], b: data[i + 2], width: info.width, height: info.height };
}

describe("image editor", () => {
  it("rotates, flips and crops into a copy and leaves the original alone", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const original = await photo();
    fake.put(B, "Wedding/mehendi.png", original);
    await scan(owner, bucketId);
    const r = await owner.post("/edit/image", { bucket: bucketId, key: "Wedding/mehendi.png", rotate: 90, flipH: false, crop: { x: 0, y: 0, w: 1, h: 0.5 } });
    expect(r.status).toBe(200);
    expect(r.data.key).toBe("Wedding/mehendi (edited).png");
    expect(fake.current(B, "Wedding/mehendi.png")!.body.equals(original)).toBe(true);
    const out = fake.current(B, "Wedding/mehendi (edited).png")!.body;
    // A clockwise turn puts the red left half on top; the crop keeps only that half.
    const top = await pixel(out, 5, 5);
    expect([top.width, top.height]).toEqual([20, 20]);
    expect(top.r).toBeGreaterThan(150);
    expect(top.b).toBeLessThan(50);
    const again = await owner.post("/edit/image", { bucket: bucketId, key: "Wedding/mehendi.png", flipH: true });
    expect(again.data.key).toBe("Wedding/mehendi (edited 2).png");
    const flipped = await pixel(fake.current(B, again.data.key)!.body, 2, 2);
    expect(flipped.b).toBeGreaterThan(150);
  });

  it("replaces the original as a new version and detects changes made elsewhere", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "a.png", await photo());
    await scan(owner, bucketId);
    const info = await owner.get(`/edit/image?bucket=${bucketId}&key=a.png`);
    expect(info.data).toMatchObject({ versioning: true, reason: null });
    const brighter = await owner.post("/edit/image", {
      bucket: bucketId,
      key: "a.png",
      mode: "replace",
      baseEtag: info.data.etag,
      adjust: { brightness: 100, contrast: 0, warmth: 0 },
    });
    expect(brighter.status).toBe(200);
    expect(brighter.data).toMatchObject({ key: "a.png", replaced: true });
    expect(fake.buckets.get(B)!.keys.get("a.png")).toHaveLength(2);
    const stale = await owner.post("/edit/image", { bucket: bucketId, key: "a.png", mode: "replace", baseEtag: info.data.etag, rotate: 180 });
    expect(stale.status).toBe(409);
    expect(stale.data.error.code).toBe("edit_conflict");
  });

  it("validates edits and needs edit access", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "a.png", await photo());
    fake.put(B, "clip.gif", "gif");
    await scan(owner, bucketId);
    expect((await owner.post("/edit/image", { bucket: bucketId, key: "a.png" })).data.error.code).toBe("no_change");
    expect((await owner.post("/edit/image", { bucket: bucketId, key: "a.png", rotate: 45 })).status).toBe(400);
    expect((await owner.post("/edit/image", { bucket: bucketId, key: "clip.gif", rotate: 90 })).data.error.code).toBe("not_editable");
    const viewer = await tokenClient(owner, "viewer", bucketId);
    expect((await viewer.post("/edit/image", { bucket: bucketId, key: "a.png", rotate: 90 })).status).toBe(403);
    expect((await viewer.get(`/edit/image?bucket=${bucketId}&key=a.png`)).status).toBe(403);
    expect(fake.liveKeys(B)).toEqual(["a.png", "clip.gif"]);
  });

  it("parses and names edits", () => {
    expect(parseImageEdit({ crop: { x: 0, y: 0, w: 1, h: 1 } }).crop).toBeNull();
    expect(parseImageEdit({ crop: { x: 0.5, y: 0.2, w: 0.9, h: 0.5 } }).crop).toEqual({ x: 0.5, y: 0.2, w: 0.5, h: 0.5 });
    expect(parseImageEdit({ adjust: { brightness: 400, warmth: "x" } }).adjust).toEqual({ brightness: 100, contrast: 0, warmth: 0 });
    expect(editedName("IMG.jpg", () => false)).toBe("IMG (edited).jpg");
    expect(editedName("IMG.jpg", (n) => n === "IMG (edited).jpg")).toBe("IMG (edited 2).jpg");
    expect(editedName("scan", () => false)).toBe("scan (edited)");
  });
});

describe("inside zip files", () => {
  const made = new Date(Date.UTC(2026, 10, 14, 9, 30, 0));
  function exportZip() {
    return Buffer.from(
      zipSync({
        "Wedding 2026/": [new Uint8Array(0), { mtime: made }],
        "Wedding 2026/Haldi/notes.txt": [strToU8("haldi ".repeat(500)), { level: 9, mtime: made }],
        "Wedding 2026/list.csv": [strToU8("name,table\nDev,4\n"), { level: 0, mtime: made }],
        "README.txt": [strToU8("Read me first"), { level: 6, mtime: made }],
      }),
    );
  }

  it("lists entries with range reads only", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Downloads/export.zip", exportZip());
    await scan(owner, bucketId);
    const r = await owner.get(`/zip/list?bucket=${bucketId}&key=Downloads/export.zip`);
    expect(r.status).toBe(200);
    expect(r.data.download).toBe(true);
    const byPath = Object.fromEntries(r.data.entries.map((e: { path: string }) => [e.path, e]));
    expect(Object.keys(byPath).sort()).toEqual(["README.txt", "Wedding 2026/", "Wedding 2026/Haldi/notes.txt", "Wedding 2026/list.csv"]);
    expect(byPath["Wedding 2026/"].folder).toBe(true);
    expect(byPath["Wedding 2026/Haldi/notes.txt"].size).toBe(3000);
    expect(byPath["Wedding 2026/Haldi/notes.txt"].compressedSize).toBeLessThan(3000);
    expect(byPath["README.txt"].modified).toBeTypeOf("number");
    const zipGets = gets.filter((g) => g.key === "Downloads/export.zip");
    expect(zipGets.length).toBeGreaterThan(0);
    expect(zipGets.every((g) => g.range)).toBe(true);
  });

  it("streams one file out of the zip, stored or deflated", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "export.zip", exportZip());
    await scan(owner, bucketId);
    const list = await owner.get(`/zip/list?bucket=${bucketId}&key=export.zip`);
    const find = (p: string) => list.data.entries.find((e: { path: string }) => e.path === p).index;
    const notes = await owner.get(`/zip/entry?bucket=${bucketId}&key=export.zip&index=${find("Wedding 2026/Haldi/notes.txt")}`);
    expect(notes.status).toBe(200);
    expect(notes.data).toBe("haldi ".repeat(500));
    expect(notes.headers.get("content-disposition")).toContain('filename="notes.txt"');
    expect(notes.headers.get("content-length")).toBe("3000");
    const csv = await owner.get(`/zip/entry?bucket=${bucketId}&key=export.zip&index=${find("Wedding 2026/list.csv")}`);
    expect(csv.data).toBe("name,table\nDev,4\n");
    expect((await owner.get(`/zip/entry?bucket=${bucketId}&key=export.zip&index=${find("Wedding 2026/")}`)).status).toBe(400);
    expect((await owner.get(`/zip/entry?bucket=${bucketId}&key=export.zip&index=99`)).status).toBe(404);
    expect(gets.filter((g) => g.key === "export.zip").every((g) => g.range)).toBe(true);
  });

  it("explains files that aren't zips and respects link download settings", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "fake.zip", "this is not a zip at all, just words");
    fake.put(B, "tiny.zip", "PK");
    fake.put(B, "Share/export.zip", exportZip());
    await scan(owner, bucketId);
    expect((await owner.get(`/zip/list?bucket=${bucketId}&key=fake.zip`)).data.error.code).toBe("not_zip");
    expect((await owner.get(`/zip/list?bucket=${bucketId}&key=tiny.zip`)).data.error.code).toBe("not_zip");
    const link = await owner.post("/shares", {
      bucket: bucketId,
      target: "Share/",
      kind: "link",
      role: "viewer",
      endsAt: Date.now() + 86400_000,
      allowDownload: false,
    });
    expect(link.status).toBe(200);
    const guest = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    const list = await guest.get(`/zip/list?bucket=${bucketId}&key=Share/export.zip`);
    expect(list.status).toBe(200);
    expect(list.data.download).toBe(false);
    expect((await guest.get(`/zip/entry?bucket=${bucketId}&key=Share/export.zip&index=0`)).status).toBe(404);
    expect((await guest.get(`/zip/list?bucket=${bucketId}&key=fake.zip`)).status).toBe(403);
  });

  it("reads zip64 sizes and offsets from the extra field", () => {
    const name = Buffer.from("big.bin");
    const extra = Buffer.alloc(4 + 24);
    extra.writeUInt16LE(0x0001, 0);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(5n * 1024n ** 3n, 4);
    extra.writeBigUInt64LE(4n * 1024n ** 3n, 12);
    extra.writeBigUInt64LE(6n * 1024n ** 3n, 20);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(0x800, 8);
    head.writeUInt16LE(8, 10);
    head.writeUInt32LE(0xffffffff, 20);
    head.writeUInt32LE(0xffffffff, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt16LE(extra.length, 30);
    head.writeUInt32LE(0xffffffff, 42);
    const [e] = parseCentral(Buffer.concat([head, name, extra]), 1);
    expect(e).toMatchObject({ path: "big.bin", size: 5 * 1024 ** 3, compressedSize: 4 * 1024 ** 3, offset: 6 * 1024 ** 3, supported: true, modified: null });
  });
});

describe("picture edits from shares", () => {
  it("lets an editor of a single shared picture replace it but not add copies beside it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Wedding/mehendi.png", await photo());
    await scan(owner, bucketId);
    const link = await owner.post("/shares", { bucket: bucketId, target: "Wedding/mehendi.png", kind: "link", role: "editor", endsAt: Date.now() + 86400_000 });
    expect(link.status).toBe(200);
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    const info = await visitor.get(`/edit/image?bucket=${bucketId}&key=Wedding/mehendi.png`);
    expect(info.data.copy).toBe(false);
    const copy = await visitor.post("/edit/image", { bucket: bucketId, key: "Wedding/mehendi.png", rotate: 90 });
    expect(copy.status).toBe(403);
    expect(fake.liveKeys(B)).toEqual(["Wedding/mehendi.png"]);
    const replaced = await visitor.post("/edit/image", { bucket: bucketId, key: "Wedding/mehendi.png", mode: "replace", baseEtag: info.data.etag, rotate: 90 });
    expect(replaced.status).toBe(200);
    expect((await owner.get(`/edit/image?bucket=${bucketId}&key=Wedding/mehendi.png`)).data.copy).toBe(true);
  });

  it("turns away picture saves beyond the render limit instead of queueing them", async () => {
    const input = await photo(400, 200);
    const edit = parseImageEdit({ rotate: 90 });
    const runs = Array.from({ length: MAX_RENDERS + 1 }, () => renderEdit(input, "png", edit).then(() => "ok", (e) => e.code));
    const results = await Promise.all(runs);
    expect(results.filter((r) => r === "busy")).toHaveLength(1);
    expect(await renderEdit(input, "png", edit)).toBeInstanceOf(Buffer);
  });
});
