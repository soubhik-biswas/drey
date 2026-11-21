import { route, str, type Ctx } from "../http";
import { requireRole, requireUser, roleAt } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { getBucket } from "@/lib/buckets";
import { badRequest, unauthorized } from "@/lib/errors";
import { normalizePrefix } from "@/lib/paths";
import {
  TAG_COLOURS,
  canCreateTags,
  creatableStorages,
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
  tagNames,
  tagsInFolder,
  tagsOfFile,
  updateSmartFolder,
  updateTag,
  validateRules,
  whereFolders,
  wherePlaces,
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
  return {
    tags,
    colours: TAG_COLOURS,
    canManage: ctx.principal.type === "owner",
    canCreate: b ? canCreateTags(ctx.principal, b) : ctx.principal.type === "owner",
    creatable: creatableStorages(ctx.principal),
  };
});

route("POST", "/tags", (ctx) => {
  const tag = createTag(ctx.principal, bucketId(ctx.body.bucket), { name: ctx.body.name, colour: ctx.body.colour });
  logActivity(ctx.principal, "tag.create", tag.bucketId, null, { tag: tag.name, colour: tag.colour });
  return { tag };
});

route("PATCH", "/tags/:id", (ctx) => {
  const id = idParam(ctx);
  const before = ctx.principal.type === "owner" ? getTag(ctx.principal, id) : null;
  const tag = updateTag(ctx.principal, id, { name: ctx.body.name, colour: ctx.body.colour });
  if (before && before.name !== tag.name) logActivity(ctx.principal, "tag.rename", tag.bucketId, null, { tag: tag.name, from: before.name });
  if (before && before.colour !== tag.colour) logActivity(ctx.principal, "tag.colour", tag.bucketId, null, { tag: tag.name, colour: tag.colour });
  return { tag };
});

route("DELETE", "/tags/:id", (ctx) => {
  const id = idParam(ctx);
  const before = ctx.principal.type === "owner" ? getTag(ctx.principal, id) : null;
  deleteTag(ctx.principal, id);
  if (before) logActivity(ctx.principal, "tag.delete", before.bucketId, null, { tag: before.name, count: before.count });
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
  const before = tagsOfFile(b, key);
  const after = setFileTags(b, key, { add: ctx.body.add, remove: ctx.body.remove });
  const tagged = after.filter((id) => !before.includes(id));
  const untagged = before.filter((id) => !after.includes(id));
  if (tagged.length || untagged.length) logActivity(ctx.principal, "tag.file", b, key, { tagged: tagNames(tagged), untagged: tagNames(untagged) });
  return { tags: after };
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

route("GET", "/smart-folders/places", (ctx) => {
  requireUser(ctx.principal);
  const raw = ctx.query.get("bucket");
  if (!raw) return { places: wherePlaces(ctx.principal) };
  const b = bucketId(raw);
  const prefix = normalizePrefix(ctx.query.get("prefix"));
  return { bucket: b, prefix, folders: whereFolders(ctx.principal, b, prefix) };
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
