import { route, type Ctx } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { dreyName } from "@/lib/auth";
import { badRequest } from "@/lib/errors";
import {
  abortFile,
  completeFile,
  createVault,
  deleteVault,
  fileUrl,
  getFile,
  getVault,
  listFiles,
  listVaults,
  markRecoverySaved,
  publicFile,
  publicVault,
  removeFile,
  renameFile,
  renameVault,
  setPassphrase,
  setRecovery,
  signFileParts,
  startFile,
  vaultLocks,
  type PassphraseInput,
  type RecoveryInput,
} from "@/lib/vault";
import { throttleKeyFetch } from "@/lib/vault-throttle";

function vaultFrom(ctx: Ctx) {
  requireOwner(ctx.principal);
  return getVault(Number(ctx.params.id));
}

function detailed(v: ReturnType<typeof getVault>) {
  return { vault: { ...publicVault(v), locks: vaultLocks(v), dreyName: dreyName() } };
}

route("GET", "/vaults", (ctx) => {
  requireOwner(ctx.principal);
  return { vaults: listVaults().map(publicVault) };
});

route("POST", "/vaults", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const b = ctx.body;
  const v = createVault(owner.id, {
    bucket: b.bucket,
    name: b.name,
    passphrase: b.passphrase as PassphraseInput | undefined,
    recovery: b.recovery as RecoveryInput | undefined,
  });
  logActivity(ctx.principal, "vault.create", null, v.name);
  return detailed(v);
});

route("GET", "/vaults/:id", (ctx) => {
  const v = vaultFrom(ctx);
  throttleKeyFetch(v, "locks");
  return detailed(v);
});

route("PATCH", "/vaults/:id", (ctx) => {
  const v = vaultFrom(ctx);
  if (ctx.body.name === undefined) throw badRequest("Nothing to change.");
  const next = renameVault(v, ctx.body.name);
  if (next.name !== v.name) logActivity(ctx.principal, "vault.rename", null, next.name, { from: v.name });
  return detailed(next);
});

route("DELETE", "/vaults/:id", async (ctx) => {
  const v = vaultFrom(ctx);
  const count = await deleteVault(v);
  logActivity(ctx.principal, "vault.delete", null, v.name, { count });
  return { ok: true, removed: count };
});

route("POST", "/vaults/:id/passphrase", (ctx) => {
  const v = setPassphrase(vaultFrom(ctx), ctx.body as PassphraseInput);
  logActivity(ctx.principal, "vault.passphrase", null, v.name);
  return detailed(v);
});

route("POST", "/vaults/:id/recovery", (ctx) => {
  const v = setRecovery(vaultFrom(ctx), ctx.body as RecoveryInput);
  logActivity(ctx.principal, "vault.recovery", null, v.name);
  return detailed(v);
});

route("POST", "/vaults/:id/recovery/saved", (ctx) => detailed(markRecoverySaved(vaultFrom(ctx))));

route("GET", "/vaults/:id/files", (ctx) => {
  const v = vaultFrom(ctx);
  throttleKeyFetch(v, "files");
  return { files: listFiles(v).map(publicFile) };
});

route("POST", "/vaults/:id/files", async (ctx) => {
  const v = vaultFrom(ctx);
  const b = ctx.body;
  const { file, upload } = await startFile(v, { meta: b.meta, wrappedKey: b.wrappedKey, chunkSize: b.chunkSize, size: b.size, format: b.format, headerSize: b.headerSize });
  return { file: publicFile(file), upload };
});

route("POST", "/vaults/:id/files/:file/sign", async (ctx) => {
  const v = vaultFrom(ctx);
  return { urls: await signFileParts(v, getFile(v, ctx.params.file, "pending"), ctx.body.parts) };
});

route("POST", "/vaults/:id/files/:file/complete", async (ctx) => {
  const v = vaultFrom(ctx);
  const f = await completeFile(v, getFile(v, ctx.params.file, "pending"), ctx.body.parts);
  logActivity(ctx.principal, "vault.add", null, v.name);
  return { file: publicFile(f) };
});

route("POST", "/vaults/:id/files/:file/abort", async (ctx) => {
  const v = vaultFrom(ctx);
  await abortFile(v, getFile(v, ctx.params.file, "pending"));
  return { ok: true };
});

route("GET", "/vaults/:id/files/:file/url", async (ctx) => {
  const v = vaultFrom(ctx);
  const f = getFile(v, ctx.params.file);
  throttleKeyFetch(v, "files");
  return { url: await fileUrl(v, f), file: publicFile(f) };
});

route("PATCH", "/vaults/:id/files/:file", (ctx) => {
  const v = vaultFrom(ctx);
  if (ctx.body.meta === undefined) throw badRequest("Nothing to change.");
  const f = renameFile(v, getFile(v, ctx.params.file), ctx.body.meta);
  logActivity(ctx.principal, "vault.file-rename", null, v.name);
  return { file: publicFile(f) };
});

route("DELETE", "/vaults/:id/files/:file", async (ctx) => {
  const v = vaultFrom(ctx);
  await removeFile(v, getFile(v, ctx.params.file));
  logActivity(ctx.principal, "vault.remove", null, v.name);
  return { ok: true };
});
