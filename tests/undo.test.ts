import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;

async function invite(owner: Client, bucketId: number, role: "viewer" | "editor", email: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target: "Trip/", kind: "user", email, role, endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  const guest = new Client();
  const token = s.data.url.split("/invite/")[1];
  expect((await guest.post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
  return guest;
}

async function withTrip(versioning = true) {
  const env = await setupOwner(fake, { versioning });
  fake.put("family-drive", "Trip/", "");
  fake.put("family-drive", "Trip/a.jpg", "a");
  fake.put("family-drive", "Trip/b.jpg", "b");
  fake.put("family-drive", "Trip/Day 1/c.jpg", "c");
  fake.put("family-drive", "Trip/Day 1/d.jpg", "d");
  fake.put("family-drive", "notes.txt", "n");
  await scan(env.owner, env.bucketId);
  return env;
}

const names = async (c: Client, bucketId: number, prefix: string) => {
  const r = await c.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`);
  return [...r.data.folders.map((f: { name: string }) => f.name + "/"), ...r.data.files.map((f: { name: string }) => f.name)];
};

describe("undo after delete", () => {
  it("brings back exactly the files and folders that were just deleted", async () => {
    const { owner, bucketId } = await withTrip();
    const before = fake.liveKeys("family-drive");
    const del = await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/Day 1/"] });
    expect(del.data).toMatchObject({ deleted: 3, recoverable: true, undo: true });
    expect(fake.liveKeys("family-drive")).not.toContain("Trip/a.jpg");
    expect(await names(owner, bucketId, "Trip/")).toEqual(["b.jpg"]);

    const undo = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/Day 1/"] });
    expect(undo.status).toBe(200);
    expect(undo.data).toEqual({ restored: ["Trip/a.jpg", "Trip/Day 1/"], files: 3, missing: [] });
    expect(fake.liveKeys("family-drive")).toEqual(before);
    expect(await names(owner, bucketId, "Trip/")).toEqual(["Day 1/", "a.jpg", "b.jpg"]);
    expect(await names(owner, bucketId, "Trip/Day 1/")).toEqual(["c.jpg", "d.jpg"]);
    expect((await owner.get(`/deleted?bucket=${bucketId}`)).data.items.filter((i: { type: string }) => i.type === "deleted")).toEqual([]);

    const again = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] });
    expect(again.status).toBe(410);
  });

  it("leaves other deletes alone and reports what it couldn't undo", async () => {
    const { owner, bucketId } = await withTrip();
    await owner.post("/files/delete", { bucket: bucketId, keys: ["notes.txt"] });
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/b.jpg"] });
    const undo = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/b.jpg", "Trip/a.jpg"] });
    expect(undo.data).toMatchObject({ restored: ["Trip/b.jpg"], files: 1, missing: ["Trip/a.jpg"] });
    expect(fake.liveKeys("family-drive")).not.toContain("notes.txt");
    expect(fake.liveKeys("family-drive")).toContain("Trip/b.jpg");
  });

  it("only undoes deletes from the last few minutes", async () => {
    const { owner, bucketId } = await withTrip();
    await owner.post("/files/delete", { bucket: bucketId, keys: ["notes.txt"] });
    getDb().prepare("update recent_deletes set at = at - ?").run(10 * 60_000);
    const undo = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["notes.txt"] });
    expect(undo.status).toBe(410);
    expect(undo.data.error.code).toBe("undo_expired");
    expect(fake.liveKeys("family-drive")).not.toContain("notes.txt");
  });

  it("refuses guests without the right to change files", async () => {
    const { owner, bucketId } = await withTrip();
    const viewer = await invite(owner, bucketId, "viewer", "viewer@example.com");
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg"] });
    const r = await viewer.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] });
    expect(r.status).toBe(403);
    expect(fake.liveKeys("family-drive")).not.toContain("Trip/a.jpg");
    expect((await new Client().post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] })).status).toBe(401);
  });

  it("lets an editor undo their own delete but not someone else's", async () => {
    const { owner, bucketId } = await withTrip();
    const editor = await invite(owner, bucketId, "editor", "editor@example.com");
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg"] });
    expect((await editor.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] })).status).toBe(410);
    expect(fake.liveKeys("family-drive")).not.toContain("Trip/a.jpg");

    expect((await editor.post("/files/delete", { bucket: bucketId, keys: ["Trip/b.jpg"] })).data.undo).toBe(true);
    expect((await editor.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/b.jpg"] })).status).toBe(200);
    expect(fake.liveKeys("family-drive")).toContain("Trip/b.jpg");
    expect((await editor.post("/deleted/undo", { bucket: bucketId, keys: ["notes.txt"] })).status).toBe(403);
  });

  it("says clearly that undo needs version history", async () => {
    const { owner, bucketId } = await withTrip(false);
    const del = await owner.post("/files/delete", { bucket: bucketId, keys: ["notes.txt"] });
    expect(del.data).toMatchObject({ deleted: 1, recoverable: false, undo: false });
    const undo = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["notes.txt"] });
    expect(undo.status).toBe(409);
    expect(undo.data.error.code).toBe("versioning_off");
    expect(undo.data.error.message).toMatch(/can't be undone/);
  });

  it("checks its input", async () => {
    const { owner, bucketId } = await withTrip();
    expect((await owner.post("/deleted/undo", { bucket: bucketId, keys: [] })).status).toBe(400);
    expect((await owner.post("/deleted/undo", { bucket: bucketId, keys: "notes.txt" })).status).toBe(400);
    expect((await owner.post("/deleted/undo", { bucket: bucketId, keys: [".drey/x"] })).status).toBe(400);
    expect((await owner.post("/deleted/undo", { keys: ["notes.txt"] })).status).toBe(400);
  });
  it("restores only once when two undos overlap", async () => {
    const { owner, bucketId } = await withTrip();
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/Day 1/"] });
    const body = { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/Day 1/"] };
    const [one, two] = await Promise.all([owner.post("/deleted/undo", body), owner.post("/deleted/undo", body)]);
    expect([one.status, two.status].sort()).toEqual([200, 410]);
    expect(fake.liveKeys("family-drive")).toEqual(expect.arrayContaining(["Trip/a.jpg", "Trip/Day 1/c.jpg", "Trip/Day 1/d.jpg"]));
  });

  it("can be tried again when storage fails part way", async () => {
    const { owner, bucketId } = await withTrip();
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/b.jpg", "Trip/Day 1/"] });
    const real = fake.handle.bind(fake);
    let failures = 0;
    fake.handle = async (op, i) => {
      if (op === "DeleteObject" && i.Key === "Trip/b.jpg" && !failures++) throw Object.assign(new Error("Service unavailable"), { name: "ServiceUnavailable" });
      return real(op, i);
    };
    const first = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/b.jpg", "Trip/Day 1/"] });
    expect(first.status).toBe(502);
    expect(fake.liveKeys("family-drive")).toContain("Trip/a.jpg");
    expect(fake.liveKeys("family-drive")).not.toContain("Trip/b.jpg");

    const again = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg", "Trip/b.jpg", "Trip/Day 1/"] });
    expect(again.status).toBe(200);
    expect(again.data).toEqual({ restored: ["Trip/b.jpg", "Trip/Day 1/"], files: 3, missing: ["Trip/a.jpg"] });
    expect(fake.liveKeys("family-drive")).toEqual(expect.arrayContaining(["Trip/a.jpg", "Trip/b.jpg", "Trip/Day 1/c.jpg", "Trip/Day 1/d.jpg"]));
  });

  it("hands back only the folder files that failed, so Try again finishes the job", async () => {
    const { owner, bucketId } = await withTrip();
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/Day 1/"] });
    const real = fake.handle.bind(fake);
    let failures = 0;
    fake.handle = async (op, i) => {
      if (op !== "DeleteObjects" || failures++) return real(op, i);
      const keep = i.Delete.Objects.filter((o: { Key: string }) => o.Key !== "Trip/Day 1/d.jpg");
      const bad = i.Delete.Objects.find((o: { Key: string }) => o.Key === "Trip/Day 1/d.jpg");
      await real(op, { ...i, Delete: { ...i.Delete, Objects: keep } });
      return { Errors: [{ Key: bad.Key, VersionId: bad.VersionId, Code: "InternalError", Message: "Try later" }] };
    };
    expect((await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/Day 1/"] })).status).toBe(502);
    expect(fake.liveKeys("family-drive")).toContain("Trip/Day 1/c.jpg");
    expect(fake.liveKeys("family-drive")).not.toContain("Trip/Day 1/d.jpg");
    expect(getDb().prepare("select key from recent_deletes").all()).toEqual([{ key: "Trip/Day 1/d.jpg" }]);

    const again = await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/Day 1/"] });
    expect(again.data).toEqual({ restored: ["Trip/Day 1/"], files: 1, missing: [] });
    expect(await names(owner, bucketId, "Trip/Day 1/")).toEqual(["c.jpg", "d.jpg"]);
  });

  it("does not offer undo for more items than undo can take", async () => {
    const { owner, bucketId } = await withTrip();
    const keys = Array.from({ length: 1001 }, (_, n) => `Bulk/${n}.txt`);
    for (const k of keys) fake.put("family-drive", k, "x");
    const refused = await owner.post("/files/delete", { bucket: bucketId, keys });
    expect(refused.data.error.code).toBe("confirm_mass_delete");
    const del = await owner.post("/files/delete", { bucket: bucketId, keys, confirm: refused.data.error.phrase });
    expect(del.data).toMatchObject({ deleted: 1001, recoverable: true, undo: false });
    expect(getDb().prepare("select count(*) as n from recent_deletes").get()).toEqual({ n: 0 });
  });

  it("follows the role of an API token", async () => {
    const { owner, bucketId } = await withTrip();
    const token = async (role: string) => {
      const t = await owner.post("/tokens", { name: `${role}-script`, role, bucket: bucketId, prefix: "Trip" });
      return new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    };
    const viewer = await token("viewer");
    const editor = await token("editor");
    expect((await editor.post("/files/delete", { bucket: bucketId, keys: ["Trip/a.jpg"] })).data.undo).toBe(true);
    expect((await viewer.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] })).status).toBe(403);
    expect((await owner.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] })).status).toBe(410);
    expect((await editor.post("/deleted/undo", { bucket: bucketId, keys: ["Trip/a.jpg"] })).status).toBe(200);
    expect(fake.liveKeys("family-drive")).toContain("Trip/a.jpg");
  });

  it("handles names with accents, emoji and spaces", async () => {
    const { owner, bucketId } = await withTrip();
    const key = "Trip/Café 🌅 día 2.jpg";
    fake.put("family-drive", key, "x");
    await scan(owner, bucketId);
    await owner.post("/files/delete", { bucket: bucketId, keys: [key] });
    const undo = await owner.post("/deleted/undo", { bucket: bucketId, keys: [key] });
    expect(undo.data).toEqual({ restored: [key], files: 1, missing: [] });
    expect(await names(owner, bucketId, "Trip/")).toContain("Café 🌅 día 2.jpg");
  });
});
