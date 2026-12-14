import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { WALL_CLOCK, formatDateTime } from "@/client/format";
import { getDb } from "@/lib/db";
import { fileDate } from "@/components/library/util";
import { sortFiles, withSort } from "@/components/library/sorting";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const taken = Date.UTC(2026, 9, 2, 17, 30);

describe("dates on photo and video cards", () => {
  it("sends the date a photo was taken with the folder listing", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/beach.jpg", "x");
    fake.put("family-drive", "Trip/notes.txt", "x");
    await scan(owner, bucketId);
    getDb().prepare("update objects set taken_at = ? where key = ?").run(taken, "Trip/beach.jpg");
    const files = ((await owner.get(`/list?bucket=${bucketId}&prefix=Trip/`)).data as { files: { name: string; takenAt: number | null }[] }).files;
    expect(files.find((f) => f.name === "beach.jpg")?.takenAt).toBe(taken);
    expect(files.find((f) => f.name === "notes.txt")?.takenAt).toBeNull();
  });

  it("shows the date taken for photos and the last change for everything else", () => {
    expect(fileDate({ kind: "image", takenAt: taken, lastModified: Date.now() })).toEqual({ label: "2 Oct 2026", title: `Taken ${formatDateTime(taken, WALL_CLOCK)}` });
    expect(fileDate({ kind: "video", takenAt: taken, lastModified: Date.now() }).title).toBe(`Recorded ${formatDateTime(taken, WALL_CLOCK)}`);
    expect(fileDate({ kind: "doc", takenAt: taken, lastModified: Date.UTC(2020, 0, 5) }).label).toBe("5 Jan 2020");
    expect(fileDate({ kind: "image", takenAt: null, lastModified: Date.UTC(2020, 0, 5) }).label).toBe("5 Jan 2020");
  });

  it("can sort by the date taken, newest first", () => {
    const list = [
      { key: "a", name: "a", kind: "image", size: 1, takenAt: Date.UTC(2024, 0, 1), lastModified: Date.UTC(2026, 5, 1) },
      { key: "b", name: "b", kind: "image", size: 1, takenAt: Date.UTC(2025, 0, 1), lastModified: Date.UTC(2026, 4, 1) },
      { key: "c", name: "c", kind: "doc", size: 1, takenAt: null, lastModified: Date.UTC(2024, 6, 1) },
    ];
    expect(sortFiles(list, withSort("taken")).map((f) => f.name)).toEqual(["b", "c", "a"]);
    expect(sortFiles(list, withSort("modified")).map((f) => f.name)).toEqual(["a", "b", "c"]);
    expect(sortFiles(list, withSort("name")).map((f) => f.name)).toEqual(["a", "b", "c"]);
  });
});

describe("the Library heading", () => {
  it("tells the page when there is only one storage, so it can be headed Library", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const one = (await owner.get(`/list?bucket=${bucketId}&prefix=`)).data as { bucket: { only: boolean } };
    expect(one.bucket.only).toBe(true);
    fake.addBucket("second-drive", { versioning: true });
    const added = await owner.post("/buckets", { name: "second-drive", region: "ap-south-1", auth: "key", accessKeyId: "AKIATEST", secretAccessKey: "secret" });
    expect(added.status).toBe(200);
    const two = (await owner.get(`/list?bucket=${bucketId}&prefix=`)).data as { bucket: { only: boolean } };
    expect(two.bucket.only).toBe(false);
  });
});
