import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { cameraOf } from "@/lib/photo-tools";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

function setMeta(key: string, takenAt: number | null, camera: string | null) {
  getDb().prepare("update objects set taken_at = ?, camera = ? where key = ?").run(takenAt, camera, key);
}

async function guestFor(owner: Client, bucketId: number, target: string) {
  const link = await owner.post("/shares", { bucket: bucketId, target, kind: "link", role: "viewer", endsAt: Date.now() + DAY });
  const token = link.data.url.split("/l/")[1];
  return new Client({ "x-drey-link": token });
}

describe("memories", () => {
  it("groups photos taken on this day in earlier years, preferring the EXIF date", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trips/goa.jpg", "a", "STANDARD", local(2025, 11, 21));
    fake.put("family-drive", "Trips/goa-2.jpg", "b", "STANDARD", local(2025, 11, 21));
    fake.put("family-drive", "Old/scan.jpg", "c", "STANDARD", local(2026, 1, 5));
    fake.put("family-drive", "Trips/later.jpg", "d", "STANDARD", local(2025, 11, 22));
    fake.put("family-drive", "Trips/this-year.jpg", "e", "STANDARD", local(2026, 11, 21));
    fake.put("family-drive", "Docs/notes.txt", "f", "STANDARD", local(2024, 11, 21));
    await scan(owner, bucketId);
    setMeta("Old/scan.jpg", local(2019, 11, 21, 9).getTime(), "Canon EOS 5D · 50 mm");

    const r = await owner.get("/memories?date=2026-11-21");
    expect(r.status).toBe(200);
    expect(r.data.date).toBe("2026-11-21");
    expect(r.data.groups.map((g: { year: number }) => g.year)).toEqual([2025, 2019]);
    expect(r.data.groups[0]).toMatchObject({ yearsAgo: 1, count: 2 });
    expect(r.data.groups[1].items[0]).toMatchObject({ key: "Old/scan.jpg", camera: "Canon EOS 5D", bucketName: "family-drive" });
    expect((await owner.get("/memories?date=2026-02-30")).status).toBe(400);
    expect((await owner.get("/memories?date=today")).status).toBe(400);
  });

  it("finds 1 March photos in a far-east time zone after a common year", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.patch("/settings", { timeZone: "Pacific/Kiritimati" })).status).toBe(200);
    fake.put("family-drive", "Trips/dawn.jpg", "a", "STANDARD", new Date("2025-02-28T15:00:00Z"));
    await scan(owner, bucketId);
    const r = await owner.get("/memories?date=2026-03-01");
    expect(r.data.groups.map((g: { year: number }) => g.year)).toEqual([2025]);
  });

  it("only shows a guest the photos shared with them", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Shared/a.jpg", "a", "STANDARD", local(2024, 3, 9));
    fake.put("family-drive", "Private/b.jpg", "b", "STANDARD", local(2024, 3, 9));
    await scan(owner, bucketId);
    const guest = await guestFor(owner, bucketId, "Shared/");
    const r = await guest.get("/memories?date=2026-03-09");
    expect(r.data.groups).toHaveLength(1);
    expect(r.data.groups[0].items.map((i: { key: string }) => i.key)).toEqual(["Shared/a.jpg"]);
    expect((await new Client().get("/memories")).status).not.toBe(200);
  });
});

describe("photo search", () => {
  it("filters by name, kind, folder, camera and date range", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/haldi-01.jpg", "a", "STANDARD", local(2024, 2, 10));
    fake.put("family-drive", "Wedding/haldi-02.jpg", "b", "STANDARD", local(2024, 2, 11));
    fake.put("family-drive", "Wedding/dance.mp4", "c", "STANDARD", local(2024, 2, 11));
    fake.put("family-drive", "Trips/beach.jpg", "d", "STANDARD", local(2023, 7, 1));
    fake.put("family-drive", "Docs/haldi.pdf", "e", "STANDARD", local(2024, 2, 10));
    await scan(owner, bucketId);
    setMeta("Wedding/haldi-01.jpg", local(2022, 12, 31).getTime(), "Apple iPhone 15 Pro · 26 mm · f/1.8");
    setMeta("Trips/beach.jpg", null, "FUJIFILM X100V");

    const all = await owner.get("/photos/search");
    expect(all.data.total).toBe(4);
    expect(all.data.cameras).toEqual(["Apple iPhone 15 Pro", "FUJIFILM X100V"]);

    const keys = async (q: string) => ((await owner.get(`/photos/search?${q}`)).data.items as { key: string }[]).map((i) => i.key).sort();
    expect(await keys("q=haldi")).toEqual(["Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg"]);
    expect(await keys("kind=video")).toEqual(["Wedding/dance.mp4"]);
    expect(await keys(`bucket=${bucketId}&folder=Trips`)).toEqual(["Trips/beach.jpg"]);
    expect(await keys(`camera=${encodeURIComponent("Apple iPhone 15 Pro")}`)).toEqual(["Wedding/haldi-01.jpg"]);
    expect(await keys("from=2024-01-01&to=2024-02-10")).toEqual([]);
    expect(await keys("from=2024-01-01&to=2024-02-11")).toEqual(["Wedding/dance.mp4", "Wedding/haldi-02.jpg"]);
    expect(await keys("from=2022-12-31&to=2022-12-31")).toEqual(["Wedding/haldi-01.jpg"]);
    expect(await keys("q=100%25")).toEqual([]);

    expect((await owner.get("/photos/search?from=2024-05-01&to=2024-01-01")).status).toBe(400);
    expect((await owner.get("/photos/search?kind=pdf")).status).toBe(400);
    expect((await owner.get("/photos/search?folder=Trips")).status).toBe(400);
    expect((await owner.get("/photos/search?offset=-1")).status).toBe(400);
  });

  it("pages through results and respects share scope", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 5; i++) fake.put("family-drive", `Shared/p${i}.jpg`, `p${i}`, "STANDARD", local(2024, 1, 1 + i));
    fake.put("family-drive", "Private/x.jpg", "x");
    await scan(owner, bucketId);
    const first = await owner.get("/photos/search?limit=4");
    expect(first.data).toMatchObject({ total: 6, next: 4 });
    const second = await owner.get("/photos/search?limit=4&offset=4");
    expect(second.data.items).toHaveLength(2);
    expect(second.data.next).toBeNull();
    const guest = await guestFor(owner, bucketId, "Shared/");
    expect((await guest.get("/photos/search")).data.total).toBe(5);
  });
});

describe("cleanup", () => {
  it("finds exact duplicates and deletes the picked copies through the normal path", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Phone/IMG_1.jpg", "same-bytes", "STANDARD", new Date(Date.now() - 3 * DAY));
    fake.put("family-drive", "Backup/IMG_1.jpg", "same-bytes", "STANDARD", new Date(Date.now() - DAY));
    fake.put("family-drive", "Backup/IMG_1 copy.jpg", "same-bytes");
    fake.put("family-drive", "Phone/IMG_2.jpg", "other-bytes");
    fake.put("family-drive", "Phone/empty-a.txt", "");
    fake.put("family-drive", "Phone/empty-b.txt", "");
    await scan(owner, bucketId);

    const r = await owner.get("/cleanup/duplicates");
    expect(r.status).toBe(200);
    expect(r.data.groups).toHaveLength(1);
    const g = r.data.groups[0];
    expect(g).toMatchObject({ count: 3, size: 10, wasted: 20 });
    expect(g.files[0].key).toBe("Phone/IMG_1.jpg");
    expect(r.data).toMatchObject({ totalGroups: 1, wasted: 20, extraCopies: 2 });
    expect(r.data.recoverable[bucketId]).toBe(true);

    const del = await owner.post("/files/delete", { bucket: bucketId, keys: g.files.slice(1).map((f: { key: string }) => f.key) });
    expect(del.data).toMatchObject({ deleted: 2, recoverable: true });
    expect((await owner.get("/cleanup/duplicates")).data.groups).toHaveLength(0);
    expect(fake.liveKeys("family-drive")).toContain("Phone/IMG_1.jpg");
    const trash = await owner.get(`/deleted?bucket=${bucketId}`);
    expect(trash.status).toBe(200);
  });

  it("lists large files over the picked size and is owner only", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Videos/big.mov", Buffer.alloc(3 * 1024 ** 2));
    fake.put("family-drive", "Videos/bigger.mov", Buffer.alloc(5 * 1024 ** 2));
    fake.put("family-drive", "Videos/small.mov", Buffer.alloc(1024));
    await scan(owner, bucketId);
    const r = await owner.get(`/cleanup/large?min=${2 * 1024 ** 2}`);
    expect(r.data.files.map((f: { key: string }) => f.key)).toEqual(["Videos/bigger.mov", "Videos/big.mov"]);
    expect(r.data).toMatchObject({ total: 2, bytes: 8 * 1024 ** 2 });
    expect((await owner.get("/cleanup/large?min=10")).status).toBe(400);
    expect((await owner.get("/cleanup/large?min=abc")).status).toBe(400);
    expect((await owner.get(`/cleanup/large?min=${2 * 1024 ** 2}&bucket=999`)).status).toBe(404);
    const guest = await guestFor(owner, bucketId, "Videos/");
    expect((await guest.get("/cleanup/large")).status).toBe(403);
    expect((await guest.get("/cleanup/duplicates")).status).toBe(403);
  });
});

describe("camera names", () => {
  it("drops the lens details", () => {
    expect(cameraOf("Apple iPhone 15 Pro · 26 mm · f/1.8 · ISO 80")).toBe("Apple iPhone 15 Pro");
    expect(cameraOf("")).toBeNull();
    expect(cameraOf(null)).toBeNull();
  });
});
