import { route } from "../http";
import { requireRole } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest, notFound } from "@/lib/errors";
import { folderExists } from "@/lib/indexer";
import { organiseFacts } from "@/lib/organise-index";
import { normalizePrefix } from "@/lib/paths";

route("GET", "/organise/facts", (ctx) => {
  const id = Number(ctx.query.get("bucket"));
  if (!Number.isInteger(id) || id < 1) throw badRequest("Pick a storage.");
  const bucket = getBucket(id);
  const prefix = normalizePrefix(ctx.query.get("prefix"));
  requireRole(ctx.principal, bucket.id, prefix, "read");
  if (prefix && !folderExists(bucket.id, prefix)) throw notFound("This folder doesn't exist.");
  const r = organiseFacts(bucket.id, prefix, ctx.query.get("recursive") === "1");
  return { bucket: { id: bucket.id, name: bucket.name }, prefix, ...r };
});
