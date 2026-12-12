import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { closeDb, getDb, MIGRATIONS } from "@/lib/db";
import { exifDate, readPhotoTags } from "@/lib/exif";
import { momentOf, shownAt, takenWall, wallClock } from "@/lib/wall-clock";
import { WALL_CLOCK, formatDateTime, monthLabel, timeLeft } from "@/client/format";

const ZONES = ["Asia/Kolkata", "America/Los_Angeles", "UTC", "Pacific/Kiritimati"];
const startZone = process.env.TZ;

afterEach(() => {
  if (startZone === undefined) delete process.env.TZ;
  else process.env.TZ = startZone;
});

function photo(exif: Record<string, string>) {
  return sharp({ create: { width: 32, height: 24, channels: 3, background: "#7a9" } })
    .withExif({ IFD2: exif })
    .jpeg()
    .toBuffer();
}

describe("the time a photo was taken", () => {
  it("keeps a camera time with no zone exactly as the camera wrote it, whatever zone the server runs in", async () => {
    const bytes = await photo({ DateTimeOriginal: "2023:12:25 18:00:00" });
    for (const zone of ZONES) {
      process.env.TZ = zone;
      const { takenAt } = await readPhotoTags(bytes);
      expect(takenAt).toBe(Date.UTC(2023, 11, 25, 18));
      expect(formatDateTime(takenAt, WALL_CLOCK)).toBe("Monday, 25 December 2023 · 6:00 PM");
    }
  });

  it("shows the camera's own clock when the photo also records its offset", async () => {
    const bytes = await photo({ DateTimeOriginal: "2024:03:02 10:15:00", OffsetTimeOriginal: "+09:00" });
    for (const zone of ZONES) {
      process.env.TZ = zone;
      const { takenAt } = await readPhotoTags(bytes);
      expect(formatDateTime(takenAt, WALL_CLOCK)).toBe("Saturday, 2 March 2024 · 10:15 AM");
    }
  });

  it("has no taken time for a picture without camera details, or with an empty one", async () => {
    const plain = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#eee" } }).png().toBuffer();
    expect((await readPhotoTags(plain)).takenAt).toBeNull();
    expect(exifDate("0000:00:00 00:00:00")).toBeNull();
    expect(exifDate("not a date")).toBeNull();
  });

  it("reads a real moment as the clock time in this Drey's time zone", () => {
    const moment = Date.UTC(2024, 1, 10, 20, 45, 30);
    expect(wallClock(moment, "Asia/Kolkata")).toBe(Date.UTC(2024, 1, 11, 2, 15, 30));
    expect(wallClock(moment, "America/Los_Angeles")).toBe(Date.UTC(2024, 1, 10, 12, 45, 30));
    expect(takenWall({ kind: "image", taken_at: moment }, "Asia/Kolkata")).toBe(moment);
    expect(takenWall({ kind: "video", taken_at: moment }, "Asia/Kolkata")).toBe(Date.UTC(2024, 1, 11, 2, 15, 30));
    expect(takenWall({ kind: "image", taken_at: null }, "Asia/Kolkata")).toBeNull();
    expect(shownAt({ kind: "image", taken_at: null, last_modified: moment }, "Asia/Kolkata")).toBe(Date.UTC(2024, 1, 11, 2, 15, 30));
    expect(monthLabel(Date.UTC(2024, 0, 31, 23, 30), WALL_CLOCK)).toBe("January 2024");
    expect(momentOf(Date.UTC(2024, 1, 11, 2, 15, 30), "Asia/Kolkata")).toBe(moment);
    expect(momentOf(Date.UTC(2024, 6, 1), "America/Los_Angeles")).toBe(Date.UTC(2024, 6, 1, 7));
  });
});

describe("photo dates across the app", () => {
  let fake: FakeS3;
  beforeEach(() => {
    ({ fake } = freshEnv());
  });

  it("sends the same clock time to the photo list, the file details and memories", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.patch("/settings", { timeZone: "Asia/Kolkata" })).status).toBe(200);
    const uploaded = new Date("2026-01-05T20:00:00Z");
    fake.put("family-drive", "Trips/goa.jpg", "a", "STANDARD", uploaded);
    fake.put("family-drive", "Trips/clip.mp4", "b", "STANDARD", uploaded);
    fake.put("family-drive", "Trips/scan.jpg", "c", "STANDARD", uploaded);
    await scan(owner, bucketId);
    const lateEvening = Date.UTC(2023, 11, 25, 23, 30);
    getDb().prepare("update objects set taken_at = ? where key = 'Trips/goa.jpg'").run(lateEvening);
    getDb().prepare("update objects set taken_at = ? where key = 'Trips/clip.mp4'").run(Date.UTC(2023, 11, 25, 20, 0));

    const list = (await owner.get("/photos")).data.items as { key: string; at: number; takenAt: number | null }[];
    const at = (key: string) => list.find((i) => i.key === key)!;
    expect(at("Trips/goa.jpg")).toMatchObject({ at: lateEvening, takenAt: lateEvening });
    expect(formatDateTime(at("Trips/clip.mp4").takenAt, WALL_CLOCK)).toBe("Tuesday, 26 December 2023 · 1:30 AM");
    expect(at("Trips/scan.jpg").takenAt).toBeNull();
    expect(formatDateTime(at("Trips/scan.jpg").at, WALL_CLOCK)).toBe("Tuesday, 6 January 2026 · 1:30 AM");

    const found = async (q: string) => ((await owner.get(`/photos/search?${q}`)).data.items as { key: string }[]).map((i) => i.key).sort();
    expect(await found("from=2023-12-25&to=2023-12-25")).toEqual(["Trips/goa.jpg"]);
    expect(await found("from=2023-12-26&to=2023-12-26")).toEqual(["Trips/clip.mp4"]);
    expect(await found("from=2026-01-06&to=2026-01-06")).toEqual(["Trips/scan.jpg"]);
    expect(await found("from=2026-01-05&to=2026-01-05")).toEqual([]);

    const split = (await owner.get("/photos?sorted=1")).data;
    expect(split.items.map((i: { key: string }) => i.key)).toEqual(["Trips/clip.mp4", "Trips/goa.jpg"]);
    expect(split.sorting.count).toBe(1);
    expect(split.sorting.items.map((i: { key: string }) => i.key)).toEqual(["Trips/scan.jpg"]);
    expect(split.years).toEqual([2023]);
    expect((await owner.get("/photos/progress")).data).toMatchObject({ sorting: 1, previews: { total: 3 } });
    getDb().prepare("update objects set meta_state = 'done' where key = 'Trips/scan.jpg'").run();
    const read = (await owner.get("/photos?sorted=1")).data;
    expect(read.sorting).toEqual({ count: 0, items: [] });
    expect(read.items.map((i: { key: string }) => i.key)).toEqual(["Trips/scan.jpg", "Trips/clip.mp4", "Trips/goa.jpg"]);
    expect(read.items.map((i: { at: number }) => formatDateTime(i.at, WALL_CLOCK))).toEqual([
      "Tuesday, 6 January 2026 · 1:30\u00a0AM",
      "Tuesday, 26 December 2023 · 1:30\u00a0AM",
      "Monday, 25 December 2023 · 11:30\u00a0PM",
    ]);
    getDb().prepare("update objects set meta_state = null, storage_class = 'DEEP_ARCHIVE' where key = 'Trips/scan.jpg'").run();
    expect((await owner.get("/photos?sorted=1")).data.sorting.count).toBe(0);
    expect((await new Client().get("/photos/progress")).status).not.toBe(200);

    const detail = (await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Trips/goa.jpg")}`)).data;
    expect(detail.media.takenAt).toBe(lateEvening);

    const christmas = (await owner.get("/memories?date=2026-12-25")).data.groups as { year: number; items: { key: string }[] }[];
    expect(christmas.map((g) => g.year)).toEqual([2023]);
    expect(christmas[0].items.map((i) => i.key)).toEqual(["Trips/goa.jpg"]);
    const boxingDay = (await owner.get("/memories?date=2026-12-26")).data.groups as { items: { key: string }[] }[];
    expect(boxingDay[0].items.map((i) => i.key)).toEqual(["Trips/clip.mp4"]);
  });
});

describe("how long sorting has left", () => {
  it("says nothing until the count has moved, then estimates from the pace so far", () => {
    const start = { n: 300, at: 0 };
    expect(timeLeft(start, { n: 300, at: 8000 })).toBeNull();
    expect(timeLeft(start, { n: 200, at: 60_000 })).toBe("About 2 minutes left");
    expect(timeLeft(start, { n: 10, at: 60_000 })).toBe("Less than a minute left");
    expect(timeLeft(start, { n: 299, at: 60_000 })).toBe("About 5 hours left");
    expect(timeLeft(start, { n: 0, at: 60_000 })).toBeNull();
  });
});

describe("upgrading photo dates saved by an older version", () => {
  it("turns dates saved on the server's clock into plain clock times, once, and leaves videos alone", () => {
    closeDb();
    process.env.TZ = "Asia/Kolkata";
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "drey-dates-")), "drey.db");
    const at = MIGRATIONS.findIndex((m) => m.includes("'localtime'"));
    expect(at).toBeGreaterThan(0);
    const old = new DatabaseSync(file);
    for (const m of MIGRATIONS.slice(0, at)) old.exec(m);
    old.exec(`create table schema_version (version integer not null); insert into schema_version values (${at});`);
    old.exec("insert into buckets (id, name, region, auth, created_at) values (1, 'family-drive', 'ap-south-1', 'key', 1)");
    const add = old.prepare("insert into objects (bucket_id, key, parent, name, kind, size, last_modified, taken_at) values (1, ?, '', ?, ?, 1, 1, ?)");
    const savedOnServerClock = new Date(2023, 11, 25, 18, 0, 0).getTime();
    const filmed = Date.UTC(2023, 11, 25, 12, 30);
    add.run("a.jpg", "a.jpg", "image", savedOnServerClock);
    add.run("b.mp4", "b.mp4", "video", filmed);
    add.run("c.jpg", "c.jpg", "image", null);
    old.close();

    process.env.DREY_DB_FILE = file;
    try {
      const read = () => getDb().prepare("select key, taken_at from objects order by key").all();
      const want = [
        { key: "a.jpg", taken_at: Date.UTC(2023, 11, 25, 18) },
        { key: "b.mp4", taken_at: filmed },
        { key: "c.jpg", taken_at: null },
      ];
      expect(read()).toEqual(want);
      closeDb();
      expect(read()).toEqual(want);
    } finally {
      closeDb();
      delete process.env.DREY_DB_FILE;
    }
  });
});
