import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { setS3Factory, type S3Port } from "@/lib/s3";
import { getDb } from "@/lib/db";
import type { ZipEntry } from "@/lib/zip";
import { planUnpack, unpackDone, UNPACK_MAX_FILES } from "@/lib/zip-unpack";
import { nextNight, runDueUpdate, updateFinished } from "@/lib/updater";
import { sourceUrl } from "@/lib/about";
import { STALE_UPLOAD_MS, sweepAbandonedUploads } from "@/lib/vault";
import { decodeHeader, decryptFile, encryptSelfDescribing, openMeta, recoverFile, sealMeta, setUpVault } from "@/client/vault-crypto";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const B = "family-drive";
const DAY = 86400_000;
let fake: FakeS3;

// The shared fake ignores Range, which zip reading depends on.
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
      return {
        ...r,
        ContentLength: body.length,
        Body: {
          transformToByteArray: async () => new Uint8Array(body),
          transformToString: async () => body.toString(),
          transformToWebStream: () => new Blob([new Uint8Array(body)]).stream(),
        },
      };
    },
  };
}

beforeEach(() => {
  ({ fake } = freshEnv());
  setS3Factory(() => withRanges(fake));
});

afterEach(() => {
  delete process.env.DREY_UPDATE_COMMAND;
  delete process.env.DREY_UNPACK_MAX_GB;
  delete process.env.DREY_VAULT_LOCK_FETCHES;
});

function exportZip(extra: Record<string, string> = {}) {
  const files: Record<string, [Uint8Array, { level?: 0 | 6 | 9 }]> = {
    "Wedding 2026/Haldi/notes.txt": [strToU8("haldi ".repeat(500)), { level: 9 }],
    "Wedding 2026/list.csv": [strToU8("name,table\nDev,4\n"), { level: 0 }],
    "Wedding 2026/Empty/": [new Uint8Array(0), {}],
    "README.txt": [strToU8("Read me first"), { level: 6 }],
    "__MACOSX/._README.txt": [strToU8("resource fork"), { level: 0 }],
  };
  for (const [k, v] of Object.entries(extra)) files[k] = [strToU8(v), { level: 6 }];
  return Buffer.from(zipSync(files));
}

async function unpack(c: Client, body: Record<string, unknown>) {
  const r = await c.post("/zip/unpack", body);
  if (r.status === 200) await unpackDone(r.data.job.id);
  return r;
}

async function guestWith(owner: Client, bucketId: number, target: string, role: "viewer" | "uploader" | "editor") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: "arnab@example.com", role, endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Arnab Banerjee", password: "long-enough-pass" });
  return guest;
}

describe("unpacking a zip into a folder", () => {
  it("suggests a new folder, streams every entry to storage and reports progress", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Downloads/export.zip", exportZip());
    await scan(owner, bucketId);
    const plan = await owner.get(`/zip/unpack/plan?bucket=${bucketId}&key=Downloads/export.zip`);
    expect(plan.status).toBe(200);
    expect(plan.data).toMatchObject({ dest: "Downloads/export/", suggested: true, files: 3, clashes: 0, skipped: 1, can: { upload: true, replace: true } });
    expect(plan.data.skippedReasons).toEqual({ system: 1 });

    const r = await unpack(owner, { bucket: bucketId, key: "Downloads/export.zip", dest: plan.data.dest });
    expect(r.status).toBe(200);
    const job = (await owner.get(`/zip/unpack/${r.data.job.id}`)).data.job;
    expect(job).toMatchObject({ state: "done", totalFiles: 3, doneFiles: 3, skipped: 1, renamed: 0, current: null });
    expect(job.doneBytes).toBe(job.totalBytes);
    expect(fake.current(B, "Downloads/export/Wedding 2026/Haldi/notes.txt")!.body.toString()).toBe("haldi ".repeat(500));
    expect(fake.current(B, "Downloads/export/Wedding 2026/list.csv")!.body.toString()).toBe("name,table\nDev,4\n");
    expect(fake.current(B, "Downloads/export/Wedding 2026/Empty/")).not.toBeNull();
    expect(fake.current(B, "Downloads/export/__MACOSX/._README.txt")).toBeNull();
    const row = getDb().prepare("select uploaded_by from objects where bucket_id = ? and key = ?").get(bucketId, "Downloads/export/README.txt") as { uploaded_by: string };
    expect(row.uploaded_by).toBe("Ritika Sen");
    const logged = getDb().prepare("select key, detail from activity where action = 'zip.unpack'").get() as { key: string; detail: string };
    expect(logged.key).toBe("Downloads/export.zip");
    expect(JSON.parse(logged.detail)).toMatchObject({ dest: "Downloads/export/", files: 3 });

    const again = await owner.get(`/zip/unpack/plan?bucket=${bucketId}&key=Downloads/export.zip`);
    expect(again.data.dest).toBe("Downloads/export (1)/");
    expect(again.data.job).toMatchObject({ id: r.data.job.id, state: "done" });
    const same = await owner.get(`/zip/unpack/plan?bucket=${bucketId}&key=Downloads/export.zip&dest=${encodeURIComponent("Downloads/export/")}`);
    expect(same.data).toMatchObject({ suggested: false, clashes: 3 });
  });

  it("keeps both, skips or replaces files that are already there", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "export.zip", exportZip());
    fake.put(B, "Out/README.txt", "older readme");
    await scan(owner, bucketId);

    const skip = await unpack(owner, { bucket: bucketId, key: "export.zip", dest: "Out/", onClash: "skip" });
    const skipped = (await owner.get(`/zip/unpack/${skip.data.job.id}`)).data.job;
    expect(skipped).toMatchObject({ state: "done", doneFiles: 2, skipped: 2 });
    expect(skipped.skippedList).toContainEqual({ path: "README.txt", reason: "exists" });
    expect(fake.current(B, "Out/README.txt")!.body.toString()).toBe("older readme");

    const both = await unpack(owner, { bucket: bucketId, key: "export.zip", dest: "Out/", onClash: "keepBoth" });
    expect((await owner.get(`/zip/unpack/${both.data.job.id}`)).data.job).toMatchObject({ state: "done", doneFiles: 3, renamed: 3 });
    expect(fake.current(B, "Out/README (1).txt")!.body.toString()).toBe("Read me first");
    expect(fake.current(B, "Out/Wedding 2026/list (1).csv")).not.toBeNull();

    const replace = await unpack(owner, { bucket: bucketId, key: "export.zip", dest: "Out/", onClash: "replace" });
    expect((await owner.get(`/zip/unpack/${replace.data.job.id}`)).data.job).toMatchObject({ state: "done", doneFiles: 3, renamed: 0 });
    expect(fake.current(B, "Out/README.txt")!.body.toString()).toBe("Read me first");
    expect((await owner.post(`/zip/unpack/${replace.data.job.id}/cancel`)).status).toBe(409);
  });

  it("checks the role on the zip and on the folder it unpacks into", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Share/export.zip", exportZip());
    await scan(owner, bucketId);
    const viewer = await guestWith(owner, bucketId, "Share/", "viewer");
    const plan = await viewer.get(`/zip/unpack/plan?bucket=${bucketId}&key=Share/export.zip`);
    expect(plan.status).toBe(200);
    expect(plan.data.can).toEqual({ upload: false, replace: false });
    const refused = await viewer.post("/zip/unpack", { bucket: bucketId, key: "Share/export.zip", dest: "Share/export/" });
    expect(refused.status).toBe(403);
    expect((await viewer.post("/zip/unpack", { bucket: bucketId, key: "Share/export.zip", dest: "Elsewhere/" })).status).toBe(403);
    expect(fake.liveKeys(B).filter((k) => k.startsWith("Share/export/"))).toEqual([]);

    const link = await owner.post("/shares", { bucket: bucketId, target: "Share/", kind: "link", role: "editor", endsAt: Date.now() + DAY, allowDownload: false });
    const visitor = new Client({ "x-drey-link": link.data.url.split("/l/")[1] });
    expect((await visitor.get(`/zip/unpack/plan?bucket=${bucketId}&key=Share/export.zip`)).status).toBe(403);
    expect((await owner.post("/zip/unpack", { bucket: bucketId, key: "Share/export.zip", dest: ".drey/x/" })).status).toBe(400);
    expect((await owner.post("/zip/unpack", { bucket: bucketId, key: "Share/export.zip", dest: "a/../b/" })).status).toBe(400);
  });

  it("lets an uploader keep both or skip, but not replace", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Inbox/export.zip", exportZip());
    await scan(owner, bucketId);
    const uploader = await guestWith(owner, bucketId, "Inbox/", "uploader");
    expect((await uploader.post("/zip/unpack", { bucket: bucketId, key: "Inbox/export.zip", dest: "Inbox/x/", onClash: "replace" })).status).toBe(403);
    const ok = await unpack(uploader, { bucket: bucketId, key: "Inbox/export.zip", dest: "Inbox/x/" });
    expect(ok.status).toBe(200);
    expect((await uploader.get(`/zip/unpack/${ok.data.job.id}`)).data.job.state).toBe("done");
    expect((await owner.get(`/zip/unpack/${ok.data.job.id}`)).status).toBe(200);
  });

  it("counts a guest's unpacking toward the monthly guest upload limit", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Inbox/export.zip", exportZip());
    await scan(owner, bucketId);
    await owner.patch("/protection", { guestUploads: true, guestUploadsGb: 0.1 });
    const uploader = await guestWith(owner, bucketId, "Inbox/", "uploader");
    const ok = await unpack(uploader, { bucket: bucketId, key: "Inbox/export.zip", dest: "Inbox/x/" });
    expect(ok.status).toBe(200);
    const used = getDb().prepare("select principal, bytes from upload_usage").all() as { principal: string; bytes: number }[];
    expect(used).toHaveLength(1);
    expect(used[0].bytes).toBe(ok.data.job.totalBytes);
    getDb().prepare("update upload_usage set bytes = ?").run(0.1 * 1024 ** 3);
    const over = await uploader.post("/zip/unpack", { bucket: bucketId, key: "Inbox/export.zip", dest: "Inbox/y/" });
    expect(over.status).toBe(403);
    expect(over.data.error.code).toBe("guest_upload_limit");
  });

  it("refuses zip bombs, oversized zips and unsafe paths", () => {
    const entry = (path: string, offset: number, size = 10, compressedSize = 10): ZipEntry => ({
      index: offset,
      path,
      folder: path.endsWith("/"),
      size,
      compressedSize,
      modified: null,
      modifiedLocal: false,
      encrypted: false,
      method: 8,
      supported: true,
      offset,
    });
    const plan = planUnpack([entry("a.txt", 0), entry("../evil.txt", 100), entry("ok/./x.txt", 200), entry("__MACOSX/._a", 300), entry("b/.DS_Store", 400)], 1000);
    expect(plan.files.map((f) => f.path)).toEqual(["a.txt"]);
    expect(plan.skips).toEqual([
      { path: "../evil.txt", reason: "unsafe" },
      { path: "ok/./x.txt", reason: "name" },
      { path: "__MACOSX/._a", reason: "system" },
      { path: "b/.DS_Store", reason: "system" },
    ]);
    expect(() => planUnpack([entry("a.txt", 0, 10, 50), entry("b.txt", 20, 10, 50)], 1000)).toThrow(/zip bombs/);
    expect(() => planUnpack([entry("a.txt", 0, 5 * 1024 ** 3, 1000)], 2000)).toThrow(/zip bombs/);
    expect(() => planUnpack([entry("a.txt", 990)], 1000)).toThrow(/zip bombs/);
    const many = Array.from({ length: UNPACK_MAX_FILES + 1 }, (_, i) => entry(`f${i}`, i * 100, 1, 1));
    expect(() => planUnpack(many, 1e9)).toThrow(/unpacks up to/);
    process.env.DREY_UNPACK_MAX_GB = "1";
    expect(() => planUnpack([entry("big.bin", 0, 2 * 1024 ** 3, 1024 ** 3)], 1024 ** 3 + 100)).toThrow(/up to 1 GB/);
  });
});

describe("updating Drey from About", () => {
  it("shows how to update when no command is set", async () => {
    const { owner } = await setupOwner(fake);
    const state = await owner.get("/about/update");
    expect(state.data).toMatchObject({ configured: false, run: null, scheduled: null });
    const r = await owner.post("/about/update", { when: "now" });
    expect(r.status).toBe(404);
    expect(r.data.error.code).toBe("update_off");
    expect((await owner.post("/about/update", { when: "tonight" })).status).toBe(404);
    expect((await owner.get("/about")).data.updateCommand).toBe(false);
  });

  it("runs the owner's command once at a time, keeps its output and logs it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    process.env.DREY_UPDATE_COMMAND = `"${process.execPath}" -e "console.log('pulled 1.5.0'); setTimeout(() => console.error('restarting'), 50)"`;
    expect((await owner.get("/about")).data.updateCommand).toBe(true);
    expect((await owner.post("/about/update", { when: "later" })).status).toBe(400);
    const r = await owner.post("/about/update", { when: "now" });
    expect(r.status).toBe(200);
    expect(r.data.started.state).toBe("running");
    const second = await owner.post("/about/update", { when: "now" });
    expect(second.status).toBe(409);
    expect(second.data.error.code).toBe("update_running");
    await updateFinished();
    const done = (await owner.get("/about/update")).data.run;
    expect(done).toMatchObject({ state: "done", exitCode: 0 });
    expect(done.output).toContain("pulled 1.5.0");
    expect(done.output).toContain("restarting");
    const actions = (getDb().prepare("select action from activity where action like 'drey.update%' order by id").all() as { action: string }[]).map((a) => a.action);
    expect(actions).toEqual(["drey.update", "drey.update-done"]);

    process.env.DREY_UPDATE_COMMAND = `"${process.execPath}" -e "console.error('no network'); process.exit(3)"`;
    await owner.post("/about/update", { when: "now" });
    await updateFinished();
    expect((await owner.get("/about/update")).data.run).toMatchObject({ state: "failed", exitCode: 3 });

    const viewer = await guestWith(owner, bucketId, "", "viewer");
    expect((await viewer.get("/about/update")).status).toBe(403);
    expect((await viewer.post("/about/update", { when: "now" })).status).toBe(403);
  });

  it("schedules the update for 02:00 in Drey's time zone and runs it when due", async () => {
    const { owner } = await setupOwner(fake);
    await owner.patch("/settings", { timeZone: "Asia/Kolkata" });
    const at = Date.UTC(2026, 10, 21, 15, 0);
    expect(nextNight(at, "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 21, 20, 30));
    expect(nextNight(Date.UTC(2026, 10, 21, 19, 0), "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 21, 20, 30));
    expect(nextNight(Date.UTC(2026, 10, 21, 21, 0), "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 22, 20, 30));
    expect(nextNight(Date.UTC(2026, 2, 28, 12, 0), "Europe/London")).toBe(Date.UTC(2026, 2, 29, 1, 0));

    process.env.DREY_UPDATE_COMMAND = `"${process.execPath}" -e "console.log('night run')"`;
    const r = await owner.post("/about/update", { when: "tonight" });
    expect(r.status).toBe(200);
    expect(r.data.scheduled.state).toBe("scheduled");
    expect(r.data.scheduled.runAt).toBe(nextNight());
    expect(runDueUpdate(r.data.scheduled.runAt - 1000)).toBeNull();
    expect(runDueUpdate(r.data.scheduled.runAt + 1000)).toBe(r.data.scheduled.id);
    await updateFinished();
    const after = (await owner.get("/about/update")).data;
    expect(after.scheduled).toBeNull();
    expect(after.run).toMatchObject({ id: r.data.scheduled.id, state: "done" });

    await owner.post("/about/update", { when: "tonight" });
    const cancelled = await owner.del("/about/update/schedule");
    expect(cancelled.data.scheduled).toBeNull();
  });

  it("marks a run cut short by a restart", async () => {
    const { owner } = await setupOwner(fake);
    getDb().prepare("insert into update_runs (state, run_at, started_at, output, created_at) values ('running', ?, ?, 'pulling', ?)").run(Date.now() - 60_000, Date.now() - 60_000, Date.now() - 60_000);
    expect((await owner.get("/about/update")).data.run).toMatchObject({ state: "restarted", output: "pulling" });
  });
});

describe("About details", () => {
  it("shows the Node.js version and a source link only when package.json names one", async () => {
    const { owner } = await setupOwner(fake);
    const about = (await owner.get("/about")).data;
    expect(about.build.node).toBe(process.versions.node);
    expect(about.source).toBeNull();
    expect(sourceUrl({ type: "git", url: "git+https://github.com/dreyapp/drey.git" })).toBe("https://github.com/dreyapp/drey");
    expect(sourceUrl("github:dreyapp/drey")).toBe("https://github.com/dreyapp/drey");
    expect(sourceUrl("dreyapp/drey")).toBe("https://github.com/dreyapp/drey");
    expect(sourceUrl("git@gitlab.com:dreyapp/drey.git")).toBe("https://gitlab.com/dreyapp/drey");
    expect(sourceUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("vault gaps", () => {
  const PASS = "a long and quiet passphrase";
  const SECRET = "Passport number Z1234567, the plaintext nobody else may see";

  async function makeVault(owner: Client, bucketId: number) {
    const setup = await setUpVault(PASS, 100_000);
    const r = await owner.post("/vaults", { bucket: bucketId, name: "Papers", passphrase: setup.passphrase, recovery: setup.recovery });
    expect(r.status).toBe(200);
    return { id: r.data.vault.id as number, setup };
  }

  async function addSelfDescribing(owner: Client, vaultId: number, setup: Awaited<ReturnType<typeof setUpVault>>, name: string, body: Uint8Array) {
    const meta = await sealMeta(setup.vaultKey, { name, type: "text/plain" });
    const enc = await encryptSelfDescribing(setup.vaultKey, new Blob([new Uint8Array(body)]), { chunkSize: 64 * 1024, recovery: setup.recovery, meta });
    const start = await owner.post(`/vaults/${vaultId}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: body.length, format: enc.format, headerSize: enc.headerSize });
    expect(start.status).toBe(200);
    const cipher = Buffer.from(await enc.body.arrayBuffer());
    expect(start.data.file.cipherSize).toBe(cipher.length);
    const row = getDb().prepare("select key from vault_files where id = ?").get(start.data.file.id) as { key: string };
    fake.put(B, row.key, cipher);
    const done = await owner.post(`/vaults/${vaultId}/files/${start.data.file.id}/complete`, {});
    expect(done.status).toBe(200);
    return { file: done.data.file, cipher, s3Key: row.key };
  }

  it("stores self-describing files that the recovery code alone can open", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const body = new Uint8Array(150_000).map((_, i) => i % 249);
    body.set(new TextEncoder().encode(SECRET), 0);
    const { file, cipher } = await addSelfDescribing(owner, id, setup, "passport.txt", body);
    expect(file).toMatchObject({ format: 2 });
    expect(cipher.includes(Buffer.from(SECRET))).toBe(false);

    const header = decodeHeader(new Uint8Array(cipher));
    expect(Object.keys(header).sort()).toEqual(["alg", "chunk", "fileKey", "iv", "meta", "recovery", "size", "v"]);
    expect(header.recovery).toEqual(setup.recovery);
    expect(JSON.stringify(header)).not.toContain(setup.passphrase.wrappedKey);

    const listed = (await owner.get(`/vaults/${id}/files`)).data.files[0];
    const viaDrey = await decryptFile(setup.vaultKey, listed, new Uint8Array(cipher));
    expect(new Uint8Array(await viaDrey.arrayBuffer())).toEqual(body);

    const recovered = await recoverFile(new Blob([new Uint8Array(cipher)]), setup.code.toLowerCase());
    expect(recovered.name).toBe("passport.txt");
    expect(new Uint8Array(await recovered.blob.arrayBuffer())).toEqual(body);
    const other = await setUpVault(PASS, 100_000);
    await expect(recoverFile(new Blob([new Uint8Array(cipher)]), other.code)).rejects.toThrow();
    await expect(recoverFile(new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])]), setup.code)).rejects.toThrow(/doesn't carry its own lock/);

    const bad = (b: Record<string, unknown>) => owner.post(`/vaults/${id}/files`, { meta: listed.meta, wrappedKey: listed.wrappedKey, chunkSize: 65536, size: 10, ...b });
    expect((await bad({ format: 2 })).status).toBe(400);
    expect((await bad({ format: 2, headerSize: 99_999 })).status).toBe(400);
    expect((await bad({ format: 3, headerSize: 100 })).status).toBe(400);
    const legacy = await bad({});
    expect(legacy.status).toBe(200);
    expect(legacy.data.file).toMatchObject({ format: 1, headerSize: 0 });
  });

  it("renames a vault file with a name sealed on the device", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const { file } = await addSelfDescribing(owner, id, setup, "scan.txt", new Uint8Array([1, 2, 3]));
    const meta = await sealMeta(setup.vaultKey, { name: "Passport scan.txt", type: "text/plain" });
    const r = await owner.patch(`/vaults/${id}/files/${file.id}`, { meta });
    expect(r.status).toBe(200);
    expect(r.data.file.renamedAt).toBeTypeOf("number");
    const listed = (await owner.get(`/vaults/${id}/files`)).data.files[0];
    expect((await openMeta(setup.vaultKey, listed.meta)).name).toBe("Passport scan.txt");
    expect(getDb().prepare("select count(*) as n from activity where action = 'vault.file-rename'").get()).toEqual({ n: 1 });
    expect((await owner.patch(`/vaults/${id}/files/${file.id}`, { meta: "not sealed!" })).status).toBe(400);
    expect((await owner.patch(`/vaults/${id}/files/${file.id}`, {})).status).toBe(400);
    expect((await owner.patch(`/vaults/${id}/files/nope`, { meta })).status).toBe(404);
    const viewer = await guestWith(owner, bucketId, "", "viewer");
    expect((await viewer.patch(`/vaults/${id}/files/${file.id}`, { meta })).status).toBe(403);
  });

  it("slows down repeated fetches of a vault's wrapped keys", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id } = await makeVault(owner, bucketId);
    process.env.DREY_VAULT_LOCK_FETCHES = "3";
    for (let i = 0; i < 3; i++) expect((await owner.get(`/vaults/${id}`)).status).toBe(200);
    const slow = await owner.get(`/vaults/${id}`);
    expect(slow.status).toBe(429);
    expect(slow.data.error.code).toBe("vault_throttled");
    expect(slow.data.error.retryAfter).toBeGreaterThan(0);
    expect((await owner.get(`/vaults/${id}/files`)).status).toBe(200);
    expect((await owner.get("/vaults")).status).toBe(200);
  });

  it("has the worker clear uploads that were started and abandoned", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { id, setup } = await makeVault(owner, bucketId);
    const meta = await sealMeta(setup.vaultKey, { name: "big.bin", type: "" });
    const enc = await encryptSelfDescribing(setup.vaultKey, new Blob([new Uint8Array(10)]), { recovery: setup.recovery, meta });
    const old = await owner.post(`/vaults/${id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: 40 * 1024 ** 2, format: 2, headerSize: enc.headerSize });
    const fresh = await owner.post(`/vaults/${id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: 10, format: 2, headerSize: enc.headerSize });
    expect(old.data.upload.mode).toBe("multipart");
    getDb().prepare("update vault_files set created_at = ? where id = ?").run(Date.now() - STALE_UPLOAD_MS - 60_000, old.data.file.id);
    fake.calls.length = 0;
    expect(await sweepAbandonedUploads()).toBe(1);
    expect(fake.calls).toContain("AbortMultipartUpload");
    const left = (getDb().prepare("select id from vault_files order by id").all() as { id: string }[]).map((r) => r.id);
    expect(left).toEqual([fresh.data.file.id]);
  });
});

describe("unpacking edge cases", () => {
  it("lets only one of two quick starts on the same zip through", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put(B, "Downloads/export.zip", exportZip());
    await scan(owner, bucketId);
    const body = { bucket: bucketId, key: "Downloads/export.zip", dest: "Downloads/export/" };
    const [a, b] = await Promise.all([owner.post("/zip/unpack", body), owner.post("/zip/unpack", body)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const ok = a.status === 200 ? a : b;
    await unpackDone(ok.data.job.id);
    expect(getDb().prepare("select count(*) as n from zip_unpacks").get()).toEqual({ n: 1 });
    expect(fake.current(B, "Downloads/export (1)/README.txt")).toBeNull();
  });

  it("leaves out entries that would land in Drey's own folder or run past the path limit", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const long = Array.from({ length: 5 }, (_, i) => `${i}${"x".repeat(240)}`).join("/") + "/deep.txt";
    fake.put(B, "export.zip", exportZip({ ".drey/backups/evil.txt": "planted", [long]: "too deep", "bad\nname.txt": "control" }));
    await scan(owner, bucketId);
    const r = await unpack(owner, { bucket: bucketId, key: "export.zip", dest: "" });
    expect(r.status).toBe(200);
    const job = (await owner.get(`/zip/unpack/${r.data.job.id}`)).data.job;
    expect(job.state).toBe("done");
    expect(fake.current(B, ".drey/backups/evil.txt")).toBeNull();
    expect(fake.current(B, "README.txt")!.body.toString()).toBe("Read me first");
    expect(job.skippedList).toEqual(
      expect.arrayContaining([
        { path: ".drey/backups/evil.txt", reason: "unsafe" },
        { path: long, reason: "name" },
        { path: "bad\nname.txt", reason: "name" },
      ]),
    );
  });

  it("follows the budget guard for large unpacks", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const zip = exportZip();
    for (let at = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); at >= 0; at = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at + 4)) {
      if (zip.readUInt32LE(at + 24) > 1000) zip.writeUInt32LE(400 * 1024 ** 2, at + 24);
    }
    fake.put(B, "export.zip", zip);
    fake.put(B, "big.bin", "x");
    await scan(owner, bucketId);
    getDb().prepare("update objects set size = ? where bucket_id = ? and key = ?").run(1000 * 1024 ** 3, bucketId, "big.bin");
    await owner.patch("/protection", { budgetUsd: 1, blockUploads: true, blockUploadsGb: 0.1 });
    const r = await owner.post("/zip/unpack", { bucket: bucketId, key: "export.zip", dest: "export/" });
    expect(r.status).toBe(403);
    expect(r.data.error.code).toBe("budget_paused");
    expect(getDb().prepare("select count(*) as n from zip_unpacks").get()).toEqual({ n: 0 });
  });
});

describe("update scheduling edge cases", () => {
  it("drops tonight's run when an update is started by hand, and skips a night run Drey slept through", async () => {
    const { owner } = await setupOwner(fake);
    process.env.DREY_UPDATE_COMMAND = `"${process.execPath}" -e "console.log('ok')"`;
    const tonight = (await owner.post("/about/update", { when: "tonight" })).data.scheduled;
    expect((await owner.post("/about/update", { when: "now" })).status).toBe(200);
    await updateFinished();
    const state = (await owner.get("/about/update")).data;
    expect(state.scheduled).toBeNull();
    expect(state.run.state).toBe("done");
    expect((getDb().prepare("select state from update_runs where id = ?").get(tonight.id) as { state: string }).state).toBe("cancelled");

    const late = (await owner.post("/about/update", { when: "tonight" })).data.scheduled;
    expect(runDueUpdate(late.runAt + 5 * 3600_000)).toBeNull();
    const row = getDb().prepare("select state, output from update_runs where id = ?").get(late.id) as { state: string; output: string };
    expect(row.state).toBe("cancelled");
    expect(row.output).toMatch(/wasn't running/);
  });
});

describe("vault upload cleanup", () => {
  it("keeps the record when storage can't be reached, so the next sweep tries again", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const setup = await setUpVault("a long and quiet passphrase", 100_000);
    const v = await owner.post("/vaults", { bucket: bucketId, name: "Papers", passphrase: setup.passphrase, recovery: setup.recovery });
    const meta = await sealMeta(setup.vaultKey, { name: "big.bin", type: "" });
    const enc = await encryptSelfDescribing(setup.vaultKey, new Blob([new Uint8Array(10)]), { recovery: setup.recovery, meta });
    const r = await owner.post(`/vaults/${v.data.vault.id}/files`, { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: 40 * 1024 ** 2, format: 2, headerSize: enc.headerSize });
    getDb().prepare("update vault_files set created_at = ? where id = ?").run(Date.now() - STALE_UPLOAD_MS - 60_000, r.data.file.id);
    const port = withRanges(fake);
    setS3Factory(() => ({
      presign: port.presign,
      send: async (command: { constructor: { name: string } }) => {
        if (/Abort|Delete|ListObjectVersions/.test(command.constructor.name)) throw Object.assign(new Error("connect ETIMEDOUT"), { name: "TimeoutError" });
        return port.send(command as never);
      },
    }));
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(await sweepAbandonedUploads()).toBe(0);
    } finally {
      console.error = quiet;
    }
    expect(getDb().prepare("select count(*) as n from vault_files").get()).toEqual({ n: 1 });
    setS3Factory(() => withRanges(fake));
    expect(await sweepAbandonedUploads()).toBe(1);
    expect(getDb().prepare("select count(*) as n from vault_files").get()).toEqual({ n: 0 });
  });
});
