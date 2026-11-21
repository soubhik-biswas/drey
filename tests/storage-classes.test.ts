import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { speedsFor } from "@/lib/storage-classes";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function tokenClient(owner: Client, bucketId: number, role: "viewer" | "editor") {
  const t = await owner.post("/tokens", { name: `${role}-script`, role, bucket: bucketId, prefix: "" });
  return new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
}

describe("moving files to Archive and Deep freeze", () => {
  it("changes the storage class in place and keeps the file where it was", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Videos/2019/a.mp4", "aaaa");
    fake.put("family-drive", "Videos/2019/b.mp4", "bb");
    await scan(owner, bucketId);

    const s = await owner.get(`/storage/summary?bucket=${bucketId}&key=Videos/2019/`);
    expect(s.status).toBe(200);
    expect(s.data).toMatchObject({ folder: true, files: 2, bytes: 6, by: { ready: { files: 2, bytes: 6 } } });
    expect(s.data.monthly.freeze).toBeLessThanOrEqual(s.data.monthly.archive);

    const r = await owner.post("/storage/change", { bucket: bucketId, key: "Videos/2019/", to: "archive" });
    expect(r.status).toBe(200);
    expect(r.data.changed).toBe(2);
    expect(fake.current("family-drive", "Videos/2019/a.mp4")!.storageClass).toBe("GLACIER");
    expect(fake.current("family-drive", "Videos/2019/a.mp4")!.body.toString()).toBe("aaaa");
    const list = await owner.get(`/list?bucket=${bucketId}&prefix=Videos/2019/`);
    expect(list.data.files.map((f: { archived: boolean }) => f.archived)).toEqual([true, true]);

    const again = await owner.post("/storage/change", { bucket: bucketId, key: "Videos/2019/a.mp4", to: "archive" });
    expect(again.data).toMatchObject({ changed: 0, skipped: { already: 1 } });
  });

  it("asks for a bring-back before moving a file out of Deep freeze", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "old.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);
    const r = await owner.post("/storage/change", { bucket: bucketId, key: "old.tar", to: "ready" });
    expect(r.status).toBe(409);
    expect(r.data.error.code).toBe("needs_bring_back");

    await owner.post("/storage/bring-back", { bucket: bucketId, key: "old.tar", tier: "Bulk", days: 3 });
    fake.finishRestore("family-drive", "old.tar");
    const ok = await owner.post("/storage/change", { bucket: bucketId, key: "old.tar", to: "ready" });
    expect(ok.status).toBe(200);
    expect(fake.current("family-drive", "old.tar")!.storageClass).toBe("STANDARD");
    expect(getDb().prepare("select count(*) as n from restore_requests").get()).toEqual({ n: 0 });
  });

  it("checks permissions and inputs", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.txt", "x");
    await scan(owner, bucketId);
    const viewer = await tokenClient(owner, bucketId, "viewer");
    const editor = await tokenClient(owner, bucketId, "editor");
    expect((await viewer.post("/storage/change", { bucket: bucketId, key: "a.txt", to: "archive" })).status).toBe(403);
    expect((await viewer.get(`/storage/summary?bucket=${bucketId}&key=a.txt`)).status).toBe(403);
    expect((await editor.post("/storage/change", { bucket: bucketId, key: "a.txt", to: "freeze" })).status).toBe(403);
    expect(fake.current("family-drive", "a.txt")!.storageClass).not.toBe("DEEP_ARCHIVE");
    expect((await owner.post("/storage/change", { bucket: bucketId, key: "a.txt", to: "glacier" })).status).toBe(400);
    expect((await owner.post("/storage/change", { bucket: bucketId, key: "a.txt", to: "freeze" })).status).toBe(200);
    expect(fake.current("family-drive", "a.txt")!.storageClass).toBe("DEEP_ARCHIVE");
    expect((await new Client().post("/storage/change", { bucket: bucketId, key: "a.txt", to: "ready" })).status).toBe(401);
  });
});

describe("bringing files back", () => {
  it("requests a restore with the chosen speed and reports when it's ready", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old backups/laptop.tar", "x", "DEEP_ARCHIVE");
    await scan(owner, bucketId);

    const before = await owner.get(`/storage/restore?bucket=${bucketId}&key=Old backups/laptop.tar`);
    expect(before.data.state).toBe("archived");
    expect(before.data.speeds.map((s: { tier: string }) => s.tier)).toEqual(["Standard", "Bulk"]);

    const fast = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old backups/laptop.tar", tier: "Expedited" });
    expect(fast.status).toBe(400);
    expect(fast.data.error.message).toMatch(/Deep freeze/);
    expect((await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old backups/laptop.tar", tier: "Standard", days: 90 })).status).toBe(400);

    const started = Date.now();
    const r = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old backups/laptop.tar", tier: "Standard", days: 7 });
    expect(r.status).toBe(200);
    expect(r.data.requested).toBe(1);
    expect(r.data.readyBy).toBeGreaterThanOrEqual(started + 12 * 3600_000);
    expect(fake.restoreOf("family-drive", "Old backups/laptop.tar")).toMatchObject({ tier: "Standard", days: 7, ongoing: true });

    const again = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Old backups/laptop.tar", tier: "Standard", days: 7 });
    expect(again.data).toMatchObject({ requested: 0, already: 1 });

    const coming = await owner.get(`/storage/folder?bucket=${bucketId}&prefix=Old backups/`);
    expect(coming.data.restores).toEqual([expect.objectContaining({ name: "laptop.tar", state: "restoring", place: "freeze", days: 7 })]);
    expect(coming.data.canNotify).toBe(false);

    fake.finishRestore("family-drive", "Old backups/laptop.tar");
    const status = await owner.get(`/storage/restore?bucket=${bucketId}&key=Old backups/laptop.tar`);
    expect(status.data.state).toBe("restored");
    expect(status.data.expiresAt).toBeGreaterThan(Date.now() + 6 * DAY);
    const view = await owner.get(`/object?bucket=${bucketId}&key=Old backups/laptop.tar`);
    expect(view.data.restore).toBe("restored");
    expect(view.data.viewUrl).toBeTruthy();
  });

  it("lets a signed-in person ask for an email when it's back", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.tar", "x", "GLACIER");
    await scan(owner, bucketId);
    expect((await owner.post("/storage/notify", { bucket: bucketId, key: "a.tar" })).status).toBe(409);
    await owner.post("/storage/bring-back", { bucket: bucketId, key: "a.tar", tier: "Expedited" });
    expect((await owner.post("/storage/notify", { bucket: bucketId, key: "a.tar" })).status).toBe(200);
    expect(getDb().prepare("select notify_email from restore_requests").get()).toEqual({ notify_email: "ritika@example.com" });
  });

  it("brings back every archived file in a folder and refuses files that are ready", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Box/a", "x", "GLACIER");
    fake.put("family-drive", "Box/b", "x", "DEEP_ARCHIVE");
    fake.put("family-drive", "Box/c", "x");
    await scan(owner, bucketId);
    const r = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Box/", tier: "Expedited", days: 2 });
    expect(r.data.requested).toBe(2);
    expect(fake.restoreOf("family-drive", "Box/b")!.tier).toBe("Standard");
    const ready = await owner.post("/storage/bring-back", { bucket: bucketId, key: "Box/c", tier: "Standard" });
    expect(ready.status).toBe(409);
    const viewer = await tokenClient(owner, bucketId, "viewer");
    expect((await viewer.post("/storage/bring-back", { bucket: bucketId, key: "Box/a", tier: "Standard" })).status).toBe(403);
    const editor = await tokenClient(owner, bucketId, "editor");
    expect((await editor.post("/storage/bring-back", { bucket: bucketId, key: "Box/", tier: "Expedited" })).status).toBe(403);
  });
});

describe("locking until a date", () => {
  it("explains when the storage can't lock files", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "contract.pdf", "x");
    await scan(owner, bucketId);
    const s = await owner.get(`/storage/lock?bucket=${bucketId}&key=contract.pdf`);
    expect(s.data).toMatchObject({ available: false });
    expect(s.data.reason).toMatch(/wasn’t set up to allow locks/);
    const r = await owner.post("/storage/lock", { bucket: bucketId, key: "contract.pdf", until: Date.now() + 30 * DAY });
    expect(r.status).toBe(409);
    expect(r.data.error.code).toBe("lock_unavailable");
    expect(r.data.error.message).not.toMatch(/bucket|object/i);
  });

  it("locks a file, blocks changes and only allows longer locks", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.buckets.get("family-drive")!.objectLock = true;
    fake.put("family-drive", "Docs/contract.pdf", "x");
    await scan(owner, bucketId);
    const until = Date.now() + 365 * DAY;

    expect((await owner.post("/storage/lock", { bucket: bucketId, key: "Docs/contract.pdf", until: Date.now() - DAY })).status).toBe(400);
    expect((await owner.post("/storage/lock", { bucket: bucketId, key: "Docs/", until: Date.now() - DAY })).status).toBe(400);
    const editor = await tokenClient(owner, bucketId, "editor");
    expect((await editor.post("/storage/lock", { bucket: bucketId, key: "Docs/contract.pdf", until })).status).toBe(403);

    const r = await owner.post("/storage/lock", { bucket: bucketId, key: "Docs/contract.pdf", until });
    expect(r.status).toBe(200);
    expect(fake.current("family-drive", "Docs/contract.pdf")!.retention).toMatchObject({ mode: "COMPLIANCE" });

    const s = await owner.get(`/storage/lock?bucket=${bucketId}&key=Docs/contract.pdf`);
    expect(s.data).toMatchObject({ available: true, mode: "COMPLIANCE" });
    expect(Math.abs(s.data.until - until)).toBeLessThan(1000);

    const del = await owner.post("/files/delete", { bucket: bucketId, keys: ["Docs/contract.pdf"] });
    expect(del.status).toBe(409);
    expect(del.data.error.code).toBe("locked");
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Docs/"] })).status).toBe(409);
    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Docs/contract.pdf", name: "x.pdf" })).status).toBe(409);
    expect((await owner.post("/storage/change", { bucket: bucketId, key: "Docs/contract.pdf", to: "archive" })).status).toBe(409);
    expect(fake.current("family-drive", "Docs/contract.pdf")).not.toBeNull();
    const ask = await owner.post("/uploads/start", { bucket: bucketId, prefix: "Docs/", path: "contract.pdf", size: 1 });
    expect(ask.status).toBe(409);
    expect(ask.data.error.canReplace).toBe(false);
    const replace = await owner.post("/uploads/start", { bucket: bucketId, prefix: "Docs/", path: "contract.pdf", size: 1, onConflict: "replace" });
    expect(replace.status).toBe(409);
    expect(replace.data.error.code).toBe("locked");
    const edit = await owner.post("/edit/text", { bucket: bucketId, key: "Docs/contract.pdf", text: "changed", force: true });
    expect(edit.status).toBe(409);
    expect(edit.data.error.code).toBe("locked");

    const shorter = await owner.post("/storage/lock", { bucket: bucketId, key: "Docs/contract.pdf", until: until - 30 * DAY });
    expect(shorter.status).toBe(409);
    expect(shorter.data.error.code).toBe("lock_shorter");
    expect((await owner.post("/storage/lock", { bucket: bucketId, key: "Docs/contract.pdf", until: until + DAY })).status).toBe(200);

    const folder = await owner.get(`/storage/folder?bucket=${bucketId}&prefix=Docs/`);
    expect(folder.data.locks).toEqual([{ key: "Docs/contract.pdf", until: until + DAY }]);
  });
});

describe("speed estimates", () => {
  it("only offers speeds each place supports", () => {
    expect(speedsFor("GLACIER", 1024 ** 3).map((s) => s.tier)).toEqual(["Expedited", "Standard", "Bulk"]);
    expect(speedsFor("DEEP_ARCHIVE", 10 * 1024 ** 3).find((s) => s.tier === "Standard")).toMatchObject({ hours: 12, cost: 0.2 });
    expect(speedsFor("STANDARD", 1)).toEqual([]);
  });
});
