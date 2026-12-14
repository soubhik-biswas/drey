import { getDb, now } from "./db";
import { badRequest, conflict, forbidden, HttpError, notFound, unauthorized } from "./errors";
import { getOwner, getUser } from "./auth";
import { notify } from "./notifications";
import { logActivity } from "./activity";
import { principalKey, principalLabel, principalUser, requireRole, type Principal } from "./access";
import { isFolderKey, isHidden, nameOf, validateKey } from "./paths";
import { rangeEnd } from "./indexer";
import { ARCHIVED } from "./files";
import { pricesFor } from "./cost";
import { mailEnabled } from "./mail";
import { bringBack, bringBackUsd, changePlace, CLASS_OF, notifyWhenBack, placeFrom, PLACE_NAME, tierFrom, type Place, type Tier } from "./storage-classes";
import type { BucketRow } from "./s3";
import { NO_ARCHIVE_ON_R2 } from "./r2";

export type MoveKind = "bring_back" | "change";

type Row = {
  id: number;
  bucket_id: number;
  key: string;
  kind: MoveKind;
  place: Place | null;
  user_id: number | null;
  principal: string;
  actor: string;
  files: number;
  bytes: number;
  usd: number;
  note: string | null;
  created_at: number;
  decided_at: number | null;
  decision: "approved" | "declined" | "cancelled" | null;
  decided_by: string | null;
  result: string | null;
};

const MAX_OPEN = 20;
const MAX_PER_DAY = 50;
const DAY = 86400_000;
const MAX_FILES = 1000;
const MAX_NOTE = 300;
const GB = 1024 ** 3;
const cents = (n: number) => Math.round(n * 100) / 100;

type Target = { key: string; size: number; storage_class: string | null };

function targetsOf(bucketId: number, key: string): Target[] {
  const d = getDb();
  if (isFolderKey(key)) {
    return d.prepare("select key, size, storage_class from objects where bucket_id = ? and key >= ? and key < ? limit ?").all(bucketId, key, rangeEnd(key), MAX_FILES + 1) as Target[];
  }
  const one = d.prepare("select key, size, storage_class from objects where bucket_id = ? and key = ?").get(bucketId, key) as Target | undefined;
  return one ? [one] : [];
}

function comingBack(bucketId: number, key: string): Set<string> {
  const rows = getDb().prepare("select key from restore_requests where bucket_id = ? and key >= ? and key < ? and done_at is null").all(bucketId, key, isFolderKey(key) ? rangeEnd(key) : key + "\0") as { key: string }[];
  return new Set(rows.map((r) => r.key));
}

const classOf = (t: Target) => (t.storage_class ?? "STANDARD").toUpperCase();

function measure(bucket: BucketRow, key: string, kind: MoveKind, place: Place | null): { files: number; bytes: number; usd: number } {
  const all = targetsOf(bucket.id, key);
  if (!all.length) throw notFound(isFolderKey(key) ? "There are no files in this folder to move." : "This file isn't in your storage any more.");
  if (all.length > MAX_FILES) throw badRequest(`This folder has more than ${MAX_FILES.toLocaleString("en-GB")} files. Ask about a smaller folder.`);
  if (kind === "bring_back") {
    const onTheWay = comingBack(bucket.id, key);
    const list = all.filter((t) => ARCHIVED.has(classOf(t)) && !onTheWay.has(t.key));
    if (!list.length) {
      throw conflict(onTheWay.size ? "It’s already on its way back." : isFolderKey(key) ? "Nothing in this folder is in Archive or Deep freeze." : "This file is already ready to open.", "not_archived");
    }
    const usd = list.reduce((a, t) => a + bringBackUsd(classOf(t), "Standard", t.size), 0);
    return { files: list.length, bytes: list.reduce((a, t) => a + t.size, 0), usd: cents(usd) };
  }
  const target = CLASS_OF[place!];
  const list = all.filter((t) => classOf(t) !== target && !ARCHIVED.has(classOf(t)));
  if (!list.length) throw conflict(`Everything here is already in ${PLACE_NAME[place!]}, or needs bringing back first.`, "nothing_to_move");
  const prices = pricesFor(bucket.region).prices as Record<string, number>;
  const usd = list.reduce((a, t) => a + (t.size / GB) * ((prices[target] ?? 0) - (prices[classOf(t)] ?? prices.STANDARD)), 0);
  return { files: list.length, bytes: list.reduce((a, t) => a + t.size, 0), usd: cents(usd) };
}

export function moveJson(r: Row) {
  let result: Record<string, unknown> | null = null;
  try {
    result = r.result ? (JSON.parse(r.result) as Record<string, unknown>) : null;
  } catch {}
  return {
    id: r.id,
    bucketId: r.bucket_id,
    key: r.key,
    name: nameOf(r.key),
    folder: isFolderKey(r.key),
    kind: r.kind,
    place: r.place,
    actor: r.actor,
    files: r.files,
    bytes: r.bytes,
    usd: r.usd,
    note: r.note,
    createdAt: r.created_at,
    state: r.decision ?? ("waiting" as const),
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    result,
  };
}

function rowById(id: number): Row {
  const r = Number.isInteger(id) ? (getDb().prepare("select * from move_requests where id = ?").get(id) as Row | undefined) : undefined;
  if (!r) throw notFound("That request isn't here any more.");
  return r;
}

function noteOf(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") throw badRequest("Write the note as text.");
  const note = v.trim().replace(/\s+/g, " ");
  if (Array.from(note).length > MAX_NOTE) throw badRequest(`Keep the note under ${MAX_NOTE} characters.`);
  return note || null;
}

export function kindFrom(v: unknown): MoveKind {
  if (v === "bring_back" || v === "change") return v;
  throw badRequest("Ask to bring files back or to move them.");
}

export function requestMove(p: Principal, bucket: BucketRow, input: { key: unknown; kind: unknown; place?: unknown; note?: unknown }) {
  if (p.type === "anon") throw unauthorized();
  if (p.type === "owner") throw badRequest("You can move these files yourself from their More options.");
  if (p.type !== "guest") throw forbidden("Sign in to Drey to ask the owner.");
  const key = typeof input.key === "string" ? input.key : "";
  if (!key) throw badRequest("Pick a file or folder.");
  validateKey(key);
  if (isHidden(key)) throw notFound("This file isn't in your storage any more.");
  if (bucket.endpoint) throw conflict(NO_ARCHIVE_ON_R2, "archive_unavailable");
  const kind = kindFrom(input.kind);
  const place = kind === "change" ? placeFrom(input.place) : null;
  requireRole(p, bucket.id, key, kind === "change" ? "modify" : "read");
  const note = noteOf(input.note);
  const who = principalKey(p);
  const same = getDb()
    .prepare("select * from move_requests where bucket_id = ? and key = ? and kind = ? and coalesce(place, '') = ? and principal = ? and decided_at is null")
    .get(bucket.id, key, kind, place ?? "", who) as Row | undefined;
  if (same) return moveJson(same);
  const open = getDb().prepare("select count(*) as n from move_requests where principal = ? and decided_at is null").get(who) as { n: number };
  if (open.n >= MAX_OPEN) throw conflict(`${MAX_OPEN} of your requests are already waiting for the owner. Wait until they decide on those.`, "too_many_waiting");
  // Asking and cancelling over and over would flood the owner's notifications.
  const today = getDb().prepare("select count(*) as n from move_requests where principal = ? and created_at > ?").get(who, now() - DAY) as { n: number };
  if (today.n >= MAX_PER_DAY) throw new HttpError(429, `You’ve asked the owner ${MAX_PER_DAY} times today. Try again tomorrow.`, "too_many_requests");
  const size = measure(bucket, key, kind, place);
  const r = getDb()
    .prepare(
      `insert into move_requests (bucket_id, key, kind, place, user_id, principal, actor, files, bytes, usd, note, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(bucket.id, key, kind, place, principalUser(p)?.id ?? null, who, principalLabel(p), size.files, size.bytes, size.usd, note, now());
  const row = rowById(Number(r.lastInsertRowid));
  logActivity(p, "storage.move-request", bucket.id, key, { id: row.id, kind, place, files: size.files });
  const owner = getOwner();
  if (owner) {
    notify(owner.id, "guard", { kind: "move_request", requestId: row.id, actor: row.actor, name: nameOf(key), moveKind: kind, place, files: size.files, usd: size.usd, bucketId: bucket.id });
  }
  return moveJson(row);
}

export function listMoves(opts: { open?: boolean; principal?: string; bucketId?: number; key?: string } = {}) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.open) where.push("decided_at is null");
  if (opts.principal) (where.push("principal = ?"), args.push(opts.principal));
  if (opts.bucketId) (where.push("bucket_id = ?"), args.push(opts.bucketId));
  if (opts.key) (where.push("key = ?"), args.push(opts.key));
  const rows = getDb()
    .prepare(`select * from move_requests ${where.length ? `where ${where.join(" and ")}` : ""} order by created_at desc, id desc limit 100`)
    .all(...args) as Row[];
  return rows.map(moveJson);
}

export function getMove(id: number) {
  return moveJson(rowById(id));
}

export function moveVisibleTo(p: Principal, id: number) {
  const r = rowById(id);
  if (p.type !== "owner" && r.principal !== principalKey(p)) throw notFound("That request isn't here any more.");
  return moveJson(r);
}

export function waitingCounts() {
  const d = getDb();
  const deletes = (d.prepare("select count(*) as n from paused_deletes where decided_at is null").get() as { n: number }).n;
  const moves = (d.prepare("select count(*) as n from move_requests where decided_at is null").get() as { n: number }).n;
  return { deletes, moves, total: deletes + moves };
}

function claim(r: Row, by: string, decision: "approved" | "declined" | "cancelled") {
  const res = getDb().prepare("update move_requests set decided_at = ?, decision = ?, decided_by = ? where id = ? and decided_at is null").run(now(), decision, by, r.id);
  if (!res.changes) throw conflict("Someone already decided on this one.", "already_decided");
}

function unclaim(r: Row) {
  getDb().prepare("update move_requests set decided_at = null, decision = null, decided_by = null where id = ?").run(r.id);
}

function tellGuest(r: Row, decision: "approved" | "declined", result?: Record<string, unknown>) {
  if (!r.user_id) return;
  notify(r.user_id, "guard", {
    kind: decision === "approved" ? "move_approved" : "move_declined",
    requestId: r.id,
    name: nameOf(r.key),
    moveKind: r.kind,
    place: r.place,
    files: r.files,
    readyBy: typeof result?.readyBy === "number" ? result.readyBy : null,
    bucketId: r.bucket_id,
  });
}

export async function approveMove(owner: Principal, bucket: BucketRow, id: number, input: { tier?: unknown; days?: unknown } = {}) {
  const r = rowById(id);
  if (r.decided_at) throw conflict("Someone already decided on this one.", "already_decided");
  const tier: Tier = input.tier === undefined ? "Standard" : tierFrom(input.tier);
  const days = input.days === undefined ? 7 : Number(input.days);
  claim(r, principalLabel(owner), "approved");
  let result: Record<string, unknown>;
  try {
    if (r.kind === "bring_back") {
      // Saying yes here is the owner's OK, so the cost check for Deep freeze has already happened.
      const back = await bringBack(bucket, r.key, tier, days, principalLabel(owner), { confirmCost: true });
      result = { requested: back.requested, already: back.already, readyBy: back.readyBy, days: back.days };
      const guest = r.user_id ? getUser(r.user_id) : null;
      if (guest && !isFolderKey(r.key) && mailEnabled()) {
        try {
          notifyWhenBack(bucket, r.key, guest.email);
        } catch {}
      }
    } else {
      const moved = await changePlace(bucket, r.key, r.place!);
      result = { changed: moved.changed, skipped: moved.skipped };
    }
  } catch (err) {
    unclaim(r);
    throw err;
  }
  getDb().prepare("update move_requests set result = ? where id = ?").run(JSON.stringify(result), r.id);
  logActivity(owner, "storage.move-approved", bucket.id, r.key, { id: r.id, kind: r.kind, place: r.place, actor: r.actor });
  tellGuest(r, "approved", result);
  return getMove(r.id);
}

export function declineMove(owner: Principal, id: number) {
  const r = rowById(id);
  if (r.decided_at) throw conflict("Someone already decided on this one.", "already_decided");
  claim(r, principalLabel(owner), "declined");
  logActivity(owner, "storage.move-declined", r.bucket_id, r.key, { id: r.id, kind: r.kind, place: r.place, actor: r.actor });
  tellGuest(r, "declined");
  return getMove(r.id);
}

export function cancelMove(p: Principal, id: number) {
  const r = rowById(id);
  if (r.principal !== principalKey(p)) throw notFound("That request isn't here any more.");
  if (r.decided_at) throw conflict("The owner already decided on this one.", "already_decided");
  claim(r, principalLabel(p), "cancelled");
  logActivity(p, "storage.move-cancelled", r.bucket_id, r.key, { id: r.id });
  return getMove(r.id);
}
