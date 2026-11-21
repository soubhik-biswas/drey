import { route } from "../http";
import { requireOwner } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { blurryPhotos, lookAlikes, screenshots } from "@/lib/photo-traits";

function optionalBucket(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("That storage isn't known.");
  return getBucket(id).id;
}

route("GET", "/cleanup/look-alikes", (ctx) => {
  requireOwner(ctx.principal);
  return lookAlikes({ bucketId: optionalBucket(ctx.query.get("bucket")) });
});

route("GET", "/cleanup/blurry", (ctx) => {
  requireOwner(ctx.principal);
  return blurryPhotos({ bucketId: optionalBucket(ctx.query.get("bucket")) });
});

route("GET", "/cleanup/screenshots", (ctx) => {
  requireOwner(ctx.principal);
  return screenshots({ bucketId: optionalBucket(ctx.query.get("bucket")) });
});
