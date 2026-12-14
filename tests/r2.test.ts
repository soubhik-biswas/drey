import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { setS3Factory, type BucketConnection } from "@/lib/s3";
import { estimate, pricesFor, priceTable } from "@/lib/cost";
import { isR2Endpoint, parseR2Address, whereStored } from "@/lib/r2";
import { offered, type MenuCan, type MenuItem } from "@/components/library/file-menu";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com`;

let aws: FakeS3;
let r2: FakeS3;
let seen: BucketConnection[];

beforeEach(() => {
  ({ fake: aws } = freshEnv());
  r2 = new FakeS3();
  seen = [];
  setS3Factory((conn) => {
    seen.push(conn);
    return (conn.endpoint ? r2 : aws).port();
  });
});

async function ownerOnly() {
  const owner = new Client();
  const r = await owner.post("/setup/owner", { name: "Ritika Sen", email: "ritika@example.com", password: "correct-horse-staple", dreyName: "Sen Home" });
  expect(r.status).toBe(200);
  return owner;
}

const r2Body = (name = "family-drive") => ({ provider: "r2", endpoint: ENDPOINT, name, accessKeyId: "r2-key", secretAccessKey: "r2-secret" });

async function r2Owner() {
  r2.addBucket("family-drive", { r2: true });
  const owner = await ownerOnly();
  const b = await owner.post("/buckets", r2Body());
  expect(b.status).toBe(200);
  return { owner, bucketId: b.data.bucket.id as number };
}

describe("getting started with only R2 storage", () => {
  it("doesn't ask to keep deleted files, which R2 can't do", async () => {
    const { owner } = await r2Owner();
    const started = (await owner.get("/home")).data.started as { id: string }[];
    expect(started.map((s) => s.id)).toEqual(["passkey", "email", "invite", "album"]);
  });
});

describe("reading a Cloudflare R2 bucket address", () => {
  it("takes the S3 API address from the bucket's settings page", () => {
    expect(parseR2Address(`${ENDPOINT}/family-drive`)).toEqual({ endpoint: ENDPOINT, name: "family-drive" });
    expect(parseR2Address(`  ${ENDPOINT}/family-drive/  `)).toEqual({ endpoint: ENDPOINT, name: "family-drive" });
    expect(parseR2Address(`https://${ACCOUNT}.eu.r2.cloudflarestorage.com/photos`)).toEqual({ endpoint: `https://${ACCOUNT}.eu.r2.cloudflarestorage.com`, name: "photos" });
  });

  it("refuses anything that isn't an R2 bucket address", () => {
    for (const bad of [
      `http://${ACCOUNT}.r2.cloudflarestorage.com/photos`,
      `${ENDPOINT}`,
      `${ENDPOINT}/photos/2026`,
      `${ENDPOINT}/photos?x=1`,
      `${ENDPOINT}/my.photos`,
      `${ENDPOINT}/ab`,
      `https://abc.r2.cloudflarestorage.com/photos`,
      `https://${ACCOUNT}.r2.cloudflarestorage.com.evil.test/photos`,
      `https://${ACCOUNT}.r2.cloudflarestorage.com:8443/photos`,
      `https://user@${ACCOUNT}.r2.cloudflarestorage.com/photos`,
      "photos",
      "",
    ]) {
      expect(parseR2Address(bad), bad).toBeNull();
    }
    expect(isR2Endpoint(ENDPOINT)).toBe(true);
    expect(isR2Endpoint(`${ENDPOINT}/`)).toBe(false);
    expect(isR2Endpoint("https://s3.amazonaws.com")).toBe(false);
  });

  it("names R2 in place of its region", () => {
    expect(whereStored("auto")).toBe("Cloudflare R2");
    expect(whereStored("ap-south-1")).toBe("ap-south-1");
  });
});

describe("connecting a Cloudflare R2 bucket", () => {
  it("connects with the address and an API token, signing requests for R2", async () => {
    const { owner, bucketId } = await r2Owner();
    const b = (await owner.get(`/buckets/${bucketId}`)).data.bucket;
    expect(b).toMatchObject({ name: "family-drive", region: "auto", provider: "r2", endpoint: ENDPOINT, auth: "key", versioning: "Off" });
    expect(seen.at(-1)).toMatchObject({ endpoint: ENDPOINT, region: "auto", access_key_id: "r2-key", secret: "r2-secret" });
    expect(r2.calls).not.toContain("GetBucketVersioning");
  });

  it("refuses addresses that aren't Cloudflare's, R2 names Cloudflare wouldn't allow, and missing keys", async () => {
    r2.addBucket("family-drive", { r2: true });
    const owner = await ownerOnly();
    expect((await owner.post("/buckets", { ...r2Body(), endpoint: "https://evil.test" })).status).toBe(400);
    expect((await owner.post("/buckets", { ...r2Body(), endpoint: `${ENDPOINT}/family-drive` })).status).toBe(400);
    expect((await owner.post("/buckets", r2Body("family.drive"))).status).toBe(400);
    expect((await owner.post("/buckets", { ...r2Body(), accessKeyId: "" })).status).toBe(400);
    expect((await owner.post("/buckets", { ...r2Body(), auth: "role" })).status).toBe(200);
    const row = getDb().prepare("select auth from buckets").get() as { auth: string };
    expect(row.auth).toBe("key");
  });

  it("checks the bucket without asking R2 for what it doesn't have", async () => {
    const { owner, bucketId } = await r2Owner();
    const r = await owner.post(`/buckets/${bucketId}/checks`);
    expect(r.status).toBe(200);
    const ids = r.data.checks.map((c: { id: string }) => c.id);
    expect(ids).toContain("no-versions");
    expect(ids).not.toContain("versioning");
    expect(r.data.checks.find((c: { id: string }) => c.id === "encryption").status).toBe("pass");
    expect(r.data.checks.find((c: { id: string }) => c.id === "cors").detail).toMatch(/Cloudflare/);
    expect(r2.calls).not.toContain("GetBucketVersioning");

    const fixed = await owner.post(`/buckets/${bucketId}/cors`);
    expect(fixed.status).toBe(200);
    expect(fixed.data.ready).toBe(true);

    const v = await owner.post(`/buckets/${bucketId}/versioning`);
    expect(v.status).toBe(400);
    expect(v.data.error.code).toBe("versioning_unavailable");
  });
});

describe("using an R2 bucket", () => {
  it("deletes for good, with nothing kept to restore", async () => {
    const { owner, bucketId } = await r2Owner();
    r2.put("family-drive", "notes.txt", "hello");
    await scan(owner, bucketId);
    const r = await owner.post("/files/delete", { bucket: bucketId, keys: ["notes.txt"] });
    expect(r.status).toBe(200);
    expect(r.data.recoverable).toBe(false);
    expect(r2.liveKeys("family-drive")).toEqual([]);
    const deleted = await owner.get(`/deleted?bucket=${bucketId}`);
    expect(deleted.data).toMatchObject({ versioning: false, items: [] });
    expect(r2.calls).not.toContain("ListObjectVersions");
  });

  it("hides and refuses Archive, Deep freeze, rules and locks", async () => {
    const { owner, bucketId } = await r2Owner();
    r2.put("family-drive", "Videos/a.mp4", "aaaa");
    await scan(owner, bucketId);

    expect((await owner.get(`/list?bucket=${bucketId}&prefix=Videos/`)).data.can.keeping).toBe(false);
    expect((await owner.get(`/object?bucket=${bucketId}&key=Videos/a.mp4`)).data.can.keeping).toBe(false);

    const change = await owner.post("/storage/change", { bucket: bucketId, key: "Videos/a.mp4", to: "archive" });
    expect(change.status).toBe(409);
    expect(change.data.error.code).toBe("archive_unavailable");
    expect((await owner.post("/storage/rule", { bucket: bucketId, key: "Videos/", place: "archive", days: 30 })).data.error.code).toBe("archive_unavailable");
    expect((await owner.post("/storage/bring-back", { bucket: bucketId, key: "Videos/a.mp4", tier: "Standard" })).data.error.code).toBe("archive_unavailable");

    const lock = await owner.get(`/storage/lock?bucket=${bucketId}&key=Videos/a.mp4`);
    expect(lock.status).toBe(200);
    expect(lock.data).toMatchObject({ available: false, reason: expect.stringMatching(/Cloudflare R2/) });
    const folderLock = await owner.get(`/storage/lock?bucket=${bucketId}&key=Videos/`);
    expect(folderLock.data).toMatchObject({ available: false });
    expect((await owner.post("/storage/lock", { bucket: bucketId, key: "Videos/a.mp4", until: Date.now() + 30 * 86400_000 })).status).toBe(409);
    expect(r2.current("family-drive", "Videos/a.mp4")!.storageClass).toBe("STANDARD");
  });

  it("leaves the storage tools out of the file menu", () => {
    const photo: MenuItem = { folder: false, starred: false, locked: false, archived: false, comingBack: false, media: true, picture: true, asked: false };
    const owner: MenuCan = { star: true, modify: true, upload: true, share: true, download: true, owner: true, member: true, keeping: true };
    const tools = ["store", "rule", "bringBack", "lock"];
    expect(offered(photo, owner, "library")).toContain("store");
    const onR2 = offered({ ...photo, folder: true }, { ...owner, keeping: false }, "library");
    for (const t of tools) expect(onR2).not.toContain(t);
    expect(onR2).toContain("delete");
    expect(offered(photo, { ...owner, owner: false, keeping: false }, "library")).not.toContain("askStore");
  });

  it("prices R2 storage with free sending and no archive classes", async () => {
    const p = pricesFor("auto");
    expect(p).toMatchObject({ place: "Cloudflare R2", fallback: false, sentPerGb: 0, getPer1000: 0.00036, putPer1000: 0.0045 });
    expect(p.prices.STANDARD).toBe(0.015);
    expect(priceTable().find((r) => r.region === "auto")).toBeUndefined();

    const { owner, bucketId } = await r2Owner();
    expect(priceTable().find((r) => r.region === "auto")).toMatchObject({ ready: 0.015, archive: null, freeze: null });
    r2.put("family-drive", "big.bin", Buffer.alloc(1024));
    await scan(owner, bucketId);
    const est = estimate().buckets.find((b) => b.id === bucketId)!;
    expect(est).toMatchObject({ region: "auto", place: "Cloudflare R2", fallback: false });
    expect(est.usd).toBeCloseTo((1024 / 1024 ** 3) * 0.015, 12);
  });
});

describe("moving an Amazon storage to R2", () => {
  async function amazonWithFiles() {
    const { owner, bucketId } = await setupOwner(aws);
    aws.put("family-drive", "Wedding/haldi-01.jpg", "jpg1");
    aws.put("family-drive", "Wedding/haldi-02.jpg", "jpg2");
    aws.put("family-drive", "Empty/", "");
    await scan(owner, bucketId);
    expect((await owner.post("/stars", { bucket: bucketId, key: "Wedding/haldi-01.jpg" })).status).toBe(200);
    getDb()
      .prepare("insert into storage_rules (bucket_id, prefix, place, days, created_at, created_by) values (?, ?, ?, ?, ?, ?)")
      .run(bucketId, "Wedding/", "archive", 90, Date.now(), "Ritika Sen");
    return { owner, bucketId };
  }

  it("refuses until every file is copied across", async () => {
    const { owner, bucketId } = await amazonWithFiles();
    r2.addBucket("family-drive", { r2: true });
    const empty = await owner.patch(`/buckets/${bucketId}`, r2Body());
    expect(empty.status).toBe(409);
    expect(empty.data.error.code).toBe("copy_missing");

    r2.put("family-drive", "Wedding/haldi-01.jpg", "jpg1");
    const half = await owner.patch(`/buckets/${bucketId}`, r2Body());
    expect(half.status).toBe(409);
    expect(half.data.error.code).toBe("copy_unfinished");
    expect((await owner.get(`/buckets/${bucketId}`)).data.bucket.provider).toBe("aws");
  });

  it("needs a bucket with the same name", async () => {
    const { owner, bucketId } = await amazonWithFiles();
    r2.addBucket("family-photos", { r2: true });
    const r = await owner.patch(`/buckets/${bucketId}`, r2Body("family-photos"));
    expect(r.status).toBe(400);
    expect(r.data.error.code).toBe("name_differs");
  });

  it("points the same storage at R2, keeping stars and dropping Amazon-only rules", async () => {
    const { owner, bucketId } = await amazonWithFiles();
    r2.addBucket("family-drive", { r2: true });
    r2.put("family-drive", "Wedding/haldi-01.jpg", "jpg1");
    r2.put("family-drive", "Wedding/haldi-02.jpg", "jpg2");

    const r = await owner.patch(`/buckets/${bucketId}`, r2Body());
    expect(r.status).toBe(200);
    expect(r.data.moved).toBe(true);
    expect(r.data.bucket).toMatchObject({ id: bucketId, provider: "r2", region: "auto", versioning: "Off" });
    expect(getDb().prepare("select count(*) as n from storage_rules").get()).toEqual({ n: 0 });

    await scan(owner, bucketId);
    const list = await owner.get(`/list?bucket=${bucketId}&prefix=Wedding/`);
    expect(list.data.files.map((f: { name: string }) => f.name)).toEqual(["haldi-01.jpg", "haldi-02.jpg"]);
    const stars = await owner.get("/stars");
    expect(stars.data.items.map((i: { key: string }) => i.key)).toEqual(["Wedding/haldi-01.jpg"]);
    const activity = getDb().prepare("select action from activity where action = 'bucket.moved'").all();
    expect(activity).toHaveLength(1);

    const keys = await owner.patch(`/buckets/${bucketId}`, { accessKeyId: "r2-key-2", secretAccessKey: "r2-secret-2" });
    expect(keys.status).toBe(200);
    expect(keys.data.moved).toBeUndefined();
    expect(seen.at(-1)).toMatchObject({ endpoint: ENDPOINT, access_key_id: "r2-key-2" });
  });
});
