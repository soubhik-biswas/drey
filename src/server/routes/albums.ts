import fs from "node:fs";
import { route, str, json, parseCookies, type Ctx } from "../http";
import { requireOwner, requireUser, type Principal, type ShareRow } from "@/lib/access";
import { badRequest, conflict, HttpError, notFound } from "@/lib/errors";
import { bigDownloadPaused, recordSent } from "@/lib/usage";
import { getBucket } from "@/lib/buckets";
import { getObjectRow } from "@/lib/indexer";
import { ARCHIVED, presignGet } from "@/lib/files";
import { previewFor, thumbFile } from "@/lib/thumbs";
import { getDb, now } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { albumsSharedWith, albumView, linkAddingInfo, setLinkAdding } from "@/lib/album-sharing";
import {
  addItems,
  albumDetail,
  albumFor,
  albumLinkInfo,
  albumLinkItem,
  createAlbum,
  createAlbumLink,
  deleteAlbum,
  listAlbums,
  parseItemRefs,
  publicLink,
  removeItems,
  renameAlbum,
  reorderItems,
  setCover,
  setHidden,
  stopAlbumLink,
  type AlbumLinkRow,
  unlockAlbumLink,
  updateAlbumLink,
} from "@/lib/albums";

const albumId = (ctx: Ctx) => Number(ctx.params.id);
const getLink = (id: number) => getDb().prepare("select * from album_links where id = ?").get(id) as AlbumLinkRow;
const visitor = (token: string): Principal => ({ type: "link", share: { id: -1, link_token: token } as ShareRow, unlocked: true });
const cookieReader = (ctx: Ctx) => {
  const jar = parseCookies(ctx.req.headers.get("cookie"));
  return (name: string) => jar.get(name);
};

route("GET", "/albums", (ctx) => {
  const user = requireUser(ctx.principal);
  const bucket = Number(ctx.query.get("bucket"));
  const key = str(ctx.query.get("key"));
  const contains = Number.isInteger(bucket) && bucket > 0 && key ? { bucketId: bucket, key } : undefined;
  return { albums: listAlbums(user, ctx.principal, ctx.origin, contains), shared: albumsSharedWith(user, ctx.origin) };
});

route("POST", "/albums", (ctx) => {
  const user = requireUser(ctx.principal);
  const refs = ctx.body.items === undefined ? [] : parseItemRefs(ctx.body.items);
  const album = createAlbum(user, ctx.body.name);
  let added: ReturnType<typeof addItems> | null = null;
  try {
    added = refs.length ? addItems(user, ctx.principal, album.id, refs) : null;
  } catch (err) {
    deleteAlbum(user, album.id);
    throw err;
  }
  return { ...albumDetail(user, ctx.principal, album.id, ctx.origin), added: added?.added ?? 0, skipped: added?.skipped ?? 0 };
});

route("GET", "/albums/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  return albumView(user, ctx.principal, albumId(ctx), ctx.origin);
});

route("PATCH", "/albums/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  const id = albumId(ctx);
  albumFor(user, id);
  if (ctx.body.name !== undefined) renameAlbum(user, id, ctx.body.name);
  if (ctx.body.cover !== undefined) setCover(user, id, ctx.body.cover);
  if (ctx.body.hidden !== undefined) setHidden(user, id, ctx.body.hidden);
  return albumView(user, ctx.principal, id, ctx.origin);
});

route("DELETE", "/albums/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  const a = deleteAlbum(user, albumId(ctx));
  if (ctx.principal.type === "owner") logActivity(ctx.principal, "album.delete", null, null, { album: a.name });
  return { ok: true };
});

route("POST", "/albums/:id/items", (ctx) => {
  const user = requireUser(ctx.principal);
  const r = addItems(user, ctx.principal, albumId(ctx), parseItemRefs(ctx.body.items));
  return { added: r.added, skipped: r.skipped, album: { id: r.album.id, name: r.album.name } };
});

route("POST", "/albums/:id/items/remove", (ctx) => {
  const user = requireUser(ctx.principal);
  const r = removeItems(user, albumId(ctx), ctx.body.ids);
  return { removed: r.removed };
});

route("POST", "/albums/:id/order", (ctx) => {
  const user = requireUser(ctx.principal);
  return { order: reorderItems(user, albumId(ctx), ctx.body.ids).order };
});

route("POST", "/albums/:id/links", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const { album, link } = createAlbumLink(owner, albumId(ctx), {
    endsAt: ctx.body.endsAt,
    password: str(ctx.body.password),
    allowDownload: ctx.body.allowDownload !== false,
  });
  if (ctx.body.allowAdd === true) setLinkAdding(owner, album.id, link.id, true);
  logActivity(ctx.principal, "album.link", null, null, { album: album.name, endsAt: link.ends_at, allowAdd: ctx.body.allowAdd === true });
  return { link: publicLink(getLink(link.id), ctx.origin) };
});

route("PATCH", "/albums/:id/links/:link", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const b = ctx.body;
  if (b.allowAdd !== undefined && typeof b.allowAdd !== "boolean") throw badRequest("Say whether people can add photos.");
  if (b.allowAdd !== undefined) setLinkAdding(owner, albumId(ctx), Number(ctx.params.link), b.allowAdd);
  const { album, link } = updateAlbumLink(owner, albumId(ctx), Number(ctx.params.link), {
    endsAt: b.endsAt,
    password: b.password === undefined ? undefined : b.password === null ? null : str(b.password),
    allowDownload: b.allowDownload === undefined ? undefined : b.allowDownload === true,
    paused: b.paused === undefined ? undefined : b.paused === true,
  });
  logActivity(ctx.principal, "album.link-update", null, null, { album: album.name, endsAt: link.ends_at, paused: !!link.paused_at });
  return { link: publicLink(link, ctx.origin) };
});

route("DELETE", "/albums/:id/links/:link", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const { album } = stopAlbumLink(owner, albumId(ctx), Number(ctx.params.link));
  logActivity(ctx.principal, "album.link-stop", null, null, { album: album.name });
  return { ok: true };
});

route("GET", "/album-links/:token", (ctx) => {
  const info = albumLinkInfo(ctx.params.token, cookieReader(ctx));
  return "unlocked" in info && info.unlocked ? { ...info, ...linkAddingInfo(ctx.params.token, cookieReader(ctx)) } : info;
});

route("POST", "/album-links/:token/unlock", (ctx) => {
  const { cookieName, value, link, album } = unlockAlbumLink(ctx.params.token, str(ctx.body.password), ctx.ip);
  ctx.setCookie(cookieName, value, { maxAge: Math.max(60, Math.floor((link.ends_at - now()) / 1000)) });
  logActivity(visitor(link.token), "album.unlock", null, null, { album: album.name });
  return { ok: true };
});

function linkedFile(ctx: Ctx) {
  const itemId = Number(ctx.params.item);
  if (!Number.isInteger(itemId) || itemId < 1) throw badRequest("Missing photo.");
  const ref = albumLinkItem(ctx.params.token, itemId, cookieReader(ctx));
  const row = getObjectRow(ref.bucketId, ref.key);
  if (!row) throw notFound("That photo isn't in this album any more.");
  return { ...ref, row, bucket: getBucket(ref.bucketId) };
}

route("GET", "/album-links/:token/items/:item/thumb", (ctx) => {
  const { bucket, row } = linkedFile(ctx);
  if (!row.thumb || row.thumb === "fail" || row.thumb === "none") return json({ error: { message: "No thumbnail yet." } }, 404);
  const file = thumbFile(bucket.id, row.thumb);
  if (!fs.existsSync(file)) return json({ error: { message: "No thumbnail yet." } }, 404);
  return new Response(fs.readFileSync(file), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("GET", "/album-links/:token/items/:item/preview", async (ctx) => {
  const { bucket, row } = linkedFile(ctx);
  const buf = await previewFor(bucket, row);
  if (!buf) return json({ error: { message: "No preview for this file." } }, 404);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
});

route("GET", "/album-links/:token/items/:item/file", async (ctx) => {
  const { bucket, row, link, album } = linkedFile(ctx);
  const download = ctx.query.get("download") === "1";
  if (download && !link.allow_download) throw notFound("Downloads are turned off for this link.");
  if (ARCHIVED.has(row.storage_class ?? "")) throw conflict("This file is in Archive, so it can't open right now.", "archived");
  if (download) {
    const paused = bigDownloadPaused(row.size ?? 0);
    if (paused) throw new HttpError(403, paused, "link_download_paused");
    logActivity(visitor(link.token), "album.download", bucket.id, row.key, { album: album.name });
  }
  const url = await presignGet(bucket, row.key, { download, expiresIn: row.kind === "video" ? 6 * 3600 : 3600 });
  if (download) recordSent(bucket.region, 1, row.size ?? 0);
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
});
