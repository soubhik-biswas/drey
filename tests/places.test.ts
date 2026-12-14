import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { getBucket } from "@/lib/buckets";
import { metaOnly } from "@/lib/thumbs";
import { readExif } from "@/lib/exif";
import { distanceKm } from "@/lib/distance";
import { assignPlaces, folderLabel, nameFromFolders } from "@/lib/places";
import type { ObjectRow } from "@/lib/indexer";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

type Tag = { tag: number; type: 1 | 2 | 4 | 5; value: string | number[] };

function entryBytes(t: Tag): Buffer {
  if (t.type === 2) return Buffer.from(String(t.value) + "\0", "latin1");
  const v = t.value as number[];
  if (t.type === 1) return Buffer.from(v);
  const b = Buffer.alloc(4 * v.length);
  v.forEach((x, i) => b.writeUInt32LE(x, i * 4));
  return b;
}

function ifdSize(tags: Tag[]) {
  const data = tags.reduce((n, t) => {
    const len = entryBytes(t).length;
    return n + (len > 4 ? len + (len % 2) : 0);
  }, 0);
  return 2 + 12 * tags.length + 4 + data;
}

function writeIfd(out: Buffer, at: number, tags: Tag[]) {
  out.writeUInt16LE(tags.length, at);
  let data = at + 2 + 12 * tags.length + 4;
  tags.forEach((t, i) => {
    const e = at + 2 + i * 12;
    const bytes = entryBytes(t);
    const count = t.type === 2 ? bytes.length : t.type === 5 ? bytes.length / 8 : t.type === 4 ? bytes.length / 4 : bytes.length;
    out.writeUInt16LE(t.tag, e);
    out.writeUInt16LE(t.type, e + 2);
    out.writeUInt32LE(count, e + 4);
    if (bytes.length <= 4) bytes.copy(out, e + 8);
    else {
      out.writeUInt32LE(data, e + 8);
      bytes.copy(out, data);
      data += bytes.length + (bytes.length % 2);
    }
  });
  out.writeUInt32LE(0, at + 2 + 12 * tags.length);
}

function dms(v: number): number[] {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const s = Math.round(((a - d) * 60 - m) * 60 * 10000);
  return [d, 1, m, 1, s, 10000];
}

function photo(lat: number, lon: number, taken = "2024:03:02 10:15:00") {
  const gps: Tag[] = [
    { tag: 0x0000, type: 1, value: [2, 3, 0, 0] },
    { tag: 0x0001, type: 2, value: lat >= 0 ? "N" : "S" },
    { tag: 0x0002, type: 5, value: dms(lat) },
    { tag: 0x0003, type: 2, value: lon >= 0 ? "E" : "W" },
    { tag: 0x0004, type: 5, value: dms(lon) },
  ];
  const exif: Tag[] = [{ tag: 0x9003, type: 2, value: taken }];
  const ifd0 = (exifAt: number, gpsAt: number): Tag[] => [
    { tag: 0x010f, type: 2, value: "Apple" },
    { tag: 0x0110, type: 2, value: "iPhone 15" },
    { tag: 0x8769, type: 4, value: [exifAt] },
    { tag: 0x8825, type: 4, value: [gpsAt] },
  ];
  const exifAt = 8 + ifdSize(ifd0(0, 0));
  const gpsAt = exifAt + ifdSize(exif);
  const tiff = Buffer.alloc(gpsAt + ifdSize(gps));
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  writeIfd(tiff, 8, ifd0(exifAt, gpsAt));
  writeIfd(tiff, exifAt, exif);
  writeIfd(tiff, gpsAt, gps);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, payload, Buffer.from([0xff, 0xd9])]);
}

const KOLKATA = { lat: 22.5726, lon: 88.3639 };
const GOA = { lat: 15.4909, lon: 73.8278 };

async function readAll(bucketId: number) {
  const rows = getDb().prepare("select * from objects where kind = 'image'").all() as ObjectRow[];
  for (const r of rows) await metaOnly(getBucket(bucketId), r);
}

async function withTrips() {
  const env = await setupOwner(fake);
  fake.put("family-drive", "Trips/Kolkata/a.jpg", photo(KOLKATA.lat, KOLKATA.lon, "2023:12:25 18:00:00"));
  fake.put("family-drive", "Trips/Kolkata/DCIM/b.jpg", photo(KOLKATA.lat + 0.004, KOLKATA.lon, "2024:01:01 09:00:00"));
  fake.put("family-drive", "Phone backup/2024/03/c.jpg", photo(KOLKATA.lat, KOLKATA.lon + 0.003, "2024:03:02 10:15:00"));
  fake.put("family-drive", "Trips/Goa/d.jpg", photo(GOA.lat, GOA.lon, "2022:11:10 12:00:00"));
  fake.put("family-drive", "Trips/Goa/no-gps.jpg", "not really a photo");
  fake.put("family-drive", "Trips/Goa/notes.txt", "sun");
  await scan(env.owner, env.bucketId);
  await readAll(env.bucketId);
  return env;
}

describe("exif", () => {
  it("reads location, camera and date from a photo", async () => {
    const e = await readExif(photo(KOLKATA.lat, KOLKATA.lon));
    expect(e.make).toBe("Apple");
    expect(e.model).toBe("iPhone 15");
    expect(e.lat).toBeCloseTo(KOLKATA.lat, 4);
    expect(e.lon).toBeCloseTo(KOLKATA.lon, 4);
    expect(e.takenAt).toBe(Date.UTC(2024, 2, 2, 10, 15, 0));
    const south = await readExif(photo(-33.8688, -151.2093));
    expect(south.lat).toBeCloseTo(-33.8688, 4);
    expect(south.lon).toBeCloseTo(-151.2093, 4);
  });

  it("returns nothing for files without a location", async () => {
    expect(await readExif(Buffer.from("plain text"))).toEqual({ takenAt: null, make: null, model: null, lat: null, lon: null });
    expect((await readExif(photo(0, 0))).lat).toBeNull();
  });
});

describe("place helpers", () => {
  it("measures distance and picks folder names", () => {
    expect(distanceKm(KOLKATA, GOA)).toBeGreaterThan(1500);
    expect(distanceKm(KOLKATA, { lat: KOLKATA.lat + 0.009, lon: KOLKATA.lon })).toBeLessThan(1.01);
    expect(folderLabel("Trips/Goa 2024/DCIM/100APPLE/")).toBe("Goa 2024");
    expect(folderLabel("Phone backup/2024/03/")).toBeNull();
    expect(folderLabel("")).toBeNull();
    expect(nameFromFolders([{ parent: "A/Goa/", n: 2 }, { parent: "Beach/", n: 3 }, { parent: "B/Goa/DCIM/", n: 2 }])).toBe("Goa");
  });
});

describe("places", () => {
  it("groups nearby photos into one place named after the nearest town", async () => {
    const { owner } = await withTrips();
    const r = await owner.get("/places");
    expect(r.status).toBe(200);
    expect(r.data.places).toHaveLength(2);
    const [kolkata, goa] = r.data.places;
    expect(kolkata).toMatchObject({ name: "Kolkata, India", autoFrom: "town", count: 3, renamed: false, hidden: false });
    expect(kolkata.from).toBe(Date.UTC(2023, 11, 25, 18));
    expect(kolkata.to).toBe(Date.UTC(2024, 2, 2, 10, 15));
    expect(kolkata.cover).toMatchObject({ key: "Phone backup/2024/03/c.jpg" });
    expect(goa).toMatchObject({ name: "Panjim, India", autoFrom: "town", count: 1 });
    expect(r.data.located).toBe(4);
    expect(r.data.reading).toBe(0);
    const page = await owner.get(`/places/${kolkata.id}`);
    expect(page.data.items.map((i: { key: string }) => i.key)).toEqual(["Phone backup/2024/03/c.jpg", "Trips/Kolkata/DCIM/b.jpg", "Trips/Kolkata/a.jpg"]);
    expect((await owner.get(`/places/999`)).status).toBe(404);
    expect((await owner.get(`/places/nope`)).status).toBe(400);
  });

  it("starts a new place past about a kilometre and keeps places stable", async () => {
    const { owner, bucketId } = await withTrips();
    const first = (await owner.get("/places")).data.places;
    fake.put("family-drive", "Trips/Kolkata/near.jpg", photo(KOLKATA.lat - 0.005, KOLKATA.lon));
    fake.put("family-drive", "Trips/Howrah/far.jpg", photo(KOLKATA.lat - 0.02, KOLKATA.lon - 0.02));
    await scan(owner, bucketId);
    for (const key of ["Trips/Kolkata/near.jpg", "Trips/Howrah/far.jpg"]) {
      await metaOnly(getBucket(bucketId), getDb().prepare("select * from objects where key = ?").get(key) as ObjectRow);
    }
    const after = (await owner.get("/places")).data.places;
    expect(after).toHaveLength(3);
    expect(after[0]).toMatchObject({ id: first[0].id, name: "Kolkata, India", count: 4 });
    expect(after.find((p: { name: string }) => p.name === "Kolkata, India · Howrah").count).toBe(1);
    expect(assignPlaces()).toBe(0);
  });

  it("lets the owner rename and hide a place", async () => {
    const { owner } = await withTrips();
    const [kolkata, goa] = (await owner.get("/places")).data.places;
    const renamed = await owner.patch(`/places/${kolkata.id}`, { name: "  Home   town " });
    expect(renamed.status).toBe(200);
    expect(renamed.data.place).toMatchObject({ name: "Home town", autoName: "Kolkata, India", renamed: true });
    expect((await owner.patch(`/places/${kolkata.id}`, { name: "x".repeat(81) })).status).toBe(400);
    expect((await owner.patch(`/places/${kolkata.id}`, { name: 42 })).status).toBe(400);
    expect((await owner.patch(`/places/${kolkata.id}`, {})).status).toBe(400);
    expect((await owner.patch(`/places/${kolkata.id}`, { hidden: "yes" })).status).toBe(400);
    expect((await owner.patch(`/places/999`, { name: "Nowhere" })).status).toBe(404);
    expect((await owner.get(`/places/${kolkata.id}`)).data.place.name).toBe("Home town");
    const reset = await owner.patch(`/places/${kolkata.id}`, { name: "" });
    expect(reset.data.place).toMatchObject({ name: "Kolkata, India", autoFrom: "town", renamed: false });

    await owner.patch(`/places/${goa.id}`, { hidden: true });
    const list = (await owner.get("/places")).data;
    expect(list.places.map((p: { id: number }) => p.id)).toEqual([kolkata.id]);
    expect(list.hidden).toBe(1);
    const all = (await owner.get("/places?hidden=1")).data;
    expect(all.places.find((p: { id: number }) => p.id === goa.id).hidden).toBe(true);
    expect((await owner.get(`/places/${goa.id}`)).status).toBe(200);
    await owner.patch(`/places/${goa.id}`, { hidden: false });
    expect((await owner.get("/places")).data.places).toHaveLength(2);
  });

  it("shows guests only places and photos they can open", async () => {
    const { owner, bucketId } = await withTrips();
    const [kolkata, goa] = (await owner.get("/places")).data.places;
    await owner.patch(`/places/${kolkata.id}`, { name: "Owner's private name" });
    const s = await owner.post("/shares", { bucket: bucketId, target: "Trips/Kolkata/DCIM/", kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + DAY });
    const guest = new Client();
    await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });

    const r = await guest.get("/places");
    expect(r.status).toBe(200);
    expect(r.data.places).toHaveLength(1);
    expect(r.data.places[0]).toMatchObject({ id: kolkata.id, name: "Kolkata, India", count: 1, renamed: false, cover: { key: "Trips/Kolkata/DCIM/b.jpg" } });
    expect(r.data.hidden).toBe(0);
    const page = await guest.get(`/places/${kolkata.id}`);
    expect(page.data.items.map((i: { key: string }) => i.key)).toEqual(["Trips/Kolkata/DCIM/b.jpg"]);
    expect((await guest.get(`/places/${goa.id}`)).status).toBe(404);
    expect((await guest.patch(`/places/${kolkata.id}`, { name: "Mine" })).status).toBe(403);
    expect((await guest.patch(`/places/${kolkata.id}`, { hidden: true })).status).toBe(403);

    await owner.patch(`/places/${kolkata.id}`, { hidden: true });
    expect((await guest.get("/places?hidden=1")).data.places).toEqual([]);
    expect((await guest.get(`/places/${kolkata.id}`)).status).toBe(404);

    const anon = new Client();
    expect((await anon.get("/places")).status).toBe(401);
    expect((await anon.get(`/places/${kolkata.id}`)).status).toBe(401);
  });

  it("forgets the place when a photo's location changes", async () => {
    const { owner, bucketId } = await withTrips();
    const before = (await owner.get("/places")).data.places;
    fake.put("family-drive", "Trips/Goa/d.jpg", photo(KOLKATA.lat, KOLKATA.lon, "2022:11:10 12:00:00"));
    await scan(owner, bucketId);
    getDb().prepare("update objects set meta_state = null where key = 'Trips/Goa/d.jpg'").run();
    await metaOnly(getBucket(bucketId), getDb().prepare("select * from objects where key = 'Trips/Goa/d.jpg'").get() as ObjectRow);
    const after = (await owner.get("/places")).data.places;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: before[0].id, count: 4 });
  });

  it("drops the old location when a photo is replaced by one without it", async () => {
    const { owner, bucketId } = await withTrips();
    fake.put("family-drive", "Trips/Goa/d.jpg", "edited, location stripped");
    await scan(owner, bucketId);
    const row = getDb().prepare("select * from objects where key = 'Trips/Goa/d.jpg'").get() as ObjectRow & { lat: number | null; place_id: number | null };
    expect(row.lat).toBeNull();
    expect(row.place_id).toBeNull();
    expect(row.meta_state).toBeNull();
    await metaOnly(getBucket(bucketId), row);
    const after = (await owner.get("/places")).data.places;
    expect(after.map((p: { name: string }) => p.name)).toEqual(["Kolkata, India"]);
  });

  it("doesn't count archived photos as still being read", async () => {
    const { owner } = await withTrips();
    getDb().prepare("update objects set meta_state = null, storage_class = 'DEEP_ARCHIVE' where key = 'Trips/Goa/no-gps.jpg'").run();
    expect((await owner.get("/places")).data.reading).toBe(0);
    getDb().prepare("update objects set storage_class = 'STANDARD' where key = 'Trips/Goa/no-gps.jpg'").run();
    expect((await owner.get("/places")).data.reading).toBe(1);
  });

  it("pages through photos that share the same time without skipping any", async () => {
    const env = await setupOwner(fake);
    for (let n = 0; n < 305; n++) fake.put("family-drive", `Trips/Burst/${String(n).padStart(3, "0")}.jpg`, "x");
    await scan(env.owner, env.bucketId);
    getDb().prepare("update objects set lat = ?, lon = ?, taken_at = ?, meta_state = 'ok' where kind = 'image'").run(KOLKATA.lat, KOLKATA.lon, Date.UTC(2024, 0, 1));
    const [place] = (await env.owner.get("/places")).data.places;
    expect(place.count).toBe(305);
    const first = (await env.owner.get(`/places/${place.id}`)).data;
    expect(first.items).toHaveLength(300);
    const q = new URLSearchParams({ before: String(first.next.before), bucket: String(first.next.bucket), after: first.next.key });
    const second = (await env.owner.get(`/places/${place.id}?${q}`)).data;
    expect(second.items).toHaveLength(5);
    expect(second.next).toBeNull();
    const keys = new Set([...first.items, ...second.items].map((i: { key: string }) => i.key));
    expect(keys.size).toBe(305);
  });
});
