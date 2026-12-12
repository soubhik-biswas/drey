import { beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { getBucket } from "@/lib/buckets";
import type { ObjectRow } from "@/lib/indexer";
import { makeThumb } from "@/lib/thumbs";
import { analysePending } from "@/lib/photo-traits";
import type { IndexedFile } from "@/lib/organise-index";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

function scene(seed: number, w = 640, h = 480) {
  const shapes = Array.from({ length: 24 }, (_, i) => {
    const n = (i + 1) * (seed + 3);
    return `<rect x="${(n * 97) % w}" y="${(n * 61) % h}" width="${40 + ((n * 13) % 120)}" height="${30 + ((n * 7) % 90)}" fill="#${((n * 2654435761) % 0xffffff).toString(16).padStart(6, "0")}"/>`;
  }).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#c9b8a3"/>${shapes}</svg>`);
}

describe("organise facts from the index", () => {
  it("lists a folder with stored look-alike hashes and blur verdicts, without reading the files", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/sharp.jpg", await sharp(scene(1)).jpeg().toBuffer());
    fake.put("family-drive", "Trip/soft.jpg", await sharp(scene(2)).blur(12).jpeg().toBuffer());
    fake.put("family-drive", "Trip/notes.txt", Buffer.from("hello"));
    fake.put("family-drive", "Trip/Day 2/later.jpg", await sharp(scene(3)).jpeg().toBuffer());
    await scan(owner, bucketId);
    for (const o of getDb().prepare("select * from objects where kind = 'image'").all() as ObjectRow[]) await makeThumb(getBucket(bucketId), o);
    await analysePending(getBucket, { max: 100, maxMs: 60_000 });

    const top = await owner.get(`/organise/facts?bucket=${bucketId}&prefix=Trip/`);
    expect(top.status).toBe(200);
    const byKey = new Map((top.data.files as IndexedFile[]).map((f) => [f.key, f]));
    expect([...byKey.keys()].sort()).toEqual(["Trip/notes.txt", "Trip/sharp.jpg", "Trip/soft.jpg"]);
    expect(byKey.get("Trip/sharp.jpg")).toMatchObject({ blurry: false, look: expect.stringMatching(/^[0-9a-f]{16}$/) });
    expect(byKey.get("Trip/soft.jpg")).toMatchObject({ blurry: true });
    expect(byKey.get("Trip/notes.txt")).toMatchObject({ blurry: null, look: null });
    expect(top.data.folders).toEqual(["Trip/Day 2/"]);

    const deep = await owner.get(`/organise/facts?bucket=${bucketId}&prefix=Trip/&recursive=1`);
    expect((deep.data.files as IndexedFile[]).map((f) => f.key)).toContain("Trip/Day 2/later.jpg");
  });

  it("forgets a stored hash once the file changes", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.jpg", await sharp(scene(4)).jpeg().toBuffer());
    await scan(owner, bucketId);
    for (const o of getDb().prepare("select * from objects").all() as ObjectRow[]) await makeThumb(getBucket(bucketId), o);
    await analysePending(getBucket, { max: 10, maxMs: 60_000 });
    getDb().prepare("update objects set etag = 'changed' where key = 'a.jpg'").run();
    const r = await owner.get(`/organise/facts?bucket=${bucketId}&prefix=`);
    expect(r.data.files[0]).toMatchObject({ key: "a.jpg", look: null, blurry: null });
  });

  it("refuses people without access", async () => {
    const { bucketId } = await setupOwner(fake);
    const stranger = new Client();
    expect((await stranger.get(`/organise/facts?bucket=${bucketId}&prefix=`)).status).toBe(401);
  });
});
