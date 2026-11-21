import { route, str, type Ctx } from "../http";
import { requireRole, requireUser, roleAt } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, unauthorized } from "@/lib/errors";
import { normalizePrefix } from "@/lib/paths";
import {
  TAG_COLOURS,
  canCreateTags,
  createSmartFolder,
  createTag,
  deleteSmartFolder,
  deleteTag,
  getSmartFolder,
  getTag,
  listSmartFolders,
  listTags,
  matchRules,
  setFileTags,
  smartFolderRules,
  tagsInFolder,
  tagsOfFile,
  updateSmartFolder,
  updateTag,
  validateRules,
} from "@/lib/tags";

function idParam(ctx: Ctx): number {
  const id = Number(ctx.params.id);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing id.");
  return id;
}

function bucketId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("Missing storage.");
  return getBucket(id).id;
}

route("GET", "/tags", (ctx) => {
  if (ctx.principal.type === "anon") throw unauthorized();
  const b = ctx.query.get("bucket") ? bucketId(ctx.query.get("bucket")) : undefined;
  const tags = listTags(ctx.principal, b);
  return { tags, colours: TAG_COLOURS, canManage: ctx.principal.type === "owner", canCreate: b ? canCreateTags(ctx.principal, b) : ctx.principal.type === "owner" };
});

route("POST", "/tags", (ctx) => {
  const tag = createTag(ctx.principal, bucketId(ctx.body.bucket), { name: ctx.body.name, colour: ctx.body.colour });
  return { tag };
});

route("PATCH", "/tags/:id", (ctx) => ({ tag: updateTag(ctx.principal, idParam(ctx), { name: ctx.body.name, colour: ctx.body.colour }) }));

route("DELETE", "/tags/:id", (ctx) => {
  deleteTag(ctx.principal, idParam(ctx));
  return { ok: true };
});

route("GET", "/tags/:id/files", (ctx) => {
  const tag = getTag(ctx.principal, idParam(ctx));
  return { tag, ...matchRules(ctx.principal, { tags: [tag.id] }) };
});

route("GET", "/tags/folder", (ctx) => {
  const b = bucketId(ctx.query.get("bucket"));
  const prefix = normalizePrefix(ctx.query.get("prefix"));
  requireRole(ctx.principal, b, prefix, "read");
  const files = tagsInFolder(b, prefix);
  if (ctx.principal.type !== "owner") {
    for (const key of Object.keys(files)) if (!roleAt(ctx.principal, b, key)) delete files[key];
  }
  return { tags: listTags(ctx.principal, b), files, canCreate: canCreateTags(ctx.principal, b) };
});

route("GET", "/tags/file", (ctx) => {
  const b = bucketId(ctx.query.get("bucket"));
  const key = str(ctx.query.get("key"));
  if (!key) throw badRequest("Missing key.");
  requireRole(ctx.principal, b, key, "read");
  return { tags: tagsOfFile(b, key) };
});

route("POST", "/tags/file", (ctx) => {
  const b = bucketId(ctx.body.bucket);
  const key = str(ctx.body.key);
  if (!key) throw badRequest("Missing key.");
  requireRole(ctx.principal, b, key, "modify");
  return { tags: setFileTags(b, key, { add: ctx.body.add, remove: ctx.body.remove }) };
});

route("GET", "/smart-folders", (ctx) => {
  const user = requireUser(ctx.principal);
  return { folders: listSmartFolders(ctx.principal, user.id) };
});

route("POST", "/smart-folders", (ctx) => {
  const user = requireUser(ctx.principal);
  return { folder: createSmartFolder(ctx.principal, user.id, { name: ctx.body.name, rules: ctx.body.rules }) };
});

route("POST", "/smart-folders/preview", (ctx) => {
  requireUser(ctx.principal);
  return matchRules(ctx.principal, validateRules(ctx.principal, ctx.body.rules));
});

route("GET", "/smart-folders/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  return { folder: getSmartFolder(ctx.principal, user.id, idParam(ctx)) };
});

route("PATCH", "/smart-folders/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  return { folder: updateSmartFolder(ctx.principal, user.id, idParam(ctx), { name: ctx.body.name, rules: ctx.body.rules }) };
});

route("DELETE", "/smart-folders/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  deleteSmartFolder(user.id, idParam(ctx));
  return { ok: true };
});

route("GET", "/smart-folders/:id/files", (ctx) => {
  const user = requireUser(ctx.principal);
  const rules = smartFolderRules(user.id, idParam(ctx));
  if (!Object.keys(rules).length) return { items: [], total: 0, bytes: 0, rules };
  return { ...matchRules(ctx.principal, rules), rules };
});
