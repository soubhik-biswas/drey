import { describe, expect, it, beforeEach } from "vitest";
import { webcrypto } from "node:crypto";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import {
  cipherSize,
  decryptFile,
  encryptFile,
  formatRecoveryCode,
  lockWithPassphrase,
  normalizeRecoveryCode,
  openMeta,
  recoveryCodeLines,
  RecoveryCodeError,
  sealMeta,
  setUpVault,
  unlockWithPassphrase,
  unlockWithRecovery,
  WrongSecretError,
} from "@/client/vault-crypto";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const FAST = 100_000;
const PASS = "a long and quiet passphrase";
const SECRET = "Passport number Z1234567, the plaintext nobody else may see";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

async function makeVault(owner: Client, bucketId: number, name = "Papers") {
  const setup = await setUpVault(PASS, FAST);
  const r = await owner.post("/vaults", { bucket: bucketId, name, passphrase: setup.passphrase, recovery: setup.recovery });
  expect(r.status).toBe(200);
  return { id: r.data.vault.id as number, setup, vault: r.data.vault };
}

async function addFile(owner: Client, vaultId: number, key: CryptoKey, name: string, body: Uint8Array<ArrayBuffer>, chunkSize = 64 * 1024) {
  const sealedName = await sealMeta(key, { name, type: "text/plain" });
  const encrypted = await encryptFile(key, new Blob([body]), { chunkSize });
  const start = await owner.post(`/vaults/${vaultId}/files`, { meta: sealedName, wrappedKey: encrypted.wrappedKey, chunkSize, size: body.length });
  expect(start.status).toBe(200);
  const s3Key = getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string };
  const cipher = Buffer.from(await encrypted.body.arrayBuffer());
  return { start, s3Key: s3Key.key, cipher };
}

describe("vault crypto", () => {
  it("round-trips the wrapped vault key with the passphrase and the recovery code", async () => {
    const setup = await setUpVault(PASS, FAST);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", setup.vaultKey));
    const byPass = await unlockWithPassphrase(setup.passphrase, PASS);
    expect(new Uint8Array(await crypto.subtle.exportKey("raw", byPass))).toEqual(raw);
    const byCode = await unlockWithRecovery(setup.recovery, setup.code.toLowerCase().replace(/-/g, " "));
    expect(new Uint8Array(await crypto.subtle.exportKey("raw", byCode))).toEqual(raw);
    await expect(unlockWithPassphrase(setup.passphrase, PASS + "!")).rejects.toBeInstanceOf(WrongSecretError);
    const rekeyed = await lockWithPassphrase(byCode, "a brand new passphrase", FAST);
    const again = await unlockWithPassphrase(rekeyed, "a brand new passphrase");
    expect(new Uint8Array(await crypto.subtle.exportKey("raw", again))).toEqual(raw);
  });

  it("formats and checks recovery codes", async () => {
    const { code } = await setUpVault(PASS, FAST);
    expect(code).toMatch(/^VLT1(-[0-9A-HJKMNP-TV-Z]{4}){11}$/);
    expect(recoveryCodeLines(code)).toHaveLength(3);
    expect(formatRecoveryCode(code.replace(/-/g, ""))).toBe(code);
    expect(() => normalizeRecoveryCode("VLT1-ABCD")).toThrow(RecoveryCodeError);
    expect(normalizeRecoveryCode(code.replace(/0/g, "o"))).toBe(code.replace(/-/g, ""));
  });

  it("encrypts files in chunks and refuses tampered or cut-off data", async () => {
    const setup = await setUpVault(PASS, FAST);
    const body = new Uint8Array(200_000).map((_, i) => i % 251);
    const enc = await encryptFile(setup.vaultKey, new Blob([body]), { chunkSize: 64 * 1024 });
    const cipher = new Uint8Array(await enc.body.arrayBuffer());
    expect(cipher.length).toBe(cipherSize(body.length, 64 * 1024));
    const info = { wrappedKey: enc.wrappedKey, chunkSize: 64 * 1024, size: body.length };
    const stream = new Blob([cipher]).stream();
    const plain = await decryptFile(setup.vaultKey, info, stream);
    expect(new Uint8Array(await plain.arrayBuffer())).toEqual(body);
    const bad = cipher.slice();
    bad[70_000] ^= 1;
    await expect(decryptFile(setup.vaultKey, info, bad)).rejects.toThrow(/damaged/);
    await expect(decryptFile(setup.vaultKey, info, cipher.slice(0, 64 * 1024 + 16))).rejects.toThrow(/shorter/);
    const empty = await encryptFile(setup.vaultKey, new Blob([]), { chunkSize: 64 * 1024 });
    const back = await decryptFile(setup.vaultKey, { wrappedKey: empty.wrappedKey, chunkSize: 64 * 1024, size: 0 }, await empty.body.arrayBuffer());
    expect(back.size).toBe(0);
    const meta = await sealMeta(setup.vaultKey, { name: "passport.pdf", type: "application/pdf" });
    expect(meta).not.toContain("passport");
    expect(await openMeta(setup.vaultKey, meta)).toEqual({ name: "passport.pdf", type: "application/pdf" });
  });
});

describe("vault api", () => {
  it("stores only wrapped locks and ciphertext, never the passphrase, names or file contents", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const body = new TextEncoder().encode(SECRET.repeat(5000));
    const { start, s3Key, cipher } = await addFile(owner, id, setup.vaultKey, "passport-scan.txt", body);
    expect(start.data.upload.mode).toBe("single");
    expect(s3Key.startsWith(".drey/vault/")).toBe(true);
    fake.put("family-drive", s3Key, cipher);
    const done = await owner.post(`/vaults/${id}/files/${start.data.file.id}/complete`, {});
    expect(done.status).toBe(200);

    const stored = fake.current("family-drive", s3Key)!.body;
    expect(stored.includes(Buffer.from("Passport number"))).toBe(false);
    const dump = JSON.stringify([
      getDb().prepare("select * from vaults").all(),
      getDb().prepare("select * from vault_files").all(),
      getDb().prepare("select * from activity").all(),
    ]);
    expect(dump).not.toContain(PASS);
    expect(dump).not.toContain("passport-scan");
    expect(dump).not.toContain("Passport number");
    expect(dump).not.toContain(setup.code.replace(/-/g, ""));

    const detail = await owner.get(`/vaults/${id}`);
    expect(detail.data.vault).toMatchObject({ name: "Papers", files: 1, bytes: body.length, storage: { id: bucketId, name: "family-drive" } });
    const key = await unlockWithPassphrase(detail.data.vault.locks, PASS);
    const list = await owner.get(`/vaults/${id}/files`);
    expect(list.data.files).toHaveLength(1);
    const f = list.data.files[0];
    expect((await openMeta(key, f.meta)).name).toBe("passport-scan.txt");
    const url = await owner.get(`/vaults/${id}/files/${f.id}/url`);
    expect(url.data.url).toContain("GetObject");
    const plain = await decryptFile(key, f, new Uint8Array(stored));
    expect(new TextDecoder().decode(await plain.arrayBuffer())).toBe(SECRET.repeat(5000));
  });

  it("keeps vault files out of the library, search and sharing", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Notes/a.txt", "hello");
    const { id, setup } = await makeVault(owner, bucketId);
    const { start, s3Key, cipher } = await addFile(owner, id, setup.vaultKey, "will.txt", new Uint8Array([1, 2, 3]));
    fake.put("family-drive", s3Key, cipher);
    await owner.post(`/vaults/${id}/files/${start.data.file.id}/complete`, {});
    await scan(owner, bucketId);
    const root = await owner.get(`/list?bucket=${bucketId}&prefix=`);
    expect(JSON.stringify(root.data)).not.toContain(".drey");
    const link = await owner.post("/shares", { bucket: bucketId, target: s3Key, kind: "link", role: "viewer", endsAt: Date.now() + 86400_000 });
    expect(link.status).toBeGreaterThanOrEqual(400);
    const all = await owner.post("/shares", { bucket: bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + 86400_000 });
    const token = all.data.url.split("/l/")[1];
    const visitor = new Client({ "x-drey-link": token });
    expect((await visitor.get(`/object?bucket=${bucketId}&key=Notes/a.txt`)).status).toBe(200);
    expect((await visitor.get(`/object?bucket=${bucketId}&key=${encodeURIComponent(s3Key)}`)).status).toBe(403);
    expect((await visitor.get(`/vaults/${id}`)).status).toBe(403);
  });

  it("is owner only and validates what it stores", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id } = await makeVault(owner, bucketId);
    expect((await new Client().get("/vaults")).status).toBe(401);
    const bad = await owner.post("/vaults", { bucket: bucketId, name: "Other", passphrase: { salt: "x", iterations: 5, wrappedKey: "<script>" }, recovery: {} });
    expect(bad.status).toBe(400);
    const setup = await setUpVault(PASS, FAST);
    const dupe = await owner.post("/vaults", { bucket: bucketId, name: "papers", passphrase: setup.passphrase, recovery: setup.recovery });
    expect(dupe.status).toBe(409);
    const tooBig = await owner.post(`/vaults/${id}/files`, { meta: "a".repeat(40), wrappedKey: "b".repeat(80), chunkSize: 65536, size: 3 * 1024 ** 3 });
    expect(tooBig.status).toBe(400);
    expect((await owner.get(`/vaults/999/files`)).status).toBe(404);
  });

  it("rejects an upload whose size doesn't match, uses parts for big files, and deletes everything", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const a = await addFile(owner, id, setup.vaultKey, "a.txt", new Uint8Array(10));
    fake.put("family-drive", a.s3Key, a.cipher.subarray(0, 5));
    const broken = await owner.post(`/vaults/${id}/files/${a.start.data.file.id}/complete`, {});
    expect(broken.status).toBe(400);
    expect(fake.current("family-drive", a.s3Key)).toBeNull();

    const big = await owner.post(`/vaults/${id}/files`, { meta: "a".repeat(40), wrappedKey: "b".repeat(80), chunkSize: 4 * 1024 ** 2, size: 40 * 1024 ** 2 });
    expect(big.data.upload).toMatchObject({ mode: "multipart", partCount: 3 });
    const signed = await owner.post(`/vaults/${id}/files/${big.data.file.id}/sign`, { parts: [1, 2, 3] });
    expect(Object.keys(signed.data.urls)).toHaveLength(3);
    expect((await owner.post(`/vaults/${id}/files/${big.data.file.id}/abort`, {})).status).toBe(200);

    const b = await addFile(owner, id, setup.vaultKey, "b.txt", new Uint8Array(10));
    fake.put("family-drive", b.s3Key, b.cipher);
    await owner.post(`/vaults/${id}/files/${b.start.data.file.id}/complete`, {});
    fake.put("family-drive", b.s3Key, b.cipher);
    const kit = await owner.post(`/vaults/${id}/recovery/saved`, {});
    expect(kit.data.vault.recoverySavedAt).toBeGreaterThan(0);
    const del = await owner.del(`/vaults/${id}`);
    expect(del.data.removed).toBe(1);
    expect(fake.liveKeys("family-drive").filter((k) => k.startsWith(".drey/vault/"))).toEqual([]);
    const versions = await fake.handle("ListObjectVersions", { Bucket: "family-drive", Prefix: ".drey/vault/" });
    expect(versions.Versions).toEqual([]);
    expect((await owner.get("/vaults")).data.vaults).toEqual([]);
  });

  it("changes the passphrase and the recovery kit without touching the files", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const next = await lockWithPassphrase(setup.vaultKey, "another passphrase here", FAST);
    const r = await owner.post(`/vaults/${id}/passphrase`, next);
    expect(r.status).toBe(200);
    await expect(unlockWithPassphrase(r.data.vault.locks, PASS)).rejects.toBeInstanceOf(WrongSecretError);
    await unlockWithPassphrase(r.data.vault.locks, "another passphrase here");
    await owner.post(`/vaults/${id}/recovery/saved`, {});
    const fresh = await setUpVault(PASS, FAST);
    const rk = await owner.post(`/vaults/${id}/recovery`, fresh.recovery);
    expect(rk.data.vault.recoverySavedAt).toBeNull();
    await expect(unlockWithRecovery(rk.data.vault.locks.recovery, setup.code)).rejects.toBeInstanceOf(WrongSecretError);
    const acts = await owner.get("/activity?action=vault.");
    expect(acts.data.items.map((i: { action: string }) => i.action)).toEqual(["vault.recovery", "vault.passphrase", "vault.create"]);
  });

  it("refuses API tokens, keeps storage connected while a vault lives there, and clears stale uploads", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id } = await makeVault(owner, bucketId);
    const t = await owner.post("/tokens", { name: "script", role: "editor", bucket: bucketId, prefix: "" });
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    expect((await script.get("/vaults")).status).toBe(403);
    expect((await script.get(`/vaults/${id}`)).status).toBe(403);

    const off = await owner.del(`/buckets/${bucketId}`, { confirm: "family-drive" });
    expect(off.status).toBe(409);
    expect(off.data.error.code).toBe("vault_in_storage");
    expect((await owner.get(`/vaults/${id}`)).status).toBe(200);

    const big = await owner.post(`/vaults/${id}/files`, { meta: "a".repeat(40), wrappedKey: "b".repeat(80), chunkSize: 4 * 1024 ** 2, size: 40 * 1024 ** 2 });
    getDb().prepare("update vault_files set created_at = ? where id = ?").run(Date.now() - 2 * 24 * 3600_000, big.data.file.id);
    await owner.post(`/vaults/${id}/files`, { meta: "a".repeat(40), wrappedKey: "b".repeat(80), chunkSize: 65536, size: 10 });
    expect(getDb().prepare("select 1 from vault_files where id = ?").get(big.data.file.id)).toBeUndefined();

    await owner.del(`/vaults/${id}`);
    expect((await owner.del(`/buckets/${bucketId}`, { confirm: "family-drive" })).status).toBe(200);
  });

  it("forgives a mistyped code prefix", () => {
    const code = formatRecoveryCode(normalizeRecoveryCode("VLT1" + "A".repeat(44)));
    expect(normalizeRecoveryCode(code.replace(/^VLT1/, "vltl"))).toBe(normalizeRecoveryCode(code));
  });
});
