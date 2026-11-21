import { route, str } from "../http";
import { principalUser, requireOwner } from "@/lib/access";
import { hiddenYears, memoriesOff } from "@/lib/memories";
import { getBucket } from "@/lib/buckets";
import { badRequest, notFound } from "@/lib/errors";
import { duplicates, largeFiles, memories, memoryDate, searchPhotos } from "@/lib/photo-tools";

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
  const user = principalUser(ctx.principal);
  const date = ctx.query.get("date") || undefined;
  if (user && memoriesOff(user.id)) return { date: memoryDate(date), groups: [], off: true, hidden: 0, hiddenYears: [] };
  const r = memories(ctx.principal, { date, perYear: optionalInt(ctx.query.get("perYear"), "perYear") });
  const hidden = user ? hiddenYears(user.id, r.date.slice(5)) : new Set<number>();
  const hiddenNow = r.groups.filter((g) => hidden.has(g.year)).map((g) => g.year);
  return { ...r, groups: r.groups.filter((g) => !hidden.has(g.year)), off: false, hidden: hiddenNow.length, hiddenYears: hiddenNow };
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
