import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { getBucket } from "@/lib/buckets";
import type { ObjectRow } from "@/lib/indexer";
import { makeThumb, metaOnly, pendingMeta } from "@/lib/thumbs";
import { imageMeta } from "@/lib/media";
import { parseIso6709, readExif, readPhotoTags } from "@/lib/exif";
import { BLURRY_BELOW, analysePending, aroundKept, groupByHash, hammingDistance, isScreenshot, laplacianVariance, photoTraits } from "@/lib/photo-traits";
import { STRIP_BATCH, withoutLocation } from "@/lib/photo-location";
import { confirmPhrase, deleteBatches, needsTypedConfirm, normalisePhrase } from "@/components/cleanup/delete-plan";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
afterEach(() => {
  delete process.env.DREY_THUMBNAILS;
});

const DAY = 86400_000;
const KOLKATA = { lat: 22.5726, lon: 88.3639 };

function dms(v: number) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const s = Math.round(((a - d) * 60 - m) * 60 * 1000);
  return `${d}/1 ${m}/1 ${s}/1000`;
}

function scene(seed: number, w = 640, h = 480) {
  const shapes = Array.from({ length: 24 }, (_, i) => {
    const n = (i + 1) * (seed + 3);
    return `<rect x="${(n * 97) % w}" y="${(n * 61) % h}" width="${40 + ((n * 13) % 120)}" height="${30 + ((n * 7) % 90)}" fill="#${((n * 2654435761) % 0xffffff).toString(16).padStart(6, "0")}"/>`;
  }).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#c9b8a3"/>${shapes}</svg>`);
}

async function jpeg(seed: number, opts: { blur?: number; quality?: number; gps?: { lat: number; lon: number }; taken?: string } = {}) {
  let img = sharp(scene(seed));
  if (opts.blur) img = img.blur(opts.blur);
  const exif: Record<string, Record<string, string>> = { IFD0: { Make: "Apple", Model: "iPhone 15" }, IFD2: { DateTimeOriginal: opts.taken ?? "2024:03:02 10:15:00", FNumber: "18/10" } };
  if (opts.gps) {
    exif.IFD3 = {
      GPSLatitudeRef: opts.gps.lat >= 0 ? "N" : "S",
      GPSLatitude: dms(opts.gps.lat),
      GPSLongitudeRef: opts.gps.lon >= 0 ? "E" : "W",
      GPSLongitude: dms(opts.gps.lon),
    };
  }
  return img.withExif(exif).jpeg({ quality: opts.quality ?? 90 }).toBuffer();
}

const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#eeeeee" } }).png().toBuffer();

const rows = (where = "1") => getDb().prepare(`select * from objects where ${where} order by key`).all() as ObjectRow[];

async function readPhotos(bucketId: number) {
  for (const o of rows("kind = 'image'")) await makeThumb(getBucket(bucketId), o);
  await analysePending(getBucket, { max: 100, maxMs: 60_000 });
}

async function guestOn(owner: Client, bucketId: number, target: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: "ananya@example.com", role: "editor", endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return guest;
}

describe("clean up deletions past the protection limit", () => {
  it("plans batches that each carry their own typed phrase", () => {
    const files = Array.from({ length: 1204 }, (_, i) => ({ bucketId: i % 2 ? 2 : 1, key: `p/${i}.jpg`, size: 10 }));
    const plain = deleteBatches(files, { confirmed: false });
    expect(plain.map((b) => b.keys.length)).toEqual([500, 102, 500, 102]);
    expect(plain.every((b) => b.confirm === undefined)).toBe(true);
    const typed = deleteBatches([...files, files[0]], { confirmed: true });
    expect(typed.map((b) => b.confirm)).toEqual(["delete 500", "delete 102", "delete 500", "delete 102"]);
    expect(confirmPhrase(1204)).toBe("delete 1204");
    expect(normalisePhrase("  Delete   1,204 ")).toBe("delete 1204");
    expect(needsTypedConfirm(files, { limitFiles: 2000, limitGb: 10 })).toBe(false);
    expect(needsTypedConfirm(files, { limitFiles: 1000, limitGb: 10 })).toBe(true);
    expect(needsTypedConfirm([{ bucketId: 1, key: "a", size: 2 * 1024 ** 3 }], { limitFiles: 1000, limitGb: 1 })).toBe(true);
  });

  it("deletes a batch over the limit once the phrase is sent", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Shots/${i}.jpg`, `photo ${i}`);
    await scan(owner, bucketId);
    expect((await owner.patch("/protection", { deleteFiles: 10 })).status).toBe(200);
    const files = rows("parent = 'Shots/'").map((o) => ({ bucketId, key: o.key, size: o.size }));
    const [blocked] = deleteBatches(files, { confirmed: false });
    const refused = await owner.post("/files/delete", blocked);
    expect(refused.status).toBe(409);
    expect(refused.data.error).toMatchObject({ code: "confirm_mass_delete", phrase: "delete 12" });
    const [batch] = deleteBatches(files, { confirmed: true });
    const ok = await owner.post("/files/delete", batch);
    expect(ok.status).toBe(200);
    expect(ok.data.deleted).toBe(12);
  });
});

describe("photo fingerprints", () => {
  it("gives near-identical photos close hashes and different photos distant ones", async () => {
    const a = await photoTraits(await jpeg(1, { quality: 92 }));
    const again = await photoTraits(await jpeg(1, { quality: 55 }));
    const other = await photoTraits(await jpeg(7));
    expect(a.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hammingDistance(a.hash, again.hash)).toBeLessThanOrEqual(3);
    expect(hammingDistance(a.hash, other.hash)).toBeGreaterThan(10);
  });

  it("groups every pair within the distance, the same as comparing all pairs", () => {
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const base = Array.from({ length: 40 }, () => Array.from({ length: 16 }, () => Math.floor(rand() * 16).toString(16)).join(""));
    const flip = (h: string, bits: number) => {
      let v = BigInt("0x" + h);
      const used = new Set<number>();
      while (used.size < bits) used.add(Math.floor(rand() * 64));
      for (const b of used) v ^= 1n << BigInt(b);
      return v.toString(16).padStart(16, "0");
    };
    const hashes = [...base, ...base.slice(0, 20).map((h, i) => flip(h, i % 8))];
    const parent = hashes.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < hashes.length; i++) for (let j = i + 1; j < hashes.length; j++) if (hammingDistance(hashes[i], hashes[j]) <= 5) parent[find(j)] = find(i);
    const brute = new Map<number, number[]>();
    hashes.forEach((_, i) => brute.set(find(i), [...(brute.get(find(i)) ?? []), i]));
    const expected = [...brute.values()].filter((g) => g.length > 1).map((g) => g.join(",")).sort();
    expect(groupByHash(hashes).map((g) => [...g].sort((x, y) => x - y).join(",")).sort()).toEqual(expected);
    expect(expected.length).toBeGreaterThan(5);
    expect(groupByHash(["0000000000000000", "000000000000001f", "ffffffffffffffff"])).toEqual([[0, 1]]);
    expect(groupByHash(["0000000000000000", "000000000000003f"])).toEqual([]);
  });

  it("keeps every photo in a group close to the one that is kept, not just to a neighbour", () => {
    const kept = { hash: "0000000000000000" };
    const near = { hash: "0000000000000007" };
    const chained = { hash: "000000000000003f" };
    const closeToChained = { hash: "00000000000000ff" };
    expect(groupByHash([kept, near, chained].map((h) => h.hash))).toEqual([[0, 1, 2]]);
    expect(aroundKept([kept, near, chained, closeToChained])).toEqual([
      [kept, near],
      [chained, closeToChained],
    ]);
    expect(aroundKept([kept, chained])).toEqual([]);
  });

  it("measures sharpness with a Laplacian and flags blurred photos", async () => {
    const crisp = await photoTraits(await jpeg(3));
    const soft = await photoTraits(await jpeg(3, { blur: 8 }));
    expect(crisp.sharpness).toBeGreaterThan(BLURRY_BELOW);
    expect(soft.sharpness).toBeLessThan(BLURRY_BELOW);
    expect(laplacianVariance(new Uint8Array(25).fill(9), 5, 5)).toBe(0);
    expect(laplacianVariance(new Uint8Array(4), 2, 2)).toBe(0);
  });

  it("spots screenshots by name, folder and screen size", () => {
    const at = (name: string, parent = "", width: number | null = null, height: number | null = null) => isScreenshot({ name, parent, width, height });
    expect(at("Screenshot_20240302-101500.png")).toBe(true);
    expect(at("Screen Shot 2020-01-01 at 10.00.00.png")).toBe(true);
    expect(at("Bildschirmfoto 2024-03-02.png")).toBe(true);
    expect(at("IMG_0001.PNG", "Phone/", 1170, 2532)).toBe(true);
    expect(at("IMG_0002.PNG", "Phone/", 2532, 1170)).toBe(true);
    expect(at("IMG_0003.jpg", "Phone/", 1170, 2532)).toBe(false);
    expect(at("logo.png", "Design/", 512, 512)).toBe(false);
    expect(at("a.jpg", "Pictures/Screenshots/")).toBe(true);
  });
});

describe("clean up photo views", () => {
  async function library() {
    const env = await setupOwner(fake);
    fake.put("family-drive", "Wedding/haldi-01.jpg", await jpeg(1, { quality: 92 }));
    fake.put("family-drive", "Wedding/haldi-01 copy.jpg", await jpeg(1, { quality: 60 }));
    fake.put("family-drive", "Wedding/haldi-blurred.jpg", await jpeg(1, { blur: 1.2 }));
    fake.put("family-drive", "Wedding/pheras.jpg", await jpeg(9));
    fake.put("family-drive", "Wedding/pheras-again.jpg", await jpeg(9));
    fake.put("family-drive", "Wedding/shaky.jpg", await jpeg(5, { blur: 10 }));
    fake.put("family-drive", "Phone/IMG_0001.PNG", await png(1170, 2532));
    fake.put("family-drive", "Phone/Screenshot_2024-03-02.png", await png(300, 200));
    fake.put("family-drive", "Phone/icon.png", await png(64, 64));
    await scan(env.owner, env.bucketId);
    await readPhotos(env.bucketId);
    return env;
  }

  it("groups look-alikes, keeps the sharpest and leaves exact copies to their own view", async () => {
    const { owner } = await library();
    const r = await owner.get("/cleanup/look-alikes");
    expect(r.status).toBe(200);
    expect(r.data.unread).toBe(0);
    const keys = r.data.groups.map((g: { files: { key: string }[] }) => g.files.map((f) => f.key).sort());
    expect(keys).toContainEqual(["Wedding/haldi-01 copy.jpg", "Wedding/haldi-01.jpg", "Wedding/haldi-blurred.jpg"]);
    expect(keys.flat()).not.toContain("Wedding/pheras.jpg");
    const haldi = r.data.groups.find((g: { files: { key: string }[] }) => g.files.some((f) => f.key === "Wedding/haldi-01.jpg"));
    expect(haldi.count).toBe(3);
    expect(haldi.files[0].sharpness).toBeGreaterThanOrEqual(haldi.files[1].sharpness);
    expect(haldi.files.at(-1).key).toBe("Wedding/haldi-blurred.jpg");
    expect(haldi.bytes).toBe(haldi.files.slice(1).reduce((s: number, f: { size: number }) => s + f.size, 0));
    expect(r.data.totalGroups).toBe(r.data.groups.length);
    expect(r.data.recoverable).toMatchObject({ [haldi.files[0].bucketId]: true });
  });

  it("lists blurry photos and screenshots", async () => {
    const { owner } = await library();
    const blurry = await owner.get("/cleanup/blurry");
    expect(blurry.status).toBe(200);
    const blurryKeys = blurry.data.files.map((f: { key: string }) => f.key);
    expect(blurryKeys).toContain("Wedding/shaky.jpg");
    expect(blurryKeys).not.toContain("Wedding/pheras.jpg");
    expect(blurry.data.total).toBe(blurryKeys.length);
    const shots = await owner.get("/cleanup/screenshots");
    expect(shots.data.files.map((f: { key: string }) => f.key)).toEqual(["Phone/IMG_0001.PNG", "Phone/Screenshot_2024-03-02.png"]);
    expect(shots.data.total).toBe(2);
    expect(shots.data.bytes).toBeGreaterThan(0);
    expect((await owner.get("/cleanup/screenshots?bucket=nope")).status).toBe(400);
  });

  it("reanalyses a photo after it changes and keeps the views owner-only", async () => {
    const { owner, bucketId } = await library();
    fake.put("family-drive", "Wedding/shaky.jpg", await jpeg(5));
    await scan(owner, bucketId);
    expect((await owner.get("/cleanup/blurry")).data.unread).toBe(1);
    await readPhotos(bucketId);
    expect((await owner.get("/cleanup/blurry")).data.files.map((f: { key: string }) => f.key)).not.toContain("Wedding/shaky.jpg");
    const guest = await guestOn(owner, bucketId, "Wedding/");
    for (const p of ["/cleanup/look-alikes", "/cleanup/blurry", "/cleanup/screenshots"]) expect((await guest.get(p)).status).toBe(403);
    expect((await new Client().get("/cleanup/blurry")).status).toBe(401);
  });

  it("reads only the start of each photo when thumbnails are off", async () => {
    process.env.DREY_THUMBNAILS = "off";
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.jpg", await jpeg(2, { gps: KOLKATA }));
    await scan(owner, bucketId);
    expect(pendingMeta(10).map((o) => o.key)).toEqual(["a.jpg"]);
    await metaOnly(getBucket(bucketId), rows()[0]);
    expect(rows()[0]).toMatchObject({ lat: expect.closeTo(KOLKATA.lat, 3), camera: "Apple iPhone 15 · f/1.8" });
    expect(await analysePending(getBucket)).toBe(0);
    expect(getDb().prepare("select count(*) as n from photo_traits").get()).toEqual({ n: 0 });
    const blurry = (await owner.get("/cleanup/blurry")).data;
    expect(blurry).toMatchObject({ unread: 0, readingOff: true });
  });
});

describe("one place for photo locations", () => {
  it("reads location, date and camera in one pass", async () => {
    const bytes = await jpeg(4, { gps: KOLKATA, taken: "2023:12:25 18:00:00" });
    const tags = await readPhotoTags(bytes);
    expect(tags).toMatchObject({ make: "Apple", model: "iPhone 15", fNumber: 1.8, takenAt: Date.UTC(2023, 11, 25, 18) });
    expect(tags.lat).toBeCloseTo(KOLKATA.lat, 3);
    const meta = await imageMeta(bytes);
    expect(meta).toMatchObject({ width: 640, height: 480, camera: "Apple iPhone 15 · f/1.8", takenAt: tags.takenAt });
    expect(meta.lon).toBeCloseTo(KOLKATA.lon, 3);
    expect(await readExif(bytes)).toEqual({ takenAt: tags.takenAt, make: "Apple", model: "iPhone 15", lat: tags.lat, lon: tags.lon });
  });

  it("reads video locations written as ISO 6709", () => {
    expect(parseIso6709("+22.5726+088.3639+010.000/")).toEqual({ lat: 22.5726, lon: 88.3639 });
    expect(parseIso6709("-33.8688-151.2093/")).toEqual({ lat: -33.8688, lon: -151.2093 });
    expect(parseIso6709("+00.0000+000.0000/")).toBeNull();
    expect(parseIso6709("nowhere")).toBeNull();
    expect(parseIso6709(undefined)).toBeNull();
  });

  it("writes a copy without GPS that keeps the date and camera", async () => {
    const out = await withoutLocation(await jpeg(4, { gps: KOLKATA }), "jpg");
    const after = await readPhotoTags(out);
    expect(after).toMatchObject({ lat: null, lon: null, make: "Apple", model: "iPhone 15", fNumber: 1.8, takenAt: Date.UTC(2024, 2, 2, 10, 15) });
    const pngOut = await withoutLocation(await sharp(await jpeg(4, { gps: KOLKATA })).keepExif().png().toBuffer(), "png");
    expect((await readExif(pngOut)).lat).toBeNull();
  });
});

describe("places", () => {
  async function trip(versioning = true) {
    const env = await setupOwner(fake, { versioning });
    fake.put("family-drive", "Trips/Kolkata/a.jpg", await jpeg(1, { gps: KOLKATA }));
    fake.put("family-drive", "Trips/Kolkata/b.jpg", await jpeg(2, { gps: { lat: KOLKATA.lat + 0.002, lon: KOLKATA.lon } }));
    fake.put("family-drive", "Trips/Kolkata/c.heic", Buffer.from("heic"));
    await scan(env.owner, env.bucketId);
    for (const o of rows("kind = 'image'")) await metaOnly(getBucket(env.bucketId), o);
    getDb().prepare("update objects set lat = ?, lon = ? where key = 'Trips/Kolkata/c.heic'").run(KOLKATA.lat, KOLKATA.lon);
    const [place] = (await env.owner.get("/places")).data.places;
    expect(place).toMatchObject({ name: "Kolkata, India", count: 3 });
    return { ...env, place };
  }

  it("removes the location from photos as a new version", async () => {
    const { owner, place } = await trip();
    const r = await owner.post(`/places/${place.id}/remove-location`);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ changed: 2, remaining: 0, skipped: { format: 1, failed: 0 }, needsVersions: [] });
    const versions = fake.buckets.get("family-drive")!.keys.get("Trips/Kolkata/a.jpg")!;
    expect(versions).toHaveLength(2);
    expect((await readExif(versions[0].body)).lat).not.toBeNull();
    const now = await readExif(versions[1].body);
    expect(now).toMatchObject({ lat: null, make: "Apple" });
    expect(rows("key = 'Trips/Kolkata/a.jpg'")[0]).toMatchObject({ lat: null, place_id: null, uploaded_by: "Ritika Sen" });
    expect((await owner.get("/places")).data.places[0]).toMatchObject({ id: place.id, count: 1 });
    const act = await owner.get("/activity");
    expect(act.data.items.find((i: { action: string }) => i.action === "place.remove-location")).toMatchObject({ detail: JSON.stringify({ place: "Kolkata, India", count: 2 }) });
    for (const o of rows("key like '%.jpg'")) await metaOnly(getBucket(o.bucket_id), o);
    expect(rows("key like '%.jpg' and lat is not null")).toHaveLength(0);
  });

  it("carries on past photos that fail instead of trying them again", async () => {
    const { owner, place, bucketId } = await trip();
    fake.put("family-drive", "Trips/Kolkata/a.jpg", Buffer.from("not a photo any more"));
    const first = await owner.post(`/places/${place.id}/remove-location`, { after: null });
    expect(first.status).toBe(200);
    expect(first.data).toMatchObject({ changed: 1, remaining: 0, next: null, skipped: { failed: 1, format: 1 } });
    expect(rows(`key = 'Trips/Kolkata/a.jpg' and place_id = ${place.id}`)).toHaveLength(1);
    expect(rows("key = 'Trips/Kolkata/b.jpg' and place_id is null")).toHaveLength(1);
    const later = await owner.post(`/places/${place.id}/remove-location`, { after: { bucket: bucketId, key: "Trips/Kolkata/a.jpg" } });
    expect(later.data).toMatchObject({ changed: 0, skipped: { failed: 0 }, next: null });
    expect((await owner.post(`/places/${place.id}/remove-location`, { after: { bucket: "x", key: 4 } })).status).toBe(400);
  });

  it("reaches photos after a whole batch that fails", async () => {
    const { owner, place, bucketId } = await trip();
    for (let i = 0; i < STRIP_BATCH; i++) fake.put("family-drive", `Trips/Kolkata/0-${String(i).padStart(2, "0")}.jpg`, Buffer.from("broken"));
    await scan(owner, bucketId);
    getDb().prepare("update objects set place_id = ?, lat = ?, lon = ? where key like 'Trips/Kolkata/0-%'").run(place.id, KOLKATA.lat, KOLKATA.lon);
    let after = null;
    let changed = 0;
    let failed = 0;
    let calls = 0;
    do {
      const r = await owner.post(`/places/${place.id}/remove-location`, { after });
      expect(r.status).toBe(200);
      changed += r.data.changed;
      failed += r.data.skipped.failed;
      after = r.data.next;
      calls++;
    } while (after && calls < 5);
    expect({ changed, failed, calls }).toEqual({ changed: 2, failed: STRIP_BATCH, calls: 2 });
    expect(rows("key in ('Trips/Kolkata/a.jpg', 'Trips/Kolkata/b.jpg') and place_id is not null")).toHaveLength(0);
  });

  it("asks for versions first when storage doesn't keep them", async () => {
    const { owner, place, bucketId } = await trip(false);
    const r = await owner.post(`/places/${place.id}/remove-location`);
    expect(r.status).toBe(409);
    expect(r.data.error).toMatchObject({ code: "versions_off", storage: [{ id: bucketId, name: "family-drive", count: 2 }] });
    expect(r.data.error.message).toMatch(/Turn on “Keep deleted files” for family-drive/);
    expect(fake.buckets.get("family-drive")!.keys.get("Trips/Kolkata/a.jpg")).toHaveLength(1);
  });

  it("keeps location removal to the owner", async () => {
    const { owner, place, bucketId } = await trip();
    const guest = await guestOn(owner, bucketId, "Trips/");
    expect((await guest.post(`/places/${place.id}/remove-location`)).status).toBe(403);
    expect((await owner.post(`/places/9999/remove-location`)).status).toBe(404);
    expect((await owner.post(`/places/x/remove-location`)).status).toBe(400);
  });

  it("logs renaming, hiding and showing a place", async () => {
    const { owner, place } = await trip();
    await owner.patch(`/places/${place.id}`, { name: "Home town" });
    await owner.patch(`/places/${place.id}`, { name: "Home town" });
    await owner.patch(`/places/${place.id}`, { hidden: true });
    await owner.patch(`/places/${place.id}`, { hidden: false });
    const items = (await owner.get("/activity")).data.items.filter((i: { action: string }) => i.action.startsWith("place."));
    expect(items.map((i: { action: string; detail: string }) => [i.action, JSON.parse(i.detail)])).toEqual([
      ["place.show", { place: "Home town" }],
      ["place.hide", { place: "Home town" }],
      ["place.rename", { place: "Kolkata, India", to: "Home town", reset: false }],
    ]);
  });
});

describe("memories", () => {
  async function years() {
    const env = await setupOwner(fake);
    for (const y of [2023, 2024, 2025]) fake.put("family-drive", `Puja/${y}.jpg`, `photo ${y}`, "STANDARD", new Date(y, 10, 21, 12));
    fake.put("family-drive", "Trips/away.jpg", "away", "STANDARD", new Date(2022, 10, 21, 12));
    await scan(env.owner, env.bucketId);
    return env;
  }
  const yearsOf = (r: { data: { groups: { year: number }[] } }) => r.data.groups.map((g) => g.year);

  it("hides one memory and brings it back", async () => {
    const { owner } = await years();
    const first = await owner.get("/memories?date=2026-11-21");
    expect(first.data).toMatchObject({ off: false, hidden: 0 });
    expect(yearsOf(first)).toEqual([2025, 2024, 2023, 2022]);
    expect((await owner.post("/memories/hide", { date: "2026-11-21", year: 2024 })).status).toBe(200);
    const after = await owner.get("/memories?date=2026-11-21");
    expect(yearsOf(after)).toEqual([2025, 2023, 2022]);
    expect(after.data).toMatchObject({ hidden: 1, hiddenYears: [2024] });
    expect(yearsOf(await owner.get("/memories?date=2027-11-21"))).toEqual([2025, 2023, 2022]);
    await owner.post("/memories/hide", { date: "2026-11-21", year: 2024, hidden: false });
    expect(yearsOf(await owner.get("/memories?date=2026-11-21"))).toEqual([2025, 2024, 2023, 2022]);
  });

  it("checks what it is asked to hide", async () => {
    const { owner } = await years();
    expect((await owner.post("/memories/hide", { date: "2026-02-30", year: 2024 })).status).toBe(400);
    expect((await owner.post("/memories/hide", { date: "21/11/2026", year: 2024 })).status).toBe(400);
    expect((await owner.post("/memories/hide", { date: "2026-11-21", year: 2026 })).status).toBe(400);
    expect((await owner.post("/memories/hide", { date: "2026-11-21", year: "2024" })).status).toBe(400);
    expect((await owner.post("/memories/hide", { date: "2026-11-21", year: 2024, hidden: "yes" })).status).toBe(400);
    expect((await owner.patch("/memories/settings", { on: "no" })).status).toBe(400);
    expect((await new Client().post("/memories/hide", { date: "2026-11-21", year: 2024 })).status).toBe(401);
  });

  it("turns memories off for one person only", async () => {
    const { owner, bucketId } = await years();
    const guest = await guestOn(owner, bucketId, "Puja/");
    expect((await owner.patch("/memories/settings", { on: false })).data).toEqual({ on: false });
    const off = await owner.get("/memories?date=2026-11-21");
    expect(off.data).toEqual({ date: "2026-11-21", groups: [], off: true, hidden: 0, hiddenYears: [] });
    expect(yearsOf(await guest.get("/memories?date=2026-11-21"))).toEqual([2025, 2024, 2023]);
    await owner.patch("/memories/settings", { on: true });
    expect(yearsOf(await owner.get("/memories?date=2026-11-21"))).toHaveLength(4);
  });

  it("leaves out photos from hidden places", async () => {
    const { owner } = await years();
    getDb().prepare("insert into places (id, lat, lon, members, hidden, created_at) values (7, 1, 1, 1, 1, ?)").run(Date.now());
    getDb().prepare("update objects set lat = 1, lon = 1, place_id = 7 where key = 'Trips/away.jpg'").run();
    expect(yearsOf(await owner.get("/memories?date=2026-11-21"))).toEqual([2025, 2024, 2023]);
  });
});
