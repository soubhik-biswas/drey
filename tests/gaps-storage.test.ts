import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { REGIONS } from "@/lib/buckets";
import { pricesFor } from "@/lib/cost";
import { nextAmazonRun } from "@/lib/storage-rules";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;
const GB = 1024 ** 3;
const MB = 1024 ** 2;

function setSize(bucketId: number, key: string, bytes: number) {
  getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(bytes, bucketId, key);
}

async function withGuest(role = "editor") {
  const ctx = await setupOwner(fake);
  for (let i = 0; i < 12; i++) fake.put("family-drive", `Wedding 2026/Reception/r-${i}.jpg`, "a");
  fake.put("family-drive", "Wedding 2026/loose.jpg", "a");
  fake.put("family-drive", "Private/tax.pdf", "b");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding 2026/", kind: "user", email: "dev@example.com", role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
  return { ...ctx, guest };
}

async function withLink() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/big.mov", "a");
  fake.put("family-drive", "Wedding/small.jpg", "b");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
  const token = s.data.url.split("/l/")[1] as string;
  return { ...ctx, visitor: new Client({ "x-drey-link": token }) };
}

describe("folder rules", () => {
  it("writes a rule to the storage, keeps rules made elsewhere and removes only its own", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Videos 2019/a.mp4", "aaaa", "STANDARD", new Date(Date.now() - 40 * DAY));
    fake.put("family-drive", "Videos 2019/b.mp4", "bb");
    fake.put("family-drive", "Videos 2019/notes.txt", "n", "STANDARD", new Date(Date.now() - 40 * DAY));
    await scan(owner, bucketId);
    setSize(bucketId, "Videos 2019/a.mp4", 4 * MB);
    setSize(bucketId, "Videos 2019/b.mp4", 2 * MB);
    fake.setLifecycle("family-drive", [{ ID: "trash-cleanup", Status: "Enabled", Filter: { Prefix: "" }, NoncurrentVersionExpiration: { NoncurrentDays: 30 } }]);

    const set = await owner.post("/storage/rule", { bucket: bucketId, key: "Videos 2019/", place: "archive", days: 30 });
    expect(set.status).toBe(200);
    expect(set.data.rule).toMatchObject({ prefix: "Videos 2019/", name: "Videos 2019", place: "archive", days: 30, due: { files: 1, bytes: 4 * MB }, later: { files: 1, bytes: 2 * MB }, small: { files: 1 } });
    expect(set.data.rule.due.startsAt).toBe(nextAmazonRun());
    let rules = fake.lifecycleOf("family-drive")!;
    expect(rules.map((r) => r.ID)).toEqual(["trash-cleanup", expect.stringMatching(/^drey-folder-/)]);
    expect(rules[1]).toMatchObject({ Status: "Enabled", Filter: { Prefix: "Videos 2019/" }, Transitions: [{ Days: 30, StorageClass: "GLACIER" }] });

    const changed = await owner.post("/storage/rule", { bucket: bucketId, key: "Videos 2019/", place: "freeze", days: 180 });
    expect(changed.data.rule).toMatchObject({ place: "freeze", days: 180, due: { files: 0 } });
    rules = fake.lifecycleOf("family-drive")!;
    expect(rules).toHaveLength(2);
    expect(rules[1].Transitions).toEqual([{ Days: 180, StorageClass: "DEEP_ARCHIVE" }]);

    const got = await owner.get(`/storage/rule?bucket=${bucketId}&key=${encodeURIComponent("Videos 2019/")}`);
    expect(got.data.rule).toMatchObject({ place: "freeze", days: 180 });

    expect((await owner.del("/storage/rule", { bucket: bucketId, key: "Videos 2019/" })).status).toBe(200);
    expect(fake.lifecycleOf("family-drive")!.map((r) => r.ID)).toEqual(["trash-cleanup"]);
    expect((await owner.get(`/storage/rule?bucket=${bucketId}&key=${encodeURIComponent("Videos 2019/")}`)).data.rule).toBeNull();
    expect((await owner.del("/storage/rule", { bucket: bucketId, key: "Videos 2019/" })).status).toBe(404);
  });

  it("clears the storage's rule list when Drey's last rule goes and nothing else is there", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.tar", "x");
    await scan(owner, bucketId);
    await owner.post("/storage/rule", { bucket: bucketId, key: "Old/", place: "freeze", days: 7 });
    expect(fake.lifecycleOf("family-drive")).toHaveLength(1);
    await owner.del("/storage/rule", { bucket: bucketId, key: "Old/" });
    expect(fake.lifecycleOf("family-drive")).toBeNull();
    expect(fake.calls).toContain("DeleteBucketLifecycle");
  });

  it("checks the folder, place and days, and is owner only", async () => {
    const { owner, guest, bucketId } = await withGuest();
    const bad = async (body: Record<string, unknown>) => (await owner.post("/storage/rule", { bucket: bucketId, place: "archive", days: 30, ...body })).status;
    expect(await bad({ key: "Private/tax.pdf" })).toBe(400);
    expect(await bad({ key: ".drey/" })).toBe(400);
    expect(await bad({ key: "Nope/" })).toBe(404);
    expect(await bad({ key: "Private/", place: "ready" })).toBe(400);
    expect(await bad({ key: "Private/", days: 0 })).toBe(400);
    expect(await bad({ key: "Private/", days: 2.5 })).toBe(400);
    expect(await bad({ key: "Private/", days: 99999 })).toBe(400);
    expect((await guest.post("/storage/rule", { bucket: bucketId, key: "Wedding 2026/", place: "archive", days: 30 })).status).toBe(403);
    expect((await guest.get(`/storage/rule?bucket=${bucketId}&key=Wedding%202026/`)).status).toBe(403);
    expect((await guest.get("/storage/pending")).status).toBe(403);
    expect(fake.lifecycleOf("family-drive")).toBeNull();
  });

  it("explains when Amazon refuses to change the rules", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.tar", "x");
    await scan(owner, bucketId);
    const port = fake.port();
    const send = port.send;
    const { setS3Factory } = await import("@/lib/s3");
    setS3Factory(() => ({
      ...port,
      send: (c: { constructor: { name: string } }) =>
        c.constructor.name === "PutBucketLifecycleConfigurationCommand"
          ? Promise.reject(Object.assign(new Error("AccessDenied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }))
          : send(c),
    }));
    const r = await owner.post("/storage/rule", { bucket: bucketId, key: "Old/", place: "archive", days: 30 });
    expect(r.status).toBe(502);
    expect(r.data.error.code).toBe("rules_denied");
    expect(r.data.error.message).not.toMatch(/lifecycle|bucket|IAM/i);
    expect((await owner.get(`/storage/rule?bucket=${bucketId}&key=Old/`)).data.rule).toBeNull();
  });
});

describe("pending moves", () => {
  it("lists folder rules with what's due and bring-backs on their way", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Videos/a.mp4", "aaaa", "STANDARD", new Date(Date.now() - 10 * DAY));
    fake.put("family-drive", "Old backups/laptop.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    setSize(bucketId, "Videos/a.mp4", 4 * MB);
    await owner.post("/storage/rule", { bucket: bucketId, key: "Videos/", place: "archive", days: 7 });
    await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old backups/laptop.tar", tier: "Bulk", days: 3 });

    const p = await owner.get("/storage/pending");
    expect(p.status).toBe(200);
    expect(p.data.rules).toEqual([expect.objectContaining({ bucketName: "family-drive", prefix: "Videos/", place: "archive", days: 7, due: expect.objectContaining({ files: 1 }) })]);
    expect(p.data.bringBacks).toEqual([expect.objectContaining({ bucketName: "family-drive", key: "Old backups/laptop.tar", state: "restoring", place: "freeze", tier: "Bulk" })]);
    expect(p.data.waiting).toEqual([]);

    fake.finishRestore("family-drive", "Old backups/laptop.tar");
    getDb().prepare("update restore_requests set checked_at = 0").run();
    const after = await owner.get("/storage/pending");
    expect(after.data.bringBacks[0]).toMatchObject({ state: "restored" });
    expect(after.data.bringBacks[0].expiresAt).toBeGreaterThan(Date.now());
  });
});

describe("bringing back a whole folder", () => {
  it("shows counts and totals per place, then brings back every file", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.tar", "x", "GLACIER");
    fake.put("family-drive", "Old/b.tar", "x", "DEEP_ARCHIVE");
    fake.put("family-drive", "Old/inner/c.tar", "x", "DEEP_ARCHIVE");
    fake.put("family-drive", "Old/ready.txt", "x");
    await scan(owner, bucketId);
    setSize(bucketId, "Old/a.tar", 10 * GB);
    setSize(bucketId, "Old/b.tar", 20 * GB);
    setSize(bucketId, "Old/inner/c.tar", 30 * GB);

    const plan = await owner.get(`/storage/bring-back/plan?bucket=${bucketId}&key=Old/`);
    expect(plan.status).toBe(200);
    expect(plan.data).toMatchObject({ name: "Old", files: 4, archive: { files: 1, bytes: 10 * GB }, freeze: { files: 2, bytes: 50 * GB }, restoring: 0, tooMany: false });
    expect(plan.data.options.map((o: { tier: string }) => o.tier)).toEqual(["Expedited", "Standard", "Bulk"]);
    const standard = plan.data.options.find((o: { tier: string }) => o.tier === "Standard");
    expect(standard.hours).toBe(12);
    expect(standard.cost).toBeCloseTo(10 * 0.01 + 50 * 0.02, 2);
    expect(standard.freezeCost).toBeCloseTo(1, 2);
    expect((await owner.get(`/storage/bring-back/plan?bucket=${bucketId}&key=Old/a.tar`)).status).toBe(400);

    const r = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/", tier: "Bulk", days: 2 });
    expect(r.status).toBe(200);
    expect(r.data.requested).toBe(3);
    expect(fake.restoreOf("family-drive", "Old/inner/c.tar")).toMatchObject({ ongoing: true, tier: "Bulk", days: 2 });
    expect((await owner.get(`/storage/bring-back/plan?bucket=${bucketId}&key=Old/`)).data.restoring).toBe(3);

    const cost = await owner.get("/cost");
    const restore = cost.data.usage.rows.find((x: { kind: string }) => x.kind === "restore");
    expect(restore).toMatchObject({ count: 3, bytes: 3 });
    expect(restore.usd).toBeCloseTo((3 / 1000) * 0.025, 7);
  });

  it("asks before an expensive bring-back from Deep freeze", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/big.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    setSize(bucketId, "Old/big.tar", 500 * GB);
    getDb().prepare("update objects set size = ? where key = ?").run(500 * GB, "Old/big.tar");
    const port = fake.port();
    const { setS3Factory } = await import("@/lib/s3");
    setS3Factory(() => ({
      ...port,
      send: async (c: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const out = await port.send(c);
        if (c.constructor.name === "ListObjectsV2Command") for (const o of out.Contents ?? []) if (o.Key === "Old/big.tar") o.Size = 500 * GB;
        if (c.constructor.name === "HeadObjectCommand" && c.input.Key === "Old/big.tar") out.ContentLength = 500 * GB;
        return out;
      },
    }));

    const refused = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/big.tar", tier: "Standard" });
    expect(refused.status).toBe(409);
    expect(refused.data.error).toMatchObject({ code: "confirm_cost", usd: 10, limitUsd: 5, files: 1 });
    expect(fake.restoreOf("family-drive", "Old/big.tar")).toBeNull();

    const folder = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/", tier: "Bulk" });
    expect(folder.status).toBe(200);
    await owner.patch("/protection", { askFreeze: false });
    expect((await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/big.tar", tier: "Standard" })).status).toBe(200);
  });

  it("goes ahead once the owner confirms the cost", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/big.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    await owner.patch("/protection", { askFreezeUsd: 0.01 });
    const port = fake.port();
    const { setS3Factory } = await import("@/lib/s3");
    setS3Factory(() => ({
      ...port,
      send: async (c: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const out = await port.send(c);
        if (c.constructor.name === "HeadObjectCommand") out.ContentLength = 10 * GB;
        return out;
      },
    }));
    expect((await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/big.tar", tier: "Standard" })).status).toBe(409);
    const ok = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/big.tar", tier: "Standard", confirmCost: true });
    expect(ok.status).toBe(200);
    expect(ok.data.requested).toBe(1);
  });
});

describe("locking a whole folder", () => {
  it("shows what it covers, locks every file and keeps longer locks", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.buckets.get("family-drive")!.objectLock = true;
    fake.put("family-drive", "Contracts/venue.pdf", "aa");
    fake.put("family-drive", "Contracts/caterer.pdf", "bbb");
    fake.put("family-drive", "Contracts/2025/old.pdf", "c");
    await scan(owner, bucketId);
    const long = Date.now() + 3650 * DAY;
    await owner.post("/storage/lock", { bucket: bucketId, key: "Contracts/venue.pdf", until: long });

    const s = await owner.get(`/storage/lock?bucket=${bucketId}&key=Contracts/`);
    expect(s.status).toBe(200);
    expect(s.data).toMatchObject({ available: true, folder: true, files: 3, bytes: 6, locked: 1, lockedUntil: long });

    const until = Date.now() + 365 * DAY;
    const r = await owner.post("/storage/lock", { bucket: bucketId, key: "Contracts/", until });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ until, locked: 2, longer: 1, files: 3 });
    expect(fake.current("family-drive", "Contracts/2025/old.pdf")!.retention!.until.getTime()).toBe(until);
    expect(fake.current("family-drive", "Contracts/venue.pdf")!.retention!.until.getTime()).toBe(long);

    const del = await owner.post("/files/delete", { bucket: bucketId, keys: ["Contracts/caterer.pdf"] });
    expect(del.status).toBe(409);
    expect(del.data.error.code).toBe("locked");
    expect((await owner.post("/storage/lock", { bucket: bucketId, key: "Contracts/", until: Date.now() - DAY })).status).toBe(400);
  });

  it("says when the storage can't lock, and is owner only", async () => {
    const { owner, guest, bucketId } = await withGuest();
    const s = await owner.get(`/storage/lock?bucket=${bucketId}&key=Private/`);
    expect(s.data).toMatchObject({ available: false, folder: true });
    expect(s.data.reason).toMatch(/wasn’t set up to allow locks/);
    const r = await owner.post("/storage/lock", { bucket: bucketId, key: "Private/", until: Date.now() + 30 * DAY });
    expect(r.status).toBe(409);
    expect(r.data.error.code).toBe("lock_unavailable");
    expect((await guest.post("/storage/lock", { bucket: bucketId, key: "Wedding 2026/", until: Date.now() + 30 * DAY })).status).toBe(403);
  });
});

describe("display currency", () => {
  it("stores the owner's currency and rate with the day it was set", async () => {
    const { owner } = await setupOwner(fake);
    let c = await owner.get("/currency");
    expect(c.data.currency).toEqual({ code: "USD", name: "US dollar", rate: 1, rateAt: null });
    expect(c.data.currencies.map((x: { code: string }) => x.code)).toContain("INR");

    expect((await owner.patch("/currency", { code: "XYZ", rate: 2 })).status).toBe(400);
    expect((await owner.patch("/currency", { code: "INR", rate: 0 })).status).toBe(400);
    expect((await owner.patch("/currency", { code: "INR", rate: "abc" })).status).toBe(400);

    const before = Date.now();
    c = await owner.patch("/currency", { code: "inr", rate: 84.2 });
    expect(c.status).toBe(200);
    expect(c.data.currency).toMatchObject({ code: "INR", name: "Indian rupee", rate: 84.2 });
    expect(c.data.currency.rateAt).toBeGreaterThanOrEqual(before);
    expect((await owner.get("/cost")).data.displayCurrency).toMatchObject({ code: "INR", rate: 84.2 });
    expect((await owner.get("/protection")).data.currency).toMatchObject({ code: "INR" });

    c = await owner.patch("/currency", { code: "USD" });
    expect(c.data.currency).toMatchObject({ code: "USD", rate: 1, rateAt: null });
  });

  it("lets only the owner change it", async () => {
    const { guest } = await withGuest();
    expect((await guest.get("/currency")).status).toBe(200);
    expect((await guest.patch("/currency", { code: "INR", rate: 80 })).status).toBe(403);
    expect((await new Client().get("/currency")).status).toBe(401);
  });

  it("keeps a budget typed in another currency exact", async () => {
    const { owner } = await setupOwner(fake);
    const r = await owner.patch("/protection", { budgetUsd: 1500 / 84.2 });
    expect(r.data.protection.budgetUsd * 84.2).toBeCloseTo(1500, 3);
  });
});

describe("prices and measured costs", () => {
  it("has a dated price for every region the picker offers", async () => {
    const { owner } = await setupOwner(fake);
    const r = await owner.get("/cost");
    expect(r.data.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const regions = r.data.prices.map((p: { region: string }) => p.region).sort();
    expect(regions).toEqual(REGIONS.map(([id]) => id).sort());
    for (const p of r.data.prices) {
      expect(p.ready).toBeGreaterThan(p.archive);
      expect(p.archive).toBeGreaterThan(p.freeze);
      expect(p.sentPerGb).toBeGreaterThan(0);
      expect(p.putPer1000).toBeGreaterThan(p.getPer1000);
    }
    for (const [id, place] of REGIONS) expect(pricesFor(id)).toMatchObject({ place, fallback: false });
  });

  it("counts what links send and the requests Drey makes", async () => {
    const { owner, bucketId, visitor } = await withLink();
    setSize(bucketId, "Wedding/small.jpg", 2 * GB);
    const before = (await owner.get("/cost")).data.usage;
    expect(before.rows.find((x: { kind: string }) => x.kind === "sent")).toMatchObject({ count: 0, bytes: 0, usd: 0 });
    const requests = before.rows.find((x: { kind: string }) => x.kind === "requests");
    expect(requests.count).toBeGreaterThan(0);

    const d = await visitor.get(`/download?bucket=${bucketId}&key=Wedding/small.jpg`);
    expect(d.status).toBe(302);
    const list = await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/"] });
    expect(list.status).toBe(200);
    await owner.get(`/download?bucket=${bucketId}&key=Wedding/small.jpg`);

    const after = (await owner.get("/cost")).data.usage;
    const sent = after.rows.find((x: { kind: string }) => x.kind === "sent");
    expect(sent.count).toBe(3);
    expect(sent.bytes).toBe(2 * GB + 2);
    expect(sent.usd).toBeCloseTo(((2 * GB + 2) / GB) * pricesFor("ap-south-1").sentPerGb, 6);
    expect(after.rows.find((x: { kind: string }) => x.kind === "requests").count).toBeGreaterThan(requests.count);
    expect(after.usd).toBeCloseTo(after.rows.reduce((a: number, x: { usd: number }) => a + x.usd, 0), 9);
  });
});

describe("guards", () => {
  it("pauses big link downloads while the estimate is over budget", async () => {
    const { owner, bucketId, visitor } = await withLink();
    setSize(bucketId, "Wedding/big.mov", 2 * GB);
    await owner.patch("/protection", { budgetUsd: 0.01, pauseLinkDownloads: true, pauseLinkGb: 1 });

    const big = await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`);
    expect(big.status).toBe(403);
    expect(big.data.error.code).toBe("link_download_paused");
    expect((await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/big.mov"] })).status).toBe(403);
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/small.jpg`)).status).toBe(302);
    const object = await visitor.get(`/object?bucket=${bucketId}&key=Wedding/big.mov`);
    expect(object.status).toBe(200);
    expect(object.data.downloadUrl).toBeNull();
    expect(object.data.viewUrl).toBeNull();
    expect(object.data.viewPaused).toMatch(/paused/);
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov&inline=1`)).status).toBe(403);
    expect((await owner.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`)).status).toBe(302);

    await owner.patch("/protection", { budgetUsd: 1000 });
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`)).status).toBe(302);
    const sentBefore = (await owner.get("/cost")).data.usage.rows.find((x: { kind: string }) => x.kind === "sent").bytes;
    const opened = await visitor.get(`/object?bucket=${bucketId}&key=Wedding/big.mov`);
    expect(opened.data.viewUrl).toBeTruthy();
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov&inline=1`)).status).toBe(302);
    expect((await owner.get("/cost")).data.usage.rows.find((x: { kind: string }) => x.kind === "sent").bytes).toBe(sentBefore + 4 * GB);
  });

  it("limits what guests upload in a month and tells the owner", async () => {
    const { owner, guest, bucketId } = await withGuest("uploader");
    await owner.patch("/protection", { guestUploads: true, guestUploadsGb: 0.1 });
    const small = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "a.jpg", size: 3 });
    expect(small.status).toBe(200);
    fake.put("family-drive", "Wedding 2026/a.jpg", "abc");
    expect((await guest.post(`/uploads/${small.data.id}/complete`, {})).status).toBe(200);
    expect(getDb().prepare("select bytes from upload_usage").get()).toMatchObject({ bytes: 3 });

    const big = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "b.mov", size: 0.2 * GB });
    expect(big.status).toBe(403);
    expect(big.data.error.code).toBe("guest_upload_limit");
    const n = await owner.get("/notifications");
    expect(n.data.notifications.find((x: { type: string }) => x.type === "guard")).toMatchObject({ kind: "upload_limit", actor: "Dev Sen", limitGb: 0.1 });

    expect((await owner.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "c.mov", size: 0.2 * GB })).status).toBe(200);
    await owner.patch("/protection", { guestUploads: false });
    expect((await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "b.mov", size: 0.2 * GB })).status).toBe(200);
  });

  it("checks the new guard settings", async () => {
    const { owner } = await setupOwner(fake);
    const p = (await owner.get("/protection")).data.protection;
    expect(p).toMatchObject({ pauseLinkDownloads: false, pauseLinkGb: 1, askFreeze: true, askFreezeUsd: 5, guestUploads: false, guestUploadsGb: 50, pauseGuestDeletes: true, guestDeleteFiles: 200 });
    expect((await owner.patch("/protection", { pauseLinkGb: 0 })).status).toBe(400);
    expect((await owner.patch("/protection", { askFreezeUsd: -1 })).status).toBe(400);
    expect((await owner.patch("/protection", { guestUploadsGb: "lots" })).status).toBe(400);
    expect((await owner.patch("/protection", { guestDeleteFiles: 5 })).status).toBe(400);
    expect((await owner.patch("/protection", { askFreeze: "yes" })).status).toBe(400);
    const r = await owner.patch("/protection", { pauseLinkDownloads: true, pauseLinkGb: 2, askFreezeUsd: 12.5, guestUploads: true, guestUploadsGb: 20, guestDeleteFiles: 300 });
    expect(r.data.protection).toMatchObject({ pauseLinkDownloads: true, pauseLinkGb: 2, askFreezeUsd: 12.5, guestUploads: true, guestUploadsGb: 20, guestDeleteFiles: 300 });
  });
});

describe("big deletions by guests", () => {
  it("pauses them for the owner, who can keep the files", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });

    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ deleted: 10, undo: false, paused: { state: "waiting", files: 13, early: 10, actor: "Dev Sen", place: "Wedding 2026", owner: "Ritika Sen" } });
    expect(r.data.paused.groups).toEqual([
      { name: "Reception", folder: true, files: 12 },
      { name: "1 loose file", folder: false, files: 1 },
    ]);
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-9.jpg")).not.toBeNull();
    const again = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/loose.jpg", "Wedding 2026/Reception/"] });
    expect(again.data.paused.id).toBe(r.data.paused.id);

    const n = await owner.get("/notifications");
    expect(n.data.notifications[0]).toMatchObject({ type: "guard", kind: "paused_delete", pausedId: r.data.paused.id, actor: "Dev Sen", files: 13 });
    expect((await owner.get("/paused-deletes?open=1")).data.items).toHaveLength(1);
    expect((await owner.get("/storage/pending")).data.waiting).toHaveLength(1);
    expect((await guest.get(`/paused-deletes/${r.data.paused.id}`)).data.item.state).toBe("waiting");
    expect((await guest.post(`/paused-deletes/${r.data.paused.id}/approve`)).status).toBe(403);

    const declined = await owner.post(`/paused-deletes/${r.data.paused.id}/decline`);
    expect(declined.status).toBe(200);
    expect(declined.data.item).toMatchObject({ state: "declined", decidedBy: "Ritika Sen" });
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-0.jpg")).not.toBeNull();
    expect((await owner.post(`/paused-deletes/${r.data.paused.id}/approve`)).status).toBe(409);
    const told = await guest.get("/notifications");
    expect(told.data.notifications[0]).toMatchObject({ type: "guard", kind: "delete_declined", files: 13 });
  });

  it("deletes everything once the owner lets it continue", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    const id = r.data.paused.id;
    const ok = await owner.post(`/paused-deletes/${id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.data.item).toMatchObject({ state: "approved", deleted: 12 });
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-0.jpg")).toBeNull();
    expect((await owner.get("/paused-deletes?open=1")).data.items).toEqual([]);
    expect((await guest.get("/notifications")).data.notifications[0]).toMatchObject({ kind: "delete_approved", files: 12 });
    const deleted = await owner.get(`/deleted?bucket=${bucketId}`);
    expect(deleted.data.items.find((i: { key: string }) => i.key === "Wedding 2026/Reception/r-0.jpg").deletedBy).toBe("Dev Sen");
    expect((await owner.post(`/paused-deletes/${id}/decline`)).status).toBe(409);
    expect((await guest.get(`/paused-deletes/9999`)).status).toBe(404);
  });

  it("leaves small deletions, owners and the guard switched off alone", async () => {
    const { owner, guest, bucketId } = await withGuest();
    const small = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/loose.jpg"] });
    expect(small.data.paused).toBeUndefined();
    expect(small.data.deleted).toBe(1);
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const own = await owner.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/r-0.jpg", "Wedding 2026/Reception/r-1.jpg"] });
    expect(own.data.paused).toBeUndefined();
    await owner.patch("/protection", { pauseGuestDeletes: false });
    const off = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    expect(off.data.paused).toBeUndefined();
    expect(off.data.deleted).toBe(10);
  });

  it("refuses to go ahead when the guest's access has ended", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    const shares = await owner.get("/shares");
    for (const s of shares.data.shares) await owner.del(`/shares/${s.id}`);
    const ok = await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(ok.status).toBe(409);
    expect(ok.data.error.code).toBe("access_ended");
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-9.jpg")).not.toBeNull();
    expect((await owner.get("/paused-deletes?open=1")).data.items).toHaveLength(1);
  });
});

describe("old routes", () => {
  it("no longer has the old bring-back route", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.post("/files/restore-archive", { bucket: bucketId, key: "a" })).status).toBe(404);
  });
});

describe("money in the display currency", () => {
  it("converts at the owner's rate and keeps small amounts honest", async () => {
    const { formatMoney, formatPrice } = await import("@/client/currency");
    const inr = { code: "INR", name: "Indian rupee", rate: 84.2, rateAt: Date.now() };
    expect(formatMoney(10, inr)).toBe("₹842.00");
    expect(formatMoney(100, inr)).toBe("₹8,420");
    expect(formatMoney(0.00001, inr)).toBe("under ₹0.01");
    expect(formatMoney(1, { code: "JPY", name: "Japanese yen", rate: 150, rateAt: null })).toBe("¥150");
    expect(formatMoney(1.5, { code: "USD", name: "US dollar", rate: 1, rateAt: null })).toBe("$1.50");
    expect(formatMoney(1, { code: "AUD", name: "Australian dollar", rate: 1.5, rateAt: null })).toBe("A$1.50");
    expect(formatMoney(null)).toBe("—");
    expect(formatPrice(0.023, inr)).toBe("₹1.94");
  });
});

describe("review fixes", () => {
  it("writes two folder rules at once without losing either", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "A/a.tar", "x");
    fake.put("family-drive", "B/b.tar", "x");
    await scan(owner, bucketId);
    fake.setLifecycle("family-drive", [{ ID: "trash-cleanup", Status: "Enabled", Filter: { Prefix: "" }, NoncurrentVersionExpiration: { NoncurrentDays: 30 } }]);
    const [a, b] = await Promise.all([
      owner.post("/storage/rule", { bucket: bucketId, key: "A/", place: "archive", days: 30 }),
      owner.post("/storage/rule", { bucket: bucketId, key: "B/", place: "freeze", days: 90 }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const prefixes = fake.lifecycleOf("family-drive")!.map((r) => r.Filter?.Prefix);
    expect(prefixes.sort()).toEqual(["", "A/", "B/"]);
  });

  it("keeps the owner's own small-file setting when it rewrites the rules", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "A/a.tar", "x");
    await scan(owner, bucketId);
    const port = fake.port();
    const seen: unknown[] = [];
    const { setS3Factory } = await import("@/lib/s3");
    setS3Factory(() => ({
      ...port,
      send: async (c: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (c.constructor.name === "PutBucketLifecycleConfigurationCommand") seen.push(c.input.TransitionDefaultMinimumObjectSize);
        const out = await port.send(c);
        if (c.constructor.name === "GetBucketLifecycleConfigurationCommand") out.TransitionDefaultMinimumObjectSize = "varies_by_storage_class";
        return out;
      },
    }));
    fake.setLifecycle("family-drive", [{ ID: "keep", Status: "Enabled", Filter: { Prefix: "logs/" }, Expiration: { Days: 7 } }]);
    expect((await owner.post("/storage/rule", { bucket: bucketId, key: "A/", place: "archive", days: 30 })).status).toBe(200);
    expect(seen).toEqual(["varies_by_storage_class"]);
  });

  it("pauses big deletions through an editing link and checks the link again before deleting", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Shared/f-${i}.jpg`, "a");
    await scan(owner, bucketId);
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const s = await owner.post("/shares", { bucket: bucketId, target: "Shared/", kind: "link", role: "editor", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": s.data.url.split("/l/")[1] });
    const r = await visitor.post("/files/delete", { bucket: bucketId, keys: ["Shared/"] });
    expect(r.status).toBe(200);
    expect(r.data.paused).toMatchObject({ state: "waiting", files: 12, owner: "the owner", told: false, recoverable: true });
    expect(fake.current("family-drive", "Shared/f-9.jpg")).not.toBeNull();
    getDb().prepare("update buckets set versioning = 'Suspended'").run();
    expect((await owner.get(`/paused-deletes/${r.data.paused.id}`)).data.item.recoverable).toBe(false);

    await owner.post(`/shares/${s.data.share.id}/stop`).catch(() => null);
    await owner.del(`/shares/${s.data.share.id}`);
    const ok = await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(ok.status).toBe(409);
    expect(ok.data.error.code).toBe("access_ended");
    expect(fake.current("family-drive", "Shared/f-9.jpg")).not.toBeNull();
  });

  it("lets a paused link deletion go ahead while the link still works", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Shared/f-${i}.jpg`, "a");
    await scan(owner, bucketId);
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const s = await owner.post("/shares", { bucket: bucketId, target: "Shared/", kind: "link", role: "editor", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": s.data.url.split("/l/")[1] });
    const r = await visitor.post("/files/delete", { bucket: bucketId, keys: ["Shared/"] });
    const ok = await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.data.item).toMatchObject({ state: "approved", deleted: 12 });
    expect(fake.current("family-drive", "Shared/f-0.jpg")).toBeNull();
  });

  it("refuses to go ahead when the guest's account is gone", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    getDb().prepare("update paused_deletes set user_id = null").run();
    const ok = await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(ok.status).toBe(409);
    expect(ok.data.error.code).toBe("access_ended");
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-9.jpg")).not.toBeNull();
  });

  it("caps how many big deletions one guest can leave waiting", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    getDb().prepare("update buckets set versioning = 'Suspended'").run();
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    getDb().prepare(`update paused_deletes set keys = '["x-first"]' where id = ?`).run(r.data.paused.id);
    const row = getDb().prepare("select * from paused_deletes where id = ?").get(r.data.paused.id) as Record<string, number | string>;
    const insert = getDb().prepare(
      "insert into paused_deletes (bucket_id, user_id, actor, principal, keys, groups, place, files, bytes, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (let i = 0; i < 19; i++) insert.run(row.bucket_id, row.user_id, row.actor, row.principal, `["x-${i}"]`, "[]", row.place, 12, 12, Date.now());
    const more = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    expect(more.status).toBe(409);
    expect(more.data.error.code).toBe("too_many_paused");
  });

  it("counts uploads still under way towards a guest's monthly limit", async () => {
    const { owner, guest, bucketId } = await withGuest("uploader");
    await owner.patch("/protection", { guestUploads: true, guestUploadsGb: 0.1 });
    const first = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "a.mov", size: 0.06 * GB });
    expect(first.status).toBe(200);
    const second = await guest.post("/uploads/start", { bucket: bucketId, prefix: "Wedding 2026/", path: "b.mov", size: 0.06 * GB });
    expect(second.status).toBe(403);
    expect(second.data.error.code).toBe("guest_upload_limit");
  });

  it("applies the guest upload limit to file requests", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Inbox/keep.txt", "k");
    await scan(owner, bucketId);
    await owner.patch("/protection", { guestUploads: true, guestUploadsGb: 0.1 });
    const made = await owner.post("/file-requests", { bucket: bucketId, target: "Inbox/", title: "Send photos", endsAt: Date.now() + DAY, askName: false });
    expect(made.status).toBe(200);
    const token = new URL(made.data.url).pathname.split("/").pop()!;
    const stranger = new Client();
    await stranger.get(`/requests/${token}`);
    expect((await stranger.post(`/requests/${token}/visit`, { name: "Neha" })).status).toBe(200);
    const big = await stranger.post(`/requests/${token}/uploads/start`, { path: "big.mov", size: 0.2 * GB });
    expect(big.status).toBe(403);
    expect(big.data.error.code).toBe("guest_upload_limit");
    const small = await stranger.post(`/requests/${token}/uploads/start`, { path: "small.jpg", size: 3 });
    expect(small.status).toBe(200);
  });

  it("counts what links already sent this month towards the download pause", async () => {
    const { owner, bucketId, visitor } = await withLink();
    setSize(bucketId, "Wedding/big.mov", 2 * GB);
    const storage = (await owner.get("/cost")).data.usd as number;
    await owner.patch("/protection", { budgetUsd: Math.max(0.01, storage) + 1, pauseLinkDownloads: true, pauseLinkGb: 1 });
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`)).status).toBe(302);
    getDb().prepare("update usage_counts set bytes = ? where kind = 'sent'").run(100 * GB);
    const paused = await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`);
    expect(paused.status).toBe(403);
    expect(paused.data.error.code).toBe("link_download_paused");
  });

  it("leaves files already coming back out of the Deep freeze cost check", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.tar", "x", "DEEP_ARCHIVE");
    fake.put("family-drive", "Old/b.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    const port = fake.port();
    const { setS3Factory } = await import("@/lib/s3");
    setS3Factory(() => ({
      ...port,
      send: async (c: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const out = await port.send(c);
        if (c.constructor.name === "ListObjectsV2Command") for (const o of out.Contents ?? []) if (o.Key === "Old/a.tar") o.Size = 500 * GB;
        if (c.constructor.name === "HeadObjectCommand" && c.input.Key === "Old/a.tar") out.ContentLength = 500 * GB;
        return out;
      },
    }));
    expect((await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/a.tar", tier: "Standard", confirmCost: true })).status).toBe(200);
    setSize(bucketId, "Old/a.tar", 500 * GB);
    const plan = await owner.get(`/storage/bring-back/plan?bucket=${bucketId}&key=Old/`);
    expect(plan.data.restoring).toBe(1);
    expect(plan.data.options.find((o: { tier: string }) => o.tier === "Standard").freezeCost).toBeLessThan(1);
    const folder = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old/", tier: "Standard" });
    expect(folder.status).toBe(200);
    expect(folder.data).toMatchObject({ requested: 1, already: 1 });
  });
});
