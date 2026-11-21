import fs from "node:fs";
import { route, str, json, parseCookies, type Ctx } from "../http";
import { principalForUser, requireOwner, requireUser } from "@/lib/access";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { getBucket } from "@/lib/buckets";
import { getObjectRow } from "@/lib/indexer";
import { ARCHIVED, presignGet } from "@/lib/files";
import { previewFor, thumbFile } from "@/lib/thumbs";
import { logActivity } from "@/lib/activity";
import { startSession } from "./auth";
import { albumDetail, albumRow } from "@/lib/albums";
import {
  abortAdderUpload,
  acceptAlbumInvite,
  addPerson,
  adderParts,
  albumFromSearch,
  albumInviteInfo,
  completeAdderUpload,
  finishAdding,
  joinAlbumLink,
  linkAdder,
  memberAdder,
  memberItem,
  removeContributorPhotos,
  removePerson,
  setAdding,
  setContributorBlocked,
  signAdderParts,
  startAdderUpload,
  updatePerson,
  type Adder,
} from "@/lib/album-sharing";

const albumId = (ctx: Ctx) => Number(ctx.params.id);
const cookieReader = (ctx: Ctx) => {
  const jar = parseCookies(ctx.req.headers.get("cookie"));
  return (name: string) => jar.get(name);
};

function partsOf(raw: unknown) {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw badRequest("Expected a list of parts.");
  return raw.map((p) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const PartNumber = Number(o.PartNumber);
    if (!Number.isInteger(PartNumber) || PartNumber < 1 || typeof o.ETag !== "string") throw badRequest("Invalid part.");
    return { PartNumber, ETag: o.ETag };
  });
}

function uploadRoutes(base: string, adder: (ctx: Ctx, anyState: boolean) => Adder) {
  route("POST", `${base}/uploads/start`, (ctx) => startAdderUpload(adder(ctx, false), { path: ctx.body.path, size: ctx.body.size, type: ctx.body.type }));
  route("POST", `${base}/uploads/:upload/sign`, async (ctx) => ({ urls: await signAdderParts(adder(ctx, true), ctx.params.upload, ctx.body.partNumbers) }));
  route("GET", `${base}/uploads/:upload/parts`, (ctx) => adderParts(adder(ctx, true), ctx.params.upload));
  route("POST", `${base}/uploads/:upload/complete`, (ctx) => completeAdderUpload(adder(ctx, true), ctx.params.upload, partsOf(ctx.body.parts)));
  route("POST", `${base}/uploads/:upload/abort`, async (ctx) => {
    await abortAdderUpload(adder(ctx, true), ctx.params.upload);
    return { ok: true };
  });
  route("POST", `${base}/finish`, (ctx) => finishAdding(adder(ctx, true), ctx.body.note));
}

uploadRoutes("/album-links/:token", (ctx, anyState) => linkAdder(ctx.params.token, cookieReader(ctx), anyState));
uploadRoutes("/albums/:id/contribute", (ctx, anyState) => memberAdder(requireUser(ctx.principal), albumId(ctx), anyState));

route("POST", "/album-links/:token/join", (ctx) => {
  const { cookieName, value, maxAge, contributor } = joinAlbumLink(ctx.params.token, cookieReader(ctx), ctx.body.name, ctx.ip);
  ctx.setCookie(cookieName, value, { maxAge });
  return { me: { id: contributor.id, name: contributor.name, stopped: false } };
});

route("PATCH", "/albums/:id/adding", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const a = setAdding(owner, albumId(ctx), { bucket: ctx.body.bucket, folder: ctx.body.folder, off: ctx.body.off });
  logActivity(ctx.principal, "album.adding", a.add_bucket_id, a.add_prefix, { album: a.name, off: !!a.adding_off_at });
  return { ok: true };
});

route("POST", "/albums/:id/people", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = await addPerson(owner, albumId(ctx), { email: ctx.body.email, canAdd: ctx.body.canAdd }, ctx.origin);
  logActivity(ctx.principal, "album.people-add", null, null, { album: r.album.name, email: r.person.email, canAdd: r.person.canAdd });
  return { person: r.person, url: r.url, emailed: r.emailed };
});

route("PATCH", "/albums/:id/people/:person", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = updatePerson(owner, albumId(ctx), Number(ctx.params.person), { canAdd: ctx.body.canAdd });
  return { person: r.person };
});

route("DELETE", "/albums/:id/people/:person", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = removePerson(owner, albumId(ctx), Number(ctx.params.person));
  logActivity(ctx.principal, "album.people-remove", null, null, { album: r.album.name, email: r.person.email });
  return { ok: true };
});

route("POST", "/albums/:id/contributors/:contributor/remove", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = removeContributorPhotos(owner, albumId(ctx), Number(ctx.params.contributor), ctx.body.stop);
  logActivity(ctx.principal, "album.contributor-remove", null, null, { album: r.album.name, name: r.contributor.name, removed: r.removed, stopped: ctx.body.stop === true });
  return { removed: r.removed };
});

route("PATCH", "/albums/:id/contributors/:contributor", (ctx) => {
  const owner = requireOwner(ctx.principal);
  setContributorBlocked(owner, albumId(ctx), Number(ctx.params.contributor), ctx.body.stopped);
  return { ok: true };
});

route("GET", "/album-invites/:token", (ctx) => albumInviteInfo(ctx.params.token));

route("POST", "/album-invites/:token/accept", (ctx) => {
  const { user, albumId: id } = acceptAlbumInvite(ctx.params.token, { name: ctx.body.name, password: ctx.body.password });
  startSession(ctx, user);
  logActivity(principalForUser(user), "album.invite-accept", null, null, { album: albumRow(id)?.name ?? null });
  return { albumId: id };
});

route("POST", "/albums/from-search", (ctx) => {
  const user = requireUser(ctx.principal);
  const b = ctx.body;
  const bucket = b.bucket === undefined || b.bucket === "" || b.bucket === null ? undefined : Number(b.bucket);
  if (bucket !== undefined && (!Number.isInteger(bucket) || bucket < 1)) throw badRequest("That storage isn't known.");
  const r = albumFromSearch(user, ctx.principal, b.name, {
    q: str(b.q).slice(0, 200),
    from: str(b.from) || undefined,
    to: str(b.to) || undefined,
    camera: str(b.camera).slice(0, 200) || undefined,
    bucketId: bucket === undefined ? undefined : getBucket(bucket).id,
    folder: str(b.folder).slice(0, 1024) || undefined,
    kind: str(b.kind) || undefined,
  });
  return { ...albumDetail(user, ctx.principal, r.album.id, ctx.origin), added: r.added, total: r.total, capped: r.capped };
});

function memberFile(ctx: Ctx) {
  const user = requireUser(ctx.principal);
  const itemId = Number(ctx.params.item);
  if (!Number.isInteger(itemId) || itemId < 1) throw badRequest("Missing photo.");
  const { item } = memberItem(user, albumId(ctx), itemId);
  const row = getObjectRow(item.bucketId, item.key);
  if (!row) throw notFound("That photo isn't in this album any more.");
  return { row, bucket: getBucket(item.bucketId) };
}

route("GET", "/albums/:id/items/:item/thumb", (ctx) => {
  const { bucket, row } = memberFile(ctx);
  if (!row.thumb || row.thumb === "fail" || row.thumb === "none") return json({ error: { message: "No thumbnail yet." } }, 404);
  const file = thumbFile(bucket.id, row.thumb);
  if (!fs.existsSync(file)) return json({ error: { message: "No thumbnail yet." } }, 404);
  return new Response(fs.readFileSync(file), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("GET", "/albums/:id/items/:item/preview", async (ctx) => {
  const { bucket, row } = memberFile(ctx);
  const buf = await previewFor(bucket, row);
  if (!buf) return json({ error: { message: "No preview for this file." } }, 404);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("GET", "/albums/:id/items/:item/file", async (ctx) => {
  const { bucket, row } = memberFile(ctx);
  if (ARCHIVED.has(row.storage_class ?? "")) throw conflict("This file is in Archive, so it can't open right now.", "archived");
  const download = ctx.query.get("download") === "1";
  const url = await presignGet(bucket, row.key, { download, expiresIn: row.kind === "video" ? 6 * 3600 : 3600 });
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
});
