import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { pendingThumbs, wantThumbs } from "@/lib/thumbs";
import { formatChecked, formatStorageRead } from "@/client/format";
import { listingSignature } from "@/components/library/util";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

type Listed = { checkedAt: number | null; previews: { waiting: number; total: number }; files: { key: string; thumb: boolean; previewPending: boolean }[] };

describe("previews in a folder", () => {
  it("says which tiles are still waiting and how many are done", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (const name of ["a.jpg", "b.jpg", "c.jpg", "notes.txt"]) fake.put("family-drive", `Trips/${name}`, name);
    await scan(owner, bucketId);
    getDb().prepare("update objects set thumb = 'made.webp' where key = 'Trips/a.jpg'").run();
    getDb().prepare("update objects set thumb = 'fail' where key = 'Trips/c.jpg'").run();
    const r = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trips/")}`)).data as Listed;
    expect(r.previews).toEqual({ waiting: 1, total: 2 });
    expect(Object.fromEntries(r.files.map((f) => [f.key, f.previewPending]))).toEqual({ "Trips/a.jpg": false, "Trips/b.jpg": true, "Trips/c.jpg": false, "Trips/notes.txt": false });
    expect(typeof r.checkedAt).toBe("number");
  });

  it("stops promising previews when they are switched off", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trips/a.jpg", "a");
    await scan(owner, bucketId);
    process.env.DREY_THUMBNAILS = "off";
    try {
      const r = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trips/")}`)).data as Listed;
      expect(r.previews.waiting).toBe(0);
      expect(r.files[0].previewPending).toBe(false);
    } finally {
      delete process.env.DREY_THUMBNAILS;
    }
  });

  it("makes the previews of an open folder before the rest of the storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/first.jpg", "1", "STANDARD", new Date("2020-01-01T00:00:00Z"));
    for (let i = 0; i < 6; i++) fake.put("family-drive", `New/n${i}.jpg`, `n${i}`, "STANDARD", new Date("2026-01-01T00:00:00Z"));
    await scan(owner, bucketId);
    expect(pendingThumbs(2).map((o) => o.key)).not.toContain("Old/first.jpg");
    await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Old/")}`);
    expect(pendingThumbs(2)[0].key).toBe("Old/first.jpg");
    wantThumbs(bucketId, "New/");
    expect(pendingThumbs(2)[0].key.startsWith("New/")).toBe(true);
  });

  it("reads the index as it is when asked to peek, without asking the storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trips/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Trips/later.jpg", "b");
    const peek = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trips/")}&peek=1`)).data as Listed;
    expect(peek.files.map((f) => f.key)).toEqual(["Trips/a.jpg"]);
    const checked = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trips/")}&refresh=1`)).data as Listed;
    expect(checked.files.map((f) => f.key)).toEqual(["Trips/a.jpg", "Trips/later.jpg"]);
  });
});

describe("when Photos was last checked", () => {
  it("gives the time of the last full read and whether one is running", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trips/a.jpg", "a");
    expect((await owner.get("/photos/progress")).data).toMatchObject({ checkedAt: null, checking: false });
    const before = Date.now();
    await scan(owner, bucketId);
    const r = (await owner.get("/photos?sorted=1")).data;
    expect(r.checkedAt).toBeGreaterThanOrEqual(before);
    expect(r).toMatchObject({ checking: false, canCheck: true });
    getDb().prepare("update buckets set scan_state = 'running'").run();
    expect((await owner.get(`/photos/progress?bucket=${bucketId}`)).data.checking).toBe(true);
  });
});

describe("noticing that a folder changed", () => {
  it("compares what a folder holds, not when it was read", () => {
    const a = { folders: [{ key: "Trips/" }], files: [{ key: "a.jpg", size: 10, lastModified: 5 }] };
    expect(listingSignature(a)).toBe(listingSignature({ ...a, files: [{ ...a.files[0] }] }));
    expect(listingSignature(a)).not.toBe(listingSignature({ ...a, files: [...a.files, { key: "b.jpg", size: 1, lastModified: 6 }] }));
    expect(listingSignature(a)).not.toBe(listingSignature({ ...a, files: [{ key: "a.jpg", size: 11, lastModified: 5 }] }));
    expect(listingSignature(a)).not.toBe(listingSignature({ ...a, folders: [] }));
  });

  it("says when it last checked in plain words", () => {
    const now = new Date(2026, 11, 12, 18, 0).getTime();
    expect(formatChecked(new Date(2026, 11, 12, 17, 17).getTime(), { now })).toBe("Folder checked 5:17 PM");
    expect(formatChecked(new Date(2026, 11, 11, 9, 5).getTime(), { now })).toBe("Folder checked yesterday at 9:05 AM");
  });

  it("keeps one folder's check and the whole storage's read apart in words", () => {
    const now = new Date(2026, 11, 14, 8, 30).getTime();
    expect(formatChecked(new Date(2026, 11, 14, 8, 29).getTime(), { now })).toBe("Folder checked 8:29 AM");
    expect(formatStorageRead(new Date(2026, 11, 14, 2, 55).getTime(), { now })).toBe("Whole storage read 2:55 AM");
    expect(formatStorageRead(new Date(2026, 11, 13, 2, 55).getTime(), { now })).toBe("Whole storage read yesterday at 2:55 AM");
  });
});

describe("opening a picture", () => {
  it("says a small picture is ready and which neighbours can be loaded ahead", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (const name of ["a.jpg", "b.jpg", "c.mp4"]) fake.put("family-drive", `Trips/${name}`, name);
    await scan(owner, bucketId);
    getDb().prepare("update objects set thumb = 'made.webp' where key in ('Trips/b.jpg', 'Trips/c.mp4')").run();
    type Opened = { thumb: boolean; prev: string | null; next: string | null; near: { key: string; thumb: boolean; preview: boolean; v: number }[] };
    const b = (await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Trips/b.jpg")}`)).data as Opened;
    expect(b.thumb).toBe(true);
    expect(b.near.map((n) => [n.key, n.thumb, n.preview])).toEqual([
      ["Trips/a.jpg", false, true],
      ["Trips/c.mp4", true, false],
    ]);
    const c = (await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Trips/c.mp4")}`)).data as Opened & { stamp: number };
    expect(b.near[1].v).toBe(c.stamp);
    const a = (await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Trips/a.jpg")}`)).data as Opened;
    expect(a.thumb).toBe(false);
    expect(a.near.map((n) => n.key)).toEqual(["Trips/b.jpg"]);
  });
});
