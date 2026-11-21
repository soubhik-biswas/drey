import { route, type Ctx } from "../http";
import { requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { getFile, getVault, publicFile } from "@/lib/vault";
import { throttleKeyFetch } from "@/lib/vault-throttle";
import { abortUpgrade, completeUpgrade, restampFile, signUpgradeParts, startUpgrade, upgradeStatus } from "@/lib/vault-upgrade";

function target(ctx: Ctx, opts: { sendsKey?: boolean } = {}) {
  requireOwner(ctx.principal);
  const v = getVault(Number(ctx.params.id));
  // An answer that carries a file's wrapped key counts towards the same limit as listing the files.
  if (opts.sendsKey) throttleKeyFetch(v, "files");
  return { v, f: ctx.params.file ? getFile(v, ctx.params.file) : null };
}

route("GET", "/vaults/:id/upgrade", (ctx) => {
  const { v } = target(ctx);
  return upgradeStatus(v);
});

route("POST", "/vaults/:id/files/:file/upgrade", async (ctx) => {
  const { v, f } = target(ctx);
  const b = ctx.body;
  return startUpgrade(v, f!, { wrappedKey: b.wrappedKey, chunkSize: b.chunkSize, headerSize: b.headerSize, format: b.format });
});

route("POST", "/vaults/:id/files/:file/upgrade/sign", async (ctx) => {
  const { v, f } = target(ctx);
  return { urls: await signUpgradeParts(v, f!, ctx.body.parts) };
});

route("POST", "/vaults/:id/files/:file/upgrade/complete", async (ctx) => {
  const { v, f } = target(ctx, { sendsKey: true });
  const next = await completeUpgrade(v, f!, ctx.body.parts);
  logActivity(ctx.principal, "vault.upgrade", null, v.name);
  return { file: publicFile(next) };
});

route("POST", "/vaults/:id/files/:file/upgrade/abort", async (ctx) => {
  const { v, f } = target(ctx);
  await abortUpgrade(v, f!);
  return { ok: true };
});

route("POST", "/vaults/:id/files/:file/restamp", async (ctx) => {
  const { v, f } = target(ctx, { sendsKey: true });
  const next = await restampFile(v, f!);
  return { file: publicFile(next) };
});
