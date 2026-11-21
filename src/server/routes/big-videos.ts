import { route } from "../http";
import { requireOwner } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { BIG_VIDEO_DEFAULT, bigVideos } from "@/lib/big-videos";

route("GET", "/cleanup/big-videos", (ctx) => {
  requireOwner(ctx.principal);
  const rawMin = ctx.query.get("min");
  const min = rawMin === null || rawMin === "" ? BIG_VIDEO_DEFAULT : Number(rawMin);
  if (!Number.isInteger(min)) throw badRequest("The size must be a whole number of bytes.");
  const rawBucket = ctx.query.get("bucket");
  let bucketId: number | undefined;
  if (rawBucket) {
    const id = Number(rawBucket);
    if (!Number.isInteger(id) || id < 1) throw badRequest("That storage isn't known.");
    bucketId = getBucket(id).id;
  }
  return bigVideos({ min, bucketId });
});
