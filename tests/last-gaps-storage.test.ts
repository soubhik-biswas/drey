import { describe, expect, it, beforeEach, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { setS3Factory, type S3Port } from "@/lib/s3";
import { REGIONS } from "@/lib/buckets";
import { pricesFor } from "@/lib/cost";
import { flushEmails } from "@/lib/notification-mail";
import { sweepAbandonedUploads } from "@/lib/vault";
import { decodeHeader, decryptFile, encryptFile, encryptSelfDescribing, lockWithPassphrase, lockWithRecovery, recoverFile, sealMeta, setUpVault } from "@/client/vault-crypto";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...real,
    mailEnabled: () => true,
    sendMail: async (to: string, subject: string, text: string) => {
      mail.sent.push({ to, subject, text });
      return true;
    },
  };
});

let fake: FakeS3;

// The shared fake ignores Range, which reading a vault file's lock depends on.
function withRanges(f: FakeS3): S3Port {
  const base = f.port();
  return {
    presign: base.presign,
    send: async (command: { constructor: { name: string }; input: Record<string, any> }) => {
      if (command.constructor.name !== "GetObjectCommand") return base.send(command);
      const r = await base.send(command);
      const full = Buffer.from(await r.Body.transformToByteArray());
      const m = /^bytes=(\d+)-(\d+)$/.exec(command.input.Range ?? "");
      const body = m ? full.subarray(Number(m[1]), Number(m[2]) + 1) : full;
      return { ...r, ContentLength: body.length, Body: { transformToByteArray: async () => new Uint8Array(body), transformToString: async () => body.toString() } };
    },
  };
}

beforeEach(() => {
  ({ fake } = freshEnv());
  setS3Factory(() => withRanges(fake));
  mail.sent.length = 0;
});

const DAY = 86400_000;
const GB = 1024 ** 3;
const MB = 1024 ** 2;
const OWNER = "ritika@example.com";
const GUEST = "dev@example.com";

function setSize(bucketId: number, key: string, bytes: number) {
  getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(bytes, bucketId, key);
}

async function withGuest(role = "editor", opts: { versioning?: boolean } = {}) {
  const ctx = await setupOwner(fake, opts);
  for (let i = 0; i < 12; i++) fake.put("family-drive", `Wedding 2026/Reception/r-${String(i).padStart(2, "0")}.jpg`, "a");
  fake.put("family-drive", "Wedding 2026/loose.jpg", "a");
  fake.put("family-drive", "Wedding 2026/Old/laptop.tar", "x", "DEEP_ARCHIVE");
  fake.put("family-drive", "Wedding 2026/Old/notes.tar", "y", "GLACIER");
  fake.put("family-drive", "Private/tax.pdf", "b");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding 2026/", kind: "user", email: GUEST, role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" });
  mail.sent.length = 0;
  return { ...ctx, guest };
}

describe("prices for every region", () => {
  it("prices every region the picker offers from Amazon's list", async () => {
    for (const [id, place] of REGIONS) {
      const p = pricesFor(id);
      expect(p).toMatchObject({ region: id, place, fallback: false, estimatedFrom: {} });
      for (const v of Object.values(p.prices)) expect(v).toBeGreaterThan(0);
      expect(p.prices.INTELLIGENT_TIERING).toBe(p.prices.STANDARD);
      expect(p.prices.DEEP_ARCHIVE).toBeLessThan(p.prices.GLACIER);
      expect(p.prices.GLACIER).toBeLessThan(p.prices.STANDARD_IA);
    }
    expect(pricesFor("us-west-1").prices).toMatchObject({ STANDARD: 0.026, STANDARD_IA: 0.0144, GLACIER: 0.0045, DEEP_ARCHIVE: 0.002 });
    expect(pricesFor("ca-central-1").prices).toMatchObject({ STANDARD: 0.025, GLACIER: 0.00405, DEEP_ARCHIVE: 0.0018 });
    expect(pricesFor("sa-east-1").prices).toMatchObject({ STANDARD: 0.0405, GLACIER: 0.00765, DEEP_ARCHIVE: 0.0032 });
    expect(pricesFor("eu-west-2").prices).toMatchObject({ STANDARD: 0.024, GLACIER: 0.00405, DEEP_ARCHIVE: 0.0018 });
    const unknown = pricesFor("xx-nowhere-9");
    expect(unknown).toMatchObject({ region: "us-east-1", fallback: true });
    expect(unknown.estimatedFrom).toMatchObject({ STANDARD: "N. Virginia", GLACIER: "N. Virginia", DEEP_ARCHIVE: "N. Virginia" });
  });

  it("says which prices are estimated on the cost page and in the storage sheet", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.jpg", "x");
    fake.put("family-drive", "Old/b.tar", "x", "GLACIER");
    await scan(owner, bucketId);
    getDb().prepare("update buckets set region = 'ca-central-1' where id = ?").run(bucketId);
    let r = await owner.get("/cost");
    let rows = r.data.buckets[0].rows as { label: string; estimatedFrom: string | null }[];
    expect(rows.every((x) => x.estimatedFrom === null)).toBe(true);
    expect(r.data.prices.find((p: { region: string }) => p.region === "ca-central-1").estimatedFrom).toEqual({ ready: null, archive: null, freeze: null });
    let s = await owner.get(`/storage/summary?bucket=${bucketId}&key=Old/`);
    expect(s.data).toMatchObject({ pricedAs: "Canada", estimatedFrom: { ready: null, archive: null, freeze: null } });
    getDb().prepare("update buckets set region = 'xx-nowhere-9' where id = ?").run(bucketId);
    r = await owner.get("/cost");
    rows = r.data.buckets[0].rows as { label: string; estimatedFrom: string | null }[];
    expect(rows.find((x) => x.label === "Archive")?.estimatedFrom).toBe("N. Virginia");
    s = await owner.get(`/storage/summary?bucket=${bucketId}&key=Old/`);
    expect(s.data).toMatchObject({ pricedAs: "N. Virginia", estimatedFrom: { ready: "N. Virginia", archive: "N. Virginia", freeze: "N. Virginia" } });
  });
});

describe("the first files of a paused deletion go to Recently deleted", () => {
  it("deletes the first files straight away, pauses the rest, and the owner can bring them back", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ deleted: 10, recoverable: true, paused: { state: "waiting", files: 13, early: 10, owner: "Ritika Sen" } });
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-00.jpg")).toBeNull();
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-09.jpg")).toBeNull();
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-10.jpg")).not.toBeNull();
    expect(fake.current("family-drive", "Wedding 2026/loose.jpg")).not.toBeNull();
    const deleted = await owner.get(`/deleted?bucket=${bucketId}`);
    expect(deleted.data.items.filter((i: { key: string }) => i.key.startsWith("Wedding 2026/Reception/"))).toHaveLength(10);

    const again = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/loose.jpg", "Wedding 2026/Reception/"] });
    expect(again.data.paused.id).toBe(r.data.paused.id);
    const part = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    expect(part.status).toBe(409);
    expect(part.data.error.code).toBe("waiting_for_owner");
    expect((await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/r-11.jpg"] })).data.error.code).toBe("waiting_for_owner");
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-10.jpg")).not.toBeNull();

    const n = (await owner.get("/notifications")).data.notifications.find((x: { kind?: string }) => x.kind === "paused_delete");
    expect(n).toMatchObject({ files: 13, early: 10 });
    expect((await owner.get(`/paused-deletes/${r.data.paused.id}`)).data.item).toMatchObject({ early: 10, restored: null });

    const declined = await owner.post(`/paused-deletes/${r.data.paused.id}/decline`);
    expect(declined.status).toBe(200);
    expect(declined.data.item).toMatchObject({ state: "declined", restored: 10 });
    for (let i = 0; i < 12; i++) expect(fake.current("family-drive", `Wedding 2026/Reception/r-${String(i).padStart(2, "0")}.jpg`)).not.toBeNull();
    const listed = await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Wedding 2026/Reception/")}`);
    expect(listed.data.files).toHaveLength(12);
    const told = (await guest.get("/notifications")).data.notifications[0];
    expect(told).toMatchObject({ kind: "delete_declined", restored: 10 });

    await flushEmails(Date.now());
    const toOwner = mail.sent.filter((m) => m.to === OWNER);
    expect(toOwner.some((m) => m.text.includes("The first 10 went to Recently deleted"))).toBe(true);
    const toGuest = mail.sent.filter((m) => m.to === GUEST);
    expect(toGuest).toHaveLength(1);
    expect(toGuest[0].text).toContain("brought back the 10 files");
  });

  it("deletes the rest when the owner lets it continue", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    const ok = await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.data.item).toMatchObject({ state: "approved", deleted: 13 });
    expect(fake.liveKeys("family-drive").filter((k) => k.startsWith("Wedding 2026/Reception/") || k === "Wedding 2026/loose.jpg")).toEqual([]);
    expect((await guest.get("/notifications")).data.notifications[0]).toMatchObject({ kind: "delete_approved", files: 13 });
  });

  it("keeps stars on the first files when the owner says keep them, and drops them when the owner says go ahead", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const starred = "Wedding 2026/Reception/r-00.jpg";
    expect((await owner.post("/stars", { bucket: bucketId, key: starred })).status).toBe(200);
    const stars = () => (getDb().prepare("select count(*) as n from stars where bucket_id = ? and key = ?").get(bucketId, starred) as { n: number }).n;
    let r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    expect(r.data.paused.early).toBe(10);
    expect(stars()).toBe(1);
    await owner.post(`/paused-deletes/${r.data.paused.id}/decline`);
    expect(stars()).toBe(1);
    r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    await owner.post(`/paused-deletes/${r.data.paused.id}/approve`);
    expect(stars()).toBe(0);
  });

  it("records the files that did go when storage refuses some of the first files", async () => {
    const { owner, guest, bucketId } = await withGuest();
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const base = withRanges(fake);
    setS3Factory(() => ({
      presign: base.presign,
      send: async (command: { constructor: { name: string }; input: Record<string, any> }) => {
        if (command.constructor.name !== "DeleteObjectsCommand") return base.send(command);
        const [refused, ...rest] = command.input.Delete.Objects as { Key: string }[];
        const r = await base.send({ ...command, constructor: command.constructor, input: { ...command.input, Delete: { ...command.input.Delete, Objects: rest } } } as never);
        return { ...r, Errors: [{ Key: refused.Key, Code: "AccessDenied", Message: "Access Denied" }] };
      },
    }));
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/", "Wedding 2026/loose.jpg"] });
    expect(r.data.paused.early).toBe(9);
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-00.jpg")).not.toBeNull();
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-01.jpg")).toBeNull();
    const listed = await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Wedding 2026/Reception/")}`);
    expect(listed.data.files).toHaveLength(3);
    setS3Factory(() => withRanges(fake));
    const declined = await owner.post(`/paused-deletes/${r.data.paused.id}/decline`);
    expect(declined.data.item).toMatchObject({ state: "declined", restored: 9 });
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-01.jpg")).not.toBeNull();
  });

  it("keeps everything until the owner decides when the storage has no version history", async () => {
    const { owner, guest, bucketId } = await withGuest("editor", { versioning: false });
    await owner.patch("/protection", { guestDeleteFiles: 10 });
    const r = await guest.post("/files/delete", { bucket: bucketId, keys: ["Wedding 2026/Reception/"] });
    expect(r.data).toMatchObject({ deleted: 0, recoverable: false, paused: { early: 0 } });
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-00.jpg")).not.toBeNull();
    const declined = await owner.post(`/paused-deletes/${r.data.paused.id}/decline`);
    expect(declined.data.item).toMatchObject({ state: "declined", restored: 0 });
  });
});

describe("storage moves waiting for the owner's OK", () => {
  it("lets a guest ask to bring a file back, and the owner says yes", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    setSize(bucketId, "Wedding 2026/Old/laptop.tar", 10 * GB);
    const asked = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back", note: "  For the album  " });
    expect(asked.status).toBe(200);
    expect(asked.data.item).toMatchObject({ state: "waiting", kind: "bring_back", name: "laptop.tar", files: 1, actor: "Dev Sen", note: "For the album" });
    expect(asked.data.item.usd).toBeCloseTo(0.2, 2);
    const same = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" });
    expect(same.data.item.id).toBe(asked.data.item.id);

    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/loose.jpg", kind: "bring_back" })).data.error.code).toBe("not_archived");
    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/loose.jpg", kind: "change", place: "archive" })).status).toBe(403);
    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Private/tax.pdf", kind: "bring_back" })).status).toBe(403);
    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "teleport" })).status).toBe(400);
    expect((await owner.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" })).status).toBe(400);
    expect((await new Client().post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" })).status).toBe(401);

    const n = (await owner.get("/notifications")).data.notifications.find((x: { kind?: string }) => x.kind === "move_request");
    expect(n).toMatchObject({ requestId: asked.data.item.id, actor: "Dev Sen", name: "laptop.tar", moveKind: "bring_back" });
    const pending = await owner.get("/storage/pending");
    expect(pending.data.moves).toHaveLength(1);
    expect(pending.data.moves[0]).toMatchObject({ bucketName: "family-drive", state: "waiting" });
    expect((await owner.get("/storage/waiting")).data).toEqual({ deletes: 0, moves: 1, total: 1 });
    expect((await guest.get("/storage/waiting")).status).toBe(403);
    const mine = await guest.get(`/move-requests?bucket=${bucketId}&key=${encodeURIComponent("Wedding 2026/Old/laptop.tar")}&open=1`);
    expect(mine.data.items.map((i: { id: number }) => i.id)).toEqual([asked.data.item.id]);
    expect((await guest.post(`/move-requests/${asked.data.item.id}/approve`)).status).toBe(403);

    const ok = await owner.post(`/move-requests/${asked.data.item.id}/approve`, {});
    expect(ok.status).toBe(200);
    expect(ok.data.item).toMatchObject({ state: "approved", decidedBy: "Ritika Sen", result: { requested: 1 } });
    expect(fake.restoreOf("family-drive", "Wedding 2026/Old/laptop.tar")).toMatchObject({ tier: "Standard", days: 7 });
    expect((await owner.post(`/move-requests/${asked.data.item.id}/decline`)).status).toBe(409);
    expect((await owner.get("/storage/waiting")).data.total).toBe(0);
    const told = (await guest.get("/notifications")).data.notifications[0];
    expect(told).toMatchObject({ kind: "move_approved", name: "laptop.tar", moveKind: "bring_back" });
    expect(told.readyBy).toBeGreaterThan(Date.now());
    const notify = getDb().prepare("select notify_email from restore_requests where key = ?").get("Wedding 2026/Old/laptop.tar") as { notify_email: string };
    expect(notify.notify_email).toBe(GUEST);

    await flushEmails(Date.now());
    expect(mail.sent.some((m) => m.to === OWNER && m.text.includes("Dev Sen asks you to bring back “laptop.tar”"))).toBe(true);
    expect(mail.sent.some((m) => m.to === GUEST && m.text.includes("The owner is bringing back “laptop.tar”"))).toBe(true);
  });

  it("lets an editor ask to archive a folder, cancel, ask again, and hear the owner say no", async () => {
    const { owner, guest, bucketId } = await withGuest("editor");
    const asked = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Reception/", kind: "change", place: "archive" });
    expect(asked.status).toBe(200);
    expect(asked.data.item).toMatchObject({ kind: "change", place: "archive", folder: true, files: 12, name: "Reception" });
    expect(asked.data.item.usd).toBeLessThanOrEqual(0);
    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Reception/", kind: "change", place: "sideways" })).status).toBe(400);
    expect((await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Reception/", kind: "bring_back", note: "x".repeat(301) })).status).toBe(400);

    const cancelled = await guest.post(`/move-requests/${asked.data.item.id}/cancel`);
    expect(cancelled.data.item.state).toBe("cancelled");
    expect((await guest.post(`/move-requests/${asked.data.item.id}/cancel`)).status).toBe(409);

    const again = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Reception/", kind: "change", place: "archive" });
    expect(again.data.item.id).not.toBe(asked.data.item.id);
    const other = new Client();
    await setupOtherGuest(owner, bucketId, other);
    expect((await other.get(`/move-requests/${again.data.item.id}`)).status).toBe(404);
    expect((await other.post(`/move-requests/${again.data.item.id}/cancel`)).status).toBe(404);

    const no = await owner.post(`/move-requests/${again.data.item.id}/decline`);
    expect(no.data.item.state).toBe("declined");
    expect(fake.current("family-drive", "Wedding 2026/Reception/r-00.jpg")!.storageClass).toBe("STANDARD");
    expect((await guest.get("/notifications")).data.notifications[0]).toMatchObject({ kind: "move_declined", moveKind: "change", place: "archive" });
  });

  it("moves the files when the owner says yes to an archive request", async () => {
    const { owner, guest, bucketId } = await withGuest("editor");
    const asked = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/loose.jpg", kind: "change", place: "freeze" });
    const ok = await owner.post(`/move-requests/${asked.data.item.id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.data.item.result).toMatchObject({ changed: 1 });
    expect(fake.current("family-drive", "Wedding 2026/loose.jpg")!.storageClass).toBe("DEEP_ARCHIVE");
  });

  it("stops a guest who keeps asking and cancelling from flooding the owner", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    for (let i = 0; i < 50; i++) {
      const r = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" });
      expect(r.status).toBe(200);
      await guest.post(`/move-requests/${r.data.item.id}/cancel`);
    }
    const more = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" });
    expect(more.status).toBe(429);
    expect(more.data.error.code).toBe("too_many_requests");
    const asks = (await owner.get("/notifications")).data.notifications.filter((x: { kind?: string }) => x.kind === "move_request");
    expect(asks.length).toBeLessThanOrEqual(50);
  });
});

async function setupOtherGuest(owner: Client, bucketId: number, client: Client) {
  const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "ananya@example.com", role: "editor", endsAt: Date.now() + 10 * DAY });
  await client.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
}

describe("emails for guard notifications", () => {
  it("tells the owner once a month when a link's big downloads are paused", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/big.mov", "a");
    await scan(owner, bucketId);
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    const visitor = new Client({ "x-drey-link": s.data.url.split("/l/")[1] });
    setSize(bucketId, "Wedding/big.mov", 2 * GB);
    await owner.patch("/protection", { budgetUsd: 0.01, pauseLinkDownloads: true, pauseLinkGb: 1 });
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`)).status).toBe(403);
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/big.mov`)).status).toBe(403);
    const list = (await owner.get("/notifications")).data.notifications.filter((n: { kind?: string }) => n.kind === "link_paused");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ targetName: "Wedding", limitGb: 1 });
    await flushEmails(Date.now());
    expect(mail.sent.filter((m) => m.to === OWNER && m.text.includes("Downloads over 1 GB from your link to “Wedding”"))).toHaveLength(1);
  });

  it("stops a guest's emails when they turn the notice off", async () => {
    const { owner, guest, bucketId } = await withGuest("viewer");
    await guest.patch("/notifications/preferences", { type: "guard", inApp: false });
    const asked = await guest.post("/move-requests", { bucket: bucketId, key: "Wedding 2026/Old/laptop.tar", kind: "bring_back" });
    await owner.post(`/move-requests/${asked.data.item.id}/decline`);
    await flushEmails(Date.now());
    expect(mail.sent.filter((m) => m.to === GUEST)).toHaveLength(0);
    expect((await guest.get("/notifications/preferences")).data.email).toBeNull();
  });
});

const FAST = 100_000;
const PASS = "a long and quiet passphrase";

describe("vault upgrades", () => {
  async function makeVault(owner: Client, bucketId: number) {
    const setup = await setUpVault(PASS, FAST);
    const r = await owner.post("/vaults", { bucket: bucketId, name: "Papers", passphrase: setup.passphrase, recovery: setup.recovery });
    expect(r.status).toBe(200);
    return { id: r.data.vault.id as number, setup };
  }

  async function addOldFile(owner: Client, id: number, key: CryptoKey, body: Uint8Array) {
    const meta = await sealMeta(key, { name: "passport.txt", type: "text/plain" });
    const enc = await encryptFile(key, new Blob([new Uint8Array(body)]), { chunkSize: 64 * 1024 });
    const start = await owner.post(`/vaults/${id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: body.length });
    const row = getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string };
    fake.put("family-drive", row.key, Buffer.from(await enc.body.arrayBuffer()));
    const done = await owner.post(`/vaults/${id}/files/${start.data.file.id}/complete`, {});
    expect(done.data.file.format).toBe(1);
    return { file: done.data.file, s3Key: row.key };
  }

  async function upgrade(owner: Client, id: number, key: CryptoKey, recovery: { salt: string; wrappedKey: string }, file: { id: string; meta: string; wrappedKey: string; chunkSize: number; size: number }, oldKey: string) {
    const plain = await decryptFile(key, { ...file, format: 1 }, new Uint8Array(fake.current("family-drive", oldKey)!.body));
    const enc = await encryptSelfDescribing(key, plain, { chunkSize: 64 * 1024, recovery, meta: file.meta });
    const start = await owner.post(`/vaults/${id}/files/${file.id}/upgrade`, { wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, headerSize: enc.headerSize, format: enc.format });
    expect(start.status).toBe(200);
    expect(start.data.upload.mode).toBe("single");
    const row = getDb().prepare("select key from vault_upgrades where file_id = ?").get(file.id) as { key: string };
    return { enc, newKey: row.key };
  }

  it("re-encrypts an older file into the self-describing format so the recovery kit alone opens it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const body = new Uint8Array(150_000).map((_, i) => (i * 7) % 251);
    const { file, s3Key } = await addOldFile(owner, id, setup.vaultKey, body);
    expect((await owner.get(`/vaults/${id}/upgrade`)).data).toMatchObject({ reencrypt: 1, restamp: 0, total: 1 });
    expect((await owner.post(`/vaults/${id}/files/${file.id}/restamp`)).data.error.code).toBe("vault_needs_upgrade");

    const first = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    const resumed = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    expect(resumed.newKey).not.toBe(first.newKey);
    expect(getDb().prepare("select count(*) as n from vault_upgrades").get()).toEqual({ n: 1 });

    fake.put("family-drive", resumed.newKey, Buffer.from("too short"));
    const damaged = await owner.post(`/vaults/${id}/files/${file.id}/upgrade/complete`, {});
    expect(damaged.data.error.code).toBe("vault_upgrade_damaged");
    expect(fake.current("family-drive", resumed.newKey)).toBeNull();
    expect(fake.current("family-drive", s3Key)).not.toBeNull();

    const again = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    fake.put("family-drive", again.newKey, Buffer.from(await again.enc.body.arrayBuffer()));
    const done = await owner.post(`/vaults/${id}/files/${file.id}/upgrade/complete`, {});
    expect(done.status).toBe(200);
    expect(done.data.file).toMatchObject({ id: file.id, format: 2, headerSize: again.enc.headerSize, wrappedKey: again.enc.wrappedKey });
    expect(fake.current("family-drive", s3Key)).toBeNull();
    expect((await owner.get(`/vaults/${id}/upgrade`)).data.total).toBe(0);
    expect((await owner.post(`/vaults/${id}/files/${file.id}/upgrade`, { wrappedKey: again.enc.wrappedKey, chunkSize: 65536, headerSize: 100 })).data.error.code).toBe("vault_already_upgraded");

    const stored = new Blob([new Uint8Array(fake.current("family-drive", again.newKey)!.body)]);
    const recovered = await recoverFile(stored, setup.code);
    expect(recovered.name).toBe("passport.txt");
    expect(new Uint8Array(await recovered.blob.arrayBuffer())).toEqual(body);
    const listed = (await owner.get(`/vaults/${id}/files`)).data.files[0];
    const viaDrey = await decryptFile(setup.vaultKey, listed, new Uint8Array(fake.current("family-drive", again.newKey)!.body));
    expect(new Uint8Array(await viaDrey.arrayBuffer())).toEqual(body);
  });

  it("keeps files current when the passphrase changes, and moves them to a new recovery kit", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const body = new Uint8Array(90_000).map((_, i) => i % 199);
    const meta = await sealMeta(setup.vaultKey, { name: "deed.txt", type: "text/plain" });
    const enc = await encryptSelfDescribing(setup.vaultKey, new Blob([body]), { chunkSize: 64 * 1024, recovery: setup.recovery, meta });
    const start = await owner.post(`/vaults/${id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: body.length, format: enc.format, headerSize: enc.headerSize });
    const oldKey = (getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string }).key;
    fake.put("family-drive", oldKey, Buffer.from(await enc.body.arrayBuffer()));
    await owner.post(`/vaults/${id}/files/${start.data.file.id}/complete`, {});
    expect((await owner.get(`/vaults/${id}/upgrade`)).data.total).toBe(0);

    const lock = await lockWithPassphrase(setup.vaultKey, "a different long passphrase", FAST);
    expect((await owner.post(`/vaults/${id}/passphrase`, lock)).status).toBe(200);
    expect((await owner.get(`/vaults/${id}/upgrade`)).data.total).toBe(0);

    const kit = await lockWithRecovery(setup.vaultKey);
    const made = await owner.post(`/vaults/${id}/recovery`, kit.lock);
    expect(made.status).toBe(200);
    expect((await owner.get(`/vaults/${id}/upgrade`)).data).toMatchObject({ reencrypt: 0, restamp: 1 });
    const file = (await owner.get(`/vaults/${id}/files`)).data.files[0];
    expect(file.kitMadeAt).toBeLessThan(made.data.vault.recoveryMadeAt);

    const r = await owner.post(`/vaults/${id}/files/${file.id}/restamp`);
    expect(r.status).toBe(200);
    expect((await owner.get(`/vaults/${id}/upgrade`)).data.total).toBe(0);
    const newKey = (getDb().prepare("select key from vault_files where id = ?").get(file.id) as { key: string }).key;
    expect(newKey).not.toBe(oldKey);
    expect(fake.current("family-drive", oldKey)).toBeNull();
    const stored = new Uint8Array(fake.current("family-drive", newKey)!.body);
    expect(decodeHeader(stored).recovery).toEqual(kit.lock);
    const recovered = await recoverFile(new Blob([stored]), kit.code);
    expect(new Uint8Array(await recovered.blob.arrayBuffer())).toEqual(body);
    await expect(recoverFile(new Blob([stored]), setup.code)).rejects.toThrow();
    expect((await owner.post(`/vaults/${id}/files/${file.id}/restamp`)).status).toBe(200);
  });

  it("updates a large file's lock inside storage without sending it through the browser", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const size = 33 * MB;
    const body = new Uint8Array(size).map((_, i) => i % 241);
    const meta = await sealMeta(setup.vaultKey, { name: "video.mov", type: "video/quicktime" });
    const enc = await encryptSelfDescribing(setup.vaultKey, new Blob([body]), { recovery: setup.recovery, meta });
    const start = await owner.post(`/vaults/${id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size, format: enc.format, headerSize: enc.headerSize });
    const oldKey = (getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string }).key;
    const cipher = Buffer.from(await enc.body.arrayBuffer());
    fake.put("family-drive", oldKey, cipher);
    getDb().prepare("update vault_files set state = 'ready', upload_id = null where id = ?").run(start.data.file.id);
    const kit = await lockWithRecovery(setup.vaultKey);
    await owner.post(`/vaults/${id}/recovery`, kit.lock);
    const before = fake.calls.length;
    const r = await owner.post(`/vaults/${id}/files/${start.data.file.id}/restamp`);
    expect(r.status).toBe(200);
    expect(fake.calls.slice(before)).toContain("UploadPartCopy");
    const newKey = (getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string }).key;
    const stored = fake.current("family-drive", newKey)!.body;
    expect(stored.subarray(r.data.file.headerSize)).toEqual(cipher.subarray(enc.headerSize));
    const recovered = await recoverFile(new Blob([new Uint8Array(stored)]), kit.code);
    expect(recovered.blob.size).toBe(size);
  }, 30_000);

  it("removes a half-finished update with its file and refuses other people", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const { file, s3Key } = await addOldFile(owner, id, setup.vaultKey, new Uint8Array(1000));
    const { newKey } = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    fake.put("family-drive", newKey, Buffer.from("partial"));
    expect((await new Client().post(`/vaults/${id}/files/${file.id}/upgrade/abort`)).status).toBe(401);
    expect((await owner.del(`/vaults/${id}/files/${file.id}`)).status).toBe(200);
    expect(fake.current("family-drive", newKey)).toBeNull();
    expect(getDb().prepare("select count(*) as n from vault_upgrades").get()).toEqual({ n: 0 });
  });

  it("never removes the copy a file points at when cleaning up an update", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const { file, s3Key } = await addOldFile(owner, id, setup.vaultKey, new Uint8Array(1000));
    await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    getDb().prepare("update vault_upgrades set key = ?, created_at = 0 where file_id = ?").run(s3Key, file.id);
    await sweepAbandonedUploads();
    expect(getDb().prepare("select count(*) as n from vault_upgrades").get()).toEqual({ n: 0 });
    expect(fake.current("family-drive", s3Key)).not.toBeNull();
    expect((await owner.get(`/vaults/${id}/files`)).data.files[0]).toMatchObject({ id: file.id, format: 1 });
  });

  it("keeps the original when the update was started over before it finished", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const body = new Uint8Array(5000).map((_, i) => i % 13);
    const { file, s3Key } = await addOldFile(owner, id, setup.vaultKey, body);
    const first = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    fake.put("family-drive", first.newKey, Buffer.from(await first.enc.body.arrayBuffer()));
    const second = await upgrade(owner, id, setup.vaultKey, setup.recovery, file, s3Key);
    expect(fake.current("family-drive", first.newKey)).toBeNull();
    const done = await owner.post(`/vaults/${id}/files/${file.id}/upgrade/complete`, {});
    expect(done.data.error.code).toBe("vault_upgrade_damaged");
    expect(fake.current("family-drive", second.newKey)).toBeNull();
    const kept = (await owner.get(`/vaults/${id}/files`)).data.files[0];
    expect(kept).toMatchObject({ format: 1 });
    const plain = await decryptFile(setup.vaultKey, kept, new Uint8Array(fake.current("family-drive", s3Key)!.body));
    expect(new Uint8Array(await plain.arrayBuffer())).toEqual(body);
  });
});
