import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function seeded() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/haldi-01.jpg", "a");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "b");
  fake.put("family-drive", "Wedding/sangeet.mp4", "c");
  fake.put("family-drive", "Wedding/menu.pdf", "d");
  fake.put("family-drive", "Goa/beach-01.jpg", "e");
  fake.put("family-drive", "Goa/beach-02.jpg", "f");
  fake.put("family-drive", "Private/passport.jpg", "g");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

function previews(...keys: string[]) {
  const set = getDb().prepare("update objects set thumb = 'made' where key = ?");
  for (const k of keys) set.run(k);
}

function addedAt(key: string, at: number) {
  getDb().prepare("update objects set last_modified = ? where key = ?").run(at, key);
}

async function guestOn(owner: Client, bucketId: number, target: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  const r = await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
  expect(r.status).toBe(200);
  return guest;
}

const cover = async (who: Client) => (await who.get("/home")).data.cover;

describe("what Home opens on", () => {
  it("shows nothing when no photo has a preview yet", async () => {
    const { owner } = await seeded();
    expect(await cover(owner)).toBeNull();
  });

  it("opens on the newest album that has photos, with its chosen cover first", async () => {
    const { owner, bucketId } = await seeded();
    previews("Wedding/haldi-01.jpg", "Wedding/haldi-02.jpg", "Wedding/sangeet.mp4", "Goa/beach-01.jpg");
    const ref = (key: string) => ({ bucket: bucketId, key });
    const wedding = (await owner.post("/albums", { name: "Wedding", items: [ref("Wedding/haldi-01.jpg"), ref("Wedding/haldi-02.jpg"), ref("Wedding/sangeet.mp4")] })).data.album;
    const items = (await owner.get(`/albums/${wedding.id}`)).data.items as { id: number; key: string }[];
    await owner.patch(`/albums/${wedding.id}`, { cover: items.find((i) => i.key === "Wedding/haldi-02.jpg")!.id });
    const empty = (await owner.post("/albums", { name: "Later" })).data.album;
    getDb().prepare("update albums set created_at = created_at + 5000 where id = ?").run(empty.id);

    const c = await cover(owner);
    expect(c).toMatchObject({ kind: "album", albumId: wedding.id, name: "Wedding", photos: 2, videos: 1 });
    expect(c.at).toBe((getDb().prepare("select created_at from albums where id = ?").get(wedding.id) as { created_at: number }).created_at);
    expect(c.pictures.map((p: { key: string }) => p.key)).toEqual(["Wedding/haldi-02.jpg", "Wedding/haldi-01.jpg", "Wedding/sangeet.mp4"]);
    expect(c.pictures[0].bucketId).toBe(bucketId);

    await owner.patch(`/albums/${wedding.id}`, { hidden: true });
    expect((await cover(owner)).kind).toBe("folder");
  });

  it("falls back to the folder photos were last added to", async () => {
    const { owner, bucketId } = await seeded();
    previews("Wedding/haldi-01.jpg", "Goa/beach-01.jpg", "Goa/beach-02.jpg");
    addedAt("Wedding/haldi-01.jpg", Date.UTC(2026, 8, 1));
    addedAt("Goa/beach-01.jpg", Date.UTC(2026, 9, 1));
    addedAt("Goa/beach-02.jpg", Date.UTC(2026, 9, 2));
    const c = await cover(owner);
    expect(c).toEqual({
      kind: "folder",
      bucketId,
      bucketName: "family-drive",
      prefix: "Goa/",
      name: "Goa",
      photos: 2,
      videos: 0,
      at: Date.UTC(2026, 9, 2),
      pictures: [
        { bucketId, key: "Goa/beach-02.jpg" },
        { bucketId, key: "Goa/beach-01.jpg" },
      ],
    });
  });

  it("only ever shows a guest what they may open", async () => {
    const { owner, bucketId } = await seeded();
    previews("Wedding/haldi-01.jpg", "Goa/beach-01.jpg", "Private/passport.jpg");
    addedAt("Wedding/haldi-01.jpg", Date.UTC(2026, 8, 1));
    addedAt("Goa/beach-01.jpg", Date.UTC(2026, 9, 1));
    addedAt("Private/passport.jpg", Date.UTC(2026, 10, 1));
    expect(await cover(owner)).toMatchObject({ kind: "folder", prefix: "Private/" });

    const guest = await guestOn(owner, bucketId, "Wedding/");
    expect(await cover(guest)).toMatchObject({ kind: "folder", prefix: "Wedding/", name: "Wedding", photos: 2, videos: 1 });
    expect((await cover(guest)).pictures).toEqual([{ bucketId, key: "Wedding/haldi-01.jpg" }]);
    expect((await guest.get("/home")).data.can).toEqual({ share: false });
    expect((await owner.get("/home")).data.can).toEqual({ share: true });
  });

  it("drops a guest's album cover once the photos in it are no longer shared with them", async () => {
    const { owner, bucketId } = await seeded();
    previews("Wedding/haldi-01.jpg");
    const guest = await guestOn(owner, bucketId, "Wedding/");
    const made = await guest.post("/albums", { name: "My picks", items: [{ bucket: bucketId, key: "Wedding/haldi-01.jpg" }] });
    expect(made.status).toBe(200);
    expect(await cover(guest)).toMatchObject({ kind: "album", name: "My picks", photos: 1, videos: 0, pictures: [{ bucketId, key: "Wedding/haldi-01.jpg" }] });
    getDb().prepare("update shares set stopped_at = ?").run(Date.now());
    expect(await cover(guest)).toBeNull();
  });

  it("passes over a folder when only one file in it is shared", async () => {
    const { owner, bucketId } = await seeded();
    previews("Goa/beach-01.jpg", "Goa/beach-02.jpg");
    const guest = await guestOn(owner, bucketId, "Goa/beach-01.jpg");
    expect(await cover(guest)).toBeNull();
  });
});
