import { route, type Ctx } from "../http";
import { can, requireRole, roleAt } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { nameOf, parentOf, validateKey } from "@/lib/paths";
import { addStar, listStars, removeStar, requireStarUser } from "@/lib/stars";
import { fileJson, shareCounts } from "./files";

function target(ctx: Ctx): { bucketId: number; key: string } {
  const bucketId = Number(ctx.body.bucket);
  if (!Number.isInteger(bucketId) || bucketId < 1) throw badRequest("Missing storage.");
  const key = typeof ctx.body.key === "string" ? ctx.body.key : "";
  if (!key) throw badRequest("Pick a file or folder to star.");
  return { bucketId, key: validateKey(key) };
}

route("GET", "/stars", (ctx) => {
  requireStarUser(ctx.principal);
  const counts = new Map<number, Map<string, number>>();
  const sharesIn = (bucketId: number) => {
    if (!counts.has(bucketId)) counts.set(bucketId, shareCounts(ctx.principal, bucketId));
    return counts.get(bucketId)!;
  };
  const items = listStars(ctx.principal).map((e) => {
    const bucket = { id: e.bucketId, name: e.bucketName };
    const parent = parentOf(e.key);
    const place = { bucket, parent, parentAccessible: roleAt(ctx.principal, e.bucketId, parent) !== null, starredAt: e.starredAt, starred: true };
    if (e.file) return { type: "file" as const, ...fileJson(e.file, sharesIn(e.bucketId)), ...place };
    return {
      type: "folder" as const,
      key: e.key,
      name: nameOf(e.key),
      kind: "folder",
      size: e.folder.bytes,
      bytes: e.folder.bytes,
      items: e.folder.items,
      lastModified: e.folder.lastModified,
      shared: sharesIn(e.bucketId).get(e.key) ?? 0,
      ...place,
    };
  });
  return { items };
});

route("POST", "/stars", (ctx) => {
  const user = requireStarUser(ctx.principal);
  const { bucketId, key } = target(ctx);
  requireRole(ctx.principal, bucketId, key, "read");
  getBucket(bucketId);
  addStar(user.id, bucketId, key, (b, k) => can(roleAt(ctx.principal, b, k), "read"));
  return { bucket: bucketId, key, starred: true };
});

route("DELETE", "/stars", (ctx) => {
  const user = requireStarUser(ctx.principal);
  const { bucketId, key } = target(ctx);
  removeStar(user.id, bucketId, key);
  return { bucket: bucketId, key, starred: false };
});
