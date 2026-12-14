import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { checkBudget, estimate, pricesFor } from "@/lib/cost";
import { currentDrill, scheduledBackupDue } from "@/lib/backups";

let fake: FakeS3;
let dir: string;
beforeEach(() => {
  ({ fake, dir } = freshEnv());
});
const GB = 1024 ** 3;
const DAY = 86400_000;

function setSize(bucketId: number, key: string, bytes: number) {
  getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(bytes, bucketId, key);
}

describe("cost estimate", () => {
  it("prices indexed sizes per storage class with the region's dated list prices", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "x");
    fake.put("family-drive", "Old/b.tar", "x", "GLACIER");
    fake.put("family-drive", "Old/c.tar", "x", "DEEP_ARCHIVE");
    fake.put("family-drive", ".drey/thumbs/a.webp", "x");
    await scan(owner, bucketId);
    setSize(bucketId, "Photos/a.jpg", 100 * GB);
    setSize(bucketId, "Old/b.tar", 200 * GB);
    setSize(bucketId, "Old/c.tar", 1000 * GB);

    const r = await owner.get("/cost");
    expect(r.status).toBe(200);
    expect(r.data.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const mumbai = pricesFor("ap-south-1").prices;
    const b = r.data.buckets[0];
    expect(b).toMatchObject({ name: "family-drive", place: "Mumbai", fallback: false });
    expect(b.rows.map((x: { label: string }) => x.label).sort()).toEqual(["Archive", "Deep freeze", "Ready storage"]);
    const expected = 100 * mumbai.STANDARD + 200 * mumbai.GLACIER + 1000 * mumbai.DEEP_ARCHIVE;
    expect(r.data.usd).toBeCloseTo(expected, 6);
    expect(r.data.allReadyUsd).toBeCloseTo(1300 * mumbai.STANDARD, 6);
    expect(r.data.soFarUsd).toBeLessThanOrEqual(r.data.usd);
    expect(r.data.measured).toEqual({ requests: true, transfer: true });
    expect(r.data.history).toHaveLength(1);
    expect(r.data.history[0].usd).toBeCloseTo(expected, 6);
  });

  it("falls back to US East prices for regions without a price list", () => {
    expect(pricesFor("xx-nowhere-1")).toMatchObject({ region: "us-east-1", fallback: true });
  });

  it("is owner only", async () => {
    await setupOwner(fake);
    const anon = new Client();
    expect((await anon.get("/cost")).status).toBe(401);
    expect((await anon.patch("/protection", { budgetUsd: 5 })).status).toBe(401);
    expect((await anon.get("/safety")).status).toBe(401);
  });
});

describe("budget guards", () => {
  it("validates the budget and reports near and over levels once a month", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "big.bin", "x");
    await scan(owner, bucketId);
    setSize(bucketId, "big.bin", 1000 * GB);
    const usd = estimate().usd;

    expect((await owner.patch("/protection", { budgetUsd: -4 })).status).toBe(400);
    expect((await owner.patch("/protection", { budgetEmail: "yes" })).status).toBe(400);

    let p = await owner.patch("/protection", { budgetUsd: usd / 0.9 });
    expect(p.status).toBe(200);
    expect(p.data.budget.level).toBe("near");
    expect(await checkBudget()).toBe("near");
    await checkBudget();
    let alerts = getDb().prepare("select action from activity where action like 'budget.%'").all() as { action: string }[];
    expect(alerts.map((a) => a.action)).toEqual(["budget.near"]);

    p = await owner.patch("/protection", { budgetUsd: usd / 2 });
    expect(p.data.budget.level).toBe("over");
    await checkBudget();
    alerts = getDb().prepare("select action from activity where action like 'budget.%' order by id").all() as { action: string }[];
    expect(alerts.map((a) => a.action)).toEqual(["budget.near", "budget.over"]);

    p = await owner.patch("/protection", { budgetUsd: null });
    expect(p.data.budget.level).toBe("none");
  });

  it("pauses large uploads past the budget only when the guard is on", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "big.bin", "x");
    await scan(owner, bucketId);
    setSize(bucketId, "big.bin", 1000 * GB);
    await owner.patch("/protection", { budgetUsd: 1 });
    const big = { bucket: bucketId, prefix: "", path: "film.mov", size: 2 * GB };
    expect((await owner.post("/uploads/start", big)).status).toBe(200);
    await owner.patch("/protection", { blockUploads: true, blockUploadsGb: 1 });
    const blocked = await owner.post("/uploads/start", { ...big, path: "film2.mov" });
    expect(blocked.status).toBe(403);
    expect(blocked.data.error.code).toBe("budget_paused");
    expect((await owner.post("/uploads/start", { ...big, path: "small.jpg", size: 1000 })).status).toBe(200);
    await owner.patch("/protection", { budgetUsd: 100_000 });
    expect((await owner.post("/uploads/start", { ...big, path: "film3.mov" })).status).toBe(200);
  });
});

describe("mass-delete guard", () => {
  it("needs the typed phrase past the file limit, on the server", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Wedding/p${i}.jpg`, "x");
    fake.put("family-drive", "solo.txt", "x");
    await scan(owner, bucketId);
    expect((await owner.patch("/protection", { deleteFiles: 3 })).status).toBe(400);
    await owner.patch("/protection", { deleteFiles: 10 });

    const check = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Wedding/", "solo.txt"] });
    expect(check.data).toMatchObject({ files: 13, needsConfirm: true, phrase: "delete 13", limitFiles: 10, why: "limit" });
    expect((await owner.post("/files/delete-check", { bucket: bucketId, keys: ["solo.txt"] })).data.needsConfirm).toBe(false);

    const refused = await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/", "solo.txt"] });
    expect(refused.status).toBe(409);
    expect(refused.data.error).toMatchObject({ code: "confirm_mass_delete", phrase: "delete 13" });
    expect(fake.liveKeys("family-drive")).toHaveLength(13);
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/", "solo.txt"], confirm: "delete 12" })).status).toBe(409);

    const ok = await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/", "solo.txt"], confirm: "Delete 13" });
    expect(ok.status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual([]);
  });

  it("asks for the folder's name, not a number, when one folder is past the limit", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Wedding/p${i}.jpg`, "x");
    await scan(owner, bucketId);
    await owner.patch("/protection", { deleteFiles: 10 });

    const check = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Wedding/"] });
    expect(check.data).toMatchObject({ files: 12, needsConfirm: true, phrase: "Wedding", why: "limit", folders: 1 });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/"], confirm: "delete 12" })).status).toBe(409);
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding/"], confirm: " wedding " })).status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual([]);
  });

  it("needs the phrase past the size limit too", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "huge.mov", "x");
    await scan(owner, bucketId);
    setSize(bucketId, "huge.mov", 60 * GB);
    const r = await owner.post("/files/delete", { bucket: bucketId, keys: ["huge.mov"] });
    expect(r.status).toBe(409);
    expect(r.data.error.phrase).toBe("delete 1");
  });

  it("will not delete a folder for good until its name is typed", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put("family-drive", "Trip/a.jpg", "abc");
    fake.put("family-drive", "Trip/Day 1/b.jpg", "abcd");
    fake.put("family-drive", "solo.txt", "x");
    await scan(owner, bucketId);

    const check = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Trip/"] });
    expect(check.data).toMatchObject({ files: 2, bytes: 7, needsConfirm: true, phrase: "Trip", why: "folder", permanent: true, folders: 1 });

    const refused = await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/"] });
    expect(refused.status).toBe(409);
    expect(refused.data.error).toMatchObject({ code: "confirm_folder_delete", phrase: "Trip", files: 2 });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/"], confirm: "Trips" })).status).toBe(409);
    expect(fake.liveKeys("family-drive")).toHaveLength(3);
    expect((await owner.get("/notifications")).data.notifications.some((n: { type: string }) => n.type === "big_delete")).toBe(false);

    expect((await owner.post("/files/delete-check", { bucket: bucketId, keys: ["solo.txt"] })).data.needsConfirm).toBe(false);
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Trip/"], confirm: "trip" })).status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual(["solo.txt"]);
  });

  it("lets an empty folder go without typing, even where deletes are for good", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    expect((await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Empty" })).status).toBe(200);
    const check = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Empty/"] });
    expect(check.data).toMatchObject({ files: 0, needsConfirm: false, why: null });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Empty/"] })).status).toBe(200);
  });

  it("asks for the name of a folder with more than 100 files even when it can be brought back", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 101; i++) fake.put("family-drive", `Big/p${i}.jpg`, "x");
    for (let i = 0; i < 100; i++) fake.put("family-drive", `Fine/p${i}.jpg`, "x");
    await scan(owner, bucketId);

    expect((await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Fine/"] })).data).toMatchObject({ files: 100, needsConfirm: false, permanent: false });
    const big = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Big/"] });
    expect(big.data).toMatchObject({ files: 101, needsConfirm: true, phrase: "Big", why: "folder", permanent: false });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Big/"] })).status).toBe(409);
    expect(fake.liveKeys("family-drive").filter((k) => k.startsWith("Big/"))).toHaveLength(101);

    const both = await owner.post("/files/delete-check", { bucket: bucketId, keys: ["Big/", "Fine/"] });
    expect(both.data).toMatchObject({ files: 201, needsConfirm: true, phrase: "delete 201", why: "folder", folders: 2 });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Big/", "Fine/"], confirm: "Big" })).status).toBe(409);
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Big/", "Fine/"], confirm: "delete 201" })).status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual([]);
  });

  it("leaves scripts on access tokens to the size limit alone", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put("family-drive", "Trip/a.jpg", "x");
    await scan(owner, bucketId);
    const t = await owner.post("/tokens", { name: "cleanup-script", role: "editor" });
    const script = new Client({ authorization: `Bearer ${t.data.token}` });
    expect((await script.post("/files/delete-check", { bucket: bucketId, keys: ["Trip/"] })).data.needsConfirm).toBe(false);
    expect((await script.post("/files/delete", { bucket: bucketId, keys: ["Trip/"] })).status).toBe(200);
  });

  it("checks permissions before measuring", async () => {
    const { bucketId } = await setupOwner(fake);
    const anon = new Client();
    expect((await anon.post("/files/delete-check", { bucket: bucketId, keys: ["x"] })).status).toBe(401);
  });
});

describe("database backups", () => {
  it("copies the database on demand, keeps a copy in storage and prunes to the retention count", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.patch("/safety", { keep: 0 })).status).toBe(400);
    expect((await owner.patch("/safety", { storeIn: 999 })).status).toBe(404);
    expect((await owner.patch("/safety", { keep: 2, storeIn: bucketId })).status).toBe(200);

    const first = await owner.post("/safety/backups");
    expect(first.status).toBe(200);
    expect(first.data.backup.stored.path).toMatch(/^\.drey\/backups\/drey-\d{8}-\d{6}(-\d+)?\.db$/);
    const file = path.join(dir, "backups", first.data.backup.file);
    const copy = new DatabaseSync(file, { readOnly: true });
    expect((copy.prepare("select count(*) as n from users").get() as { n: number }).n).toBe(1);
    copy.close();

    await owner.post("/safety/backups");
    const third = await owner.post("/safety/backups");
    expect(third.data.backups).toHaveLength(2);
    expect(fs.existsSync(file)).toBe(false);
    expect(fake.liveKeys("family-drive").filter((k) => k.startsWith(".drey/backups/"))).toHaveLength(2);

    const dl = await owner.get(`/safety/backups/${third.data.backup.file}`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-disposition")).toContain(third.data.backup.file);
    expect((await owner.get("/safety/backups/..%2Fdrey.db")).status).toBe(404);
  });

  it("never lets a guest with the whole storage shared reach the stored backups", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await owner.patch("/safety", { storeIn: bucketId });
    const made = await owner.post("/safety/backups");
    const stored = made.data.backup.stored.path as string;
    const s = await owner.post("/shares", { bucket: bucketId, target: "", kind: "user", email: "guest@example.com", role: "editor", endsAt: Date.now() + DAY });
    expect(s.status).toBe(200);
    const token = s.data.url.split("/invite/")[1];
    const guest = new Client();
    expect((await guest.post(`/invites/${token}/accept`, { name: "Guest", password: "long-enough-pass" })).status).toBe(200);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=`)).status).toBe(200);
    expect((await guest.get(`/download?bucket=${bucketId}&key=${encodeURIComponent(stored)}`)).status).toBe(403);
    expect((await guest.get(`/object?bucket=${bucketId}&key=${encodeURIComponent(stored)}`)).status).toBe(403);
    expect((await guest.get(`/safety/backups/${made.data.backup.file}`)).status).toBe(403);
  });

  it("schedules one backup a day after the chosen hour", async () => {
    const { owner } = await setupOwner(fake);
    await owner.patch("/settings", { timeZone: "UTC" });
    await owner.patch("/safety", { nightly: true, hour: 2 });
    const today = new Date();
    today.setUTCHours(1, 0, 0, 0);
    expect(scheduledBackupDue(today.getTime())).toBe(false);
    expect(scheduledBackupDue(today.getTime() + 2 * 3600_000)).toBe(true);
    getDb().prepare("insert into db_backups (file, size, created_at, reason) values ('drey-x.db', 1, ?, 'scheduled')").run(today.getTime() + 3600_000 + 60_000);
    expect(scheduledBackupDue(today.getTime() + 5 * 3600_000)).toBe(false);
    expect(scheduledBackupDue(today.getTime() + DAY + 3 * 3600_000)).toBe(true);
    await owner.patch("/safety", { nightly: false });
    expect(scheduledBackupDue(today.getTime() + DAY + 3 * 3600_000)).toBe(false);
  });

  it("tells the owner which time zone the nightly backup uses and when the next one runs", async () => {
    const { owner } = await setupOwner(fake);
    await owner.patch("/settings", { timeZone: "Asia/Kolkata" });
    const on = await owner.patch("/safety", { nightly: true, hour: 2 });
    expect(on.data.timeZone).toBe("Asia/Kolkata");
    const local = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(on.data.nextRun));
    expect(Number(local.slice(0, 2))).toBeGreaterThanOrEqual(2);
    getDb().prepare("insert into db_backups (file, size, created_at, reason) values ('drey-y.db', 1, ?, 'scheduled')").run(Date.now());
    const after = await owner.get("/safety");
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(after.data.nextRun))).toBe("02:00");
    expect(after.data.nextRun).toBeGreaterThan(Date.now());
    const off = await owner.patch("/safety", { nightly: false });
    expect(off.data.nextRun).toBeNull();
  });
});

describe("rebuild drill", () => {
  it("re-lists storage into a temporary database and compares counts", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "A/one.jpg", "abc");
    fake.put("family-drive", "A/B/two.jpg", "de");
    fake.put("family-drive", "Empty/", "");
    fake.put("family-drive", ".drey/backups/old.db", "z");
    await scan(owner, bucketId);

    const start = await owner.post("/safety/drill");
    expect(start.status).toBe(200);
    expect(start.data.drill.state).toBe("running");
    await currentDrill();
    let s = await owner.get("/safety");
    expect(s.data.drill.state).toBe("passed");
    expect(s.data.drill.buckets[0]).toMatchObject({ found: { files: 2, folders: 3, bytes: 5 }, indexed: { files: 2, folders: 3, bytes: 5 }, match: true });

    fake.put("family-drive", "A/three.jpg", "f");
    await owner.post("/safety/drill");
    await currentDrill();
    s = await owner.get("/safety");
    expect(s.data.drill.state).toBe("differs");
    expect(s.data.drill.buckets[0].found.files).toBe(3);
    expect(s.data.drill.buckets[0].indexed.files).toBe(2);
  });
});
