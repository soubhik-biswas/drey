import { route } from "../http";
import { principalLabel, requireOwner, requireUser } from "@/lib/access";
import { logActivity, requestContext } from "@/lib/activity";
import { getBucket } from "@/lib/buckets";
import { removePlaceLocation, stripCursor } from "@/lib/photo-location";
import { badRequest } from "@/lib/errors";
import { getDb } from "@/lib/db";
import { cleanPlaceName, getPlace, listPlaces, placePhotos, updatePlace } from "@/lib/places";
import { fileJson } from "./files";
import { shownAt, takenWall } from "@/lib/wall-clock";

function placeId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw badRequest("That isn't a place.");
  return id;
}

route("GET", "/places", (ctx) => {
  requireUser(ctx.principal);
  const owner = ctx.principal.type === "owner";
  return { ...listPlaces(ctx.principal, { hidden: owner && ctx.query.get("hidden") === "1" }), canEdit: owner };
});

route("GET", "/places/:id", (ctx) => {
  requireUser(ctx.principal);
  const id = placeId(ctx.params.id);
  const place = getPlace(ctx.principal, id);
  const before = Number(ctx.query.get("before"));
  const cursor = Number.isFinite(before) && ctx.query.has("before") ? { before, bucket: Number(ctx.query.get("bucket")) || 0, key: ctx.query.get("after") ?? "" } : null;
  const { rows, next } = placePhotos(ctx.principal, id, cursor);
  const names = new Map((getDb().prepare("select id, name from buckets").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
  return {
    place,
    canEdit: ctx.principal.type === "owner",
    items: rows.map((o) => ({ ...fileJson(o, new Map()), takenAt: takenWall(o), at: shownAt(o), bucketId: o.bucket_id, bucketName: names.get(o.bucket_id) })),
    next,
  };
});

route("PATCH", "/places/:id", (ctx) => {
  requireOwner(ctx.principal);
  const id = placeId(ctx.params.id);
  const change: { name?: string | null; hidden?: boolean } = {};
  if ("name" in ctx.body) change.name = cleanPlaceName(ctx.body.name);
  if ("hidden" in ctx.body) {
    if (typeof ctx.body.hidden !== "boolean") throw badRequest("Say whether the place is hidden with true or false.");
    change.hidden = ctx.body.hidden;
  }
  if (change.name === undefined && change.hidden === undefined) throw badRequest("Nothing to change.");
  const before = getPlace(ctx.principal, id);
  updatePlace(id, change);
  const place = getPlace(ctx.principal, id);
  if (change.name !== undefined && place.name !== before.name) logActivity(ctx.principal, "place.rename", null, null, { place: before.name, to: place.name, reset: !place.renamed });
  if (change.hidden !== undefined && change.hidden !== before.hidden) logActivity(ctx.principal, change.hidden ? "place.hide" : "place.show", null, null, { place: place.name });
  return { place };
});

route("POST", "/places/:id/remove-location", async (ctx) => {
  requireOwner(ctx.principal);
  const id = placeId(ctx.params.id);
  const place = getPlace(ctx.principal, id);
  const after = stripCursor(ctx.body.after);
  const r = await removePlaceLocation(id, { label: principalLabel(ctx.principal), via: requestContext.getStore()?.source ?? "web" }, getBucket, after);
  if (r.changed) logActivity(ctx.principal, "place.remove-location", null, null, { place: place.name, count: r.changed });
  return r;
});
