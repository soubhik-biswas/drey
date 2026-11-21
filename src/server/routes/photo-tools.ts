import { route, str } from "../http";
import { requireOwner } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, notFound } from "@/lib/errors";
import { duplicates, largeFiles, memories, searchPhotos } from "@/lib/photo-tools";

function optionalBucket(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("That storage isn't known.");
  return getBucket(id).id;
}

function optionalInt(raw: string | null, label: string): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw badRequest(`${label} must be a whole number.`);
  return n;
}

route("GET", "/memories", (ctx) => {
  if (ctx.principal.type === "anon") throw notFound();
  return memories(ctx.principal, { date: ctx.query.get("date") || undefined, perYear: optionalInt(ctx.query.get("perYear"), "perYear") });
});

route("GET", "/photos/search", (ctx) => {
  if (ctx.principal.type === "anon") throw notFound();
  const q = ctx.query;
  const text = str(q.get("q")).slice(0, 200);
  const camera = str(q.get("camera")).slice(0, 200);
  const folder = str(q.get("folder")).slice(0, 1024);
  return searchPhotos(ctx.principal, {
    q: text,
    from: q.get("from") || undefined,
    to: q.get("to") || undefined,
    camera: camera || undefined,
    bucketId: optionalBucket(q.get("bucket")),
    folder: folder || undefined,
    kind: q.get("kind") || undefined,
    offset: optionalInt(q.get("offset"), "offset"),
    limit: optionalInt(q.get("limit"), "limit"),
  });
});

route("GET", "/cleanup/duplicates", (ctx) => {
  requireOwner(ctx.principal);
  return duplicates({ bucketId: optionalBucket(ctx.query.get("bucket")) });
});

route("GET", "/cleanup/large", (ctx) => {
  requireOwner(ctx.principal);
  const min = optionalInt(ctx.query.get("min"), "The size") ?? 500 * 1024 ** 2;
  return largeFiles({ min, bucketId: optionalBucket(ctx.query.get("bucket")) });
});
