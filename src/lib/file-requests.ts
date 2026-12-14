import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getDb, now, tx } from "./db";
import { hashPassword, randomToken, sha256, sign, unsign, verifyPassword } from "./crypto";
import { badRequest, forbidden, HttpError, notFound, unauthorized } from "./errors";
import { dreyName, getOwner, validateEmail, type User } from "./auth";
import { getBucket } from "./buckets";
import { folderExists, unindexKeys } from "./indexer";
import { nameOf } from "./paths";
import { s3 } from "./s3";
import { validateEndsAt } from "./shares";
import { FOLDER_GONE } from "./share-target";
import { mailEnabled, sendMail } from "./mail";
import { formatInZone } from "./settings";
import { publicUrl } from "./config";
import { checkUploadCap, recordUploadCap } from "./usage";
import { notifyRequestUpload } from "./notifications";
import { DEFAULT_FILE_LIMIT, DEFAULT_TOTAL_LIMIT } from "@/client/request-limits";
import { abortUpload, cleanRelativePath, completeUpload, getUpload, listUploadedParts, signParts, startUpload, type StartResult, type UploadRow } from "./uploads";

export type FileRequestRow = {
  id: number;
  bucket_id: number;
  target: string;
  token: string;
  title: string;
  message: string | null;
  password_hash: string | null;
  ask_name: number;
  ask_email: number;
  per_person_folder: number;
  max_file_bytes: number | null;
  max_total_bytes: number | null;
  ends_at: number;
  paused_at: number | null;
  stopped_at: number | null;
  created_by: number;
  created_at: number;
  last_upload_at: number | null;
  file_count: number;
  byte_count: number;
};

export type VisitRow = {
  id: string;
  request_id: number;
  name: string | null;
  email: string | null;
  created_at: number;
  file_count: number;
  byte_count: number;
  notified_files: number;
  finished_at: number | null;
};

export type RequestStatus = "open" | "ending" | "paused" | "ended" | "stopped";
export type RequestState = "ok" | "paused" | "ended" | "stopped" | "unknown";

const MAX_LIMIT = 5 * 1024 ** 4;
const MIN_LIMIT = 1024 ** 2;
const MAX_TOTAL = 50 * 1024 ** 4;
// Uploads that were started but never finished stop holding room after this long.
const PENDING_FOR = 6 * 3600_000;

export const visitCookieName = (id: number) => `drey_req_${id}`;
export const unlockCookieName = (id: number) => `drey_req_open_${id}`;

export function requestUrl(origin: string, token: string) {
  return `${origin}/r/${token}`;
}

export function getRequest(id: number): FileRequestRow {
  const r = getDb().prepare("select * from file_requests where id = ?").get(id) as FileRequestRow | undefined;
  if (!r) throw notFound("That file request doesn't exist.");
  return r;
}

export function requestByToken(token: string): FileRequestRow | null {
  if (typeof token !== "string" || token.length > 100) return null;
  return (getDb().prepare("select * from file_requests where token = ?").get(token) as FileRequestRow | undefined) ?? null;
}

export function requestState(r: FileRequestRow, at = now()): Exclude<RequestState, "unknown"> {
  if (r.stopped_at) return "stopped";
  if (r.ends_at <= at) return "ended";
  if (r.paused_at) return "paused";
  return "ok";
}

export function requestStatus(r: FileRequestRow, at = now()): RequestStatus {
  const state = requestState(r, at);
  if (state === "ok") return r.ends_at - at < 7 * 86400_000 ? "ending" : "open";
  return state;
}

function validateLimit(v: unknown): number | null {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < MIN_LIMIT) throw badRequest("Pick a size limit of at least 1 MB, or no limit.");
  if (n > MAX_LIMIT) throw badRequest("Pick a size limit under 5 TB.");
  return Math.floor(n);
}

function validateTotal(v: unknown, fileLimit: number | null): number | null {
  if (v === undefined || v === null || v === "" || v === 0) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < MIN_LIMIT) throw badRequest("Pick a total of at least 1 MB, or no total.");
  if (n > MAX_TOTAL) throw badRequest("Pick a total under 50 TB.");
  if (fileLimit && n < fileLimit) throw badRequest("The total can’t be smaller than the limit for each file.", "total_below_file_limit");
  return Math.floor(n);
}

function validatePassword(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw badRequest("Expected the password as text.");
  const p = v.trim();
  if (!p) throw badRequest("Type a password, or remove it instead.", "password_empty");
  if (p.length > 200) throw badRequest("Pick a password under 200 characters.");
  return hashPassword(p);
}

export type CreateRequestInput = {
  bucketId: number;
  target: string;
  title: string;
  message?: string;
  password?: string;
  endsAt: unknown;
  maxFileBytes?: unknown;
  maxTotalBytes?: unknown;
  askName?: boolean;
  askEmail?: boolean;
  perPersonFolder?: boolean;
};

export function createRequest(owner: User, input: CreateRequestInput): FileRequestRow {
  const bucket = getBucket(input.bucketId);
  const target = input.target;
  if (target !== "" && !target.endsWith("/")) throw badRequest("File requests are for folders.");
  if (target && !folderExists(bucket.id, target)) throw notFound(FOLDER_GONE);
  const title = (input.title ?? "").trim().slice(0, 140) || `Send files to ${target ? nameOf(target) : bucket.name}`;
  const message = input.message?.trim().slice(0, 1000) || null;
  const endsAt = validateEndsAt(input.endsAt);
  // Left out means the usual caps; no cap at all has to be asked for with null.
  const askedTotal = input.maxTotalBytes === undefined ? undefined : validateTotal(input.maxTotalBytes, null);
  const limit = input.maxFileBytes === undefined ? Math.min(DEFAULT_FILE_LIMIT, askedTotal || DEFAULT_FILE_LIMIT) : validateLimit(input.maxFileBytes);
  const total = askedTotal === undefined ? Math.max(DEFAULT_TOTAL_LIMIT, limit ?? 0) : validateTotal(input.maxTotalBytes, limit);
  const askEmail = input.askEmail === true;
  const askName = input.askName !== false || input.perPersonFolder === true;
  const password = input.password?.trim() ? hashPassword(input.password.trim()) : null;
  const r = getDb()
    .prepare(
      `insert into file_requests (bucket_id, target, token, title, message, password_hash, ask_name, ask_email, per_person_folder, max_file_bytes, max_total_bytes, ends_at, created_by, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(bucket.id, target, randomToken(24), title, message, password, askName ? 1 : 0, askEmail ? 1 : 0, input.perPersonFolder ? 1 : 0, limit, total, endsAt, owner.id, now());
  return getRequest(Number(r.lastInsertRowid));
}

export type RequestPatch = { endsAt?: unknown; paused?: boolean; password?: unknown; maxFileBytes?: unknown; maxTotalBytes?: unknown };

export function updateRequest(id: number, patch: RequestPatch): FileRequestRow {
  const r = getRequest(id);
  if (r.stopped_at) throw badRequest("This request was ended. Make a new one instead.");
  const endsAt = patch.endsAt !== undefined ? validateEndsAt(patch.endsAt) : undefined;
  const password = patch.password !== undefined ? validatePassword(patch.password) : undefined;
  const limit = patch.maxFileBytes !== undefined ? validateLimit(patch.maxFileBytes) : r.max_file_bytes;
  const total = patch.maxTotalBytes !== undefined ? validateTotal(patch.maxTotalBytes, limit) : r.max_total_bytes;
  if (patch.maxTotalBytes === undefined && total && limit && total < limit) throw badRequest("The limit for each file can’t be bigger than the total.", "total_below_file_limit");
  tx(() => {
    const d = getDb();
    if (endsAt !== undefined) d.prepare("update file_requests set ends_at = ? where id = ?").run(endsAt, id);
    if (patch.paused !== undefined) d.prepare("update file_requests set paused_at = ? where id = ?").run(patch.paused ? now() : null, id);
    if (password !== undefined) d.prepare("update file_requests set password_hash = ? where id = ?").run(password, id);
    if (patch.maxFileBytes !== undefined) d.prepare("update file_requests set max_file_bytes = ? where id = ?").run(limit, id);
    if (patch.maxTotalBytes !== undefined) d.prepare("update file_requests set max_total_bytes = ? where id = ?").run(total, id);
  });
  return getRequest(id);
}

export function stopRequest(id: number) {
  getRequest(id);
  getDb().prepare("update file_requests set stopped_at = ? where id = ? and stopped_at is null").run(now(), id);
}

export function listRequests(filter: { bucketId?: number; target?: string } = {}) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (filter.bucketId) (where.push("r.bucket_id = ?"), args.push(filter.bucketId));
  if (filter.target !== undefined) (where.push("r.target = ?"), args.push(filter.target));
  return getDb()
    .prepare(
      `select r.*, b.name as bucket_name from file_requests r join buckets b on b.id = r.bucket_id
       ${where.length ? "where " + where.join(" and ") : ""} order by r.created_at desc`,
    )
    .all(...args) as (FileRequestRow & { bucket_name: string })[];
}

export function publicRequest(r: FileRequestRow & { bucket_name?: string }, origin: string) {
  const bucketName = r.bucket_name ?? getBucket(r.bucket_id).name;
  return {
    id: r.id,
    bucketId: r.bucket_id,
    bucketName,
    target: r.target,
    targetName: r.target ? nameOf(r.target) : bucketName,
    title: r.title,
    message: r.message,
    hasPassword: !!r.password_hash,
    askName: !!r.ask_name,
    askEmail: !!r.ask_email,
    perPersonFolder: !!r.per_person_folder,
    maxFileBytes: r.max_file_bytes,
    maxTotalBytes: r.max_total_bytes,
    endsAt: r.ends_at,
    pausedAt: r.paused_at,
    stoppedAt: r.stopped_at,
    createdAt: r.created_at,
    lastUploadAt: r.last_upload_at,
    files: r.file_count,
    bytes: r.byte_count,
    status: requestStatus(r),
    url: requestUrl(origin, r.token),
  };
}

export type RequestCookies = { cookie(name: string): string | undefined };

function unlockValue(r: FileRequestRow) {
  return `req:${r.id}:${sha256(r.password_hash ?? "")}`;
}

export function isUnlocked(r: FileRequestRow, cookies: RequestCookies): boolean {
  if (!r.password_hash) return true;
  const c = cookies.cookie(unlockCookieName(r.id));
  return !!c && unsign(c) === unlockValue(r);
}

export function visitFrom(r: FileRequestRow, cookies: RequestCookies): VisitRow | null {
  const c = cookies.cookie(visitCookieName(r.id));
  const id = c ? unsign(c) : null;
  if (!id) return null;
  return (getDb().prepare("select * from file_request_visits where id = ? and request_id = ?").get(id, r.id) as VisitRow | undefined) ?? null;
}

export function requestPublicInfo(token: string, cookies: RequestCookies) {
  const r = requestByToken(token);
  const owner = getOwner();
  const base = { dreyName: dreyName(), ownerName: owner?.name ?? null };
  if (!r) return { ...base, ownerName: null, state: "unknown" as const };
  const state = requestState(r);
  if (state !== "ok") return { ...base, state, title: r.title, endsAt: r.ends_at };
  const unlocked = isUnlocked(r, cookies);
  const visit = unlocked ? visitFrom(r, cookies) : null;
  return {
    ...base,
    state,
    title: r.title,
    message: unlocked ? r.message : null,
    endsAt: r.ends_at,
    needsPassword: !!r.password_hash,
    unlocked,
    askName: !!r.ask_name,
    askEmail: !!r.ask_email,
    maxFileBytes: r.max_file_bytes,
    maxTotalBytes: r.max_total_bytes,
    roomLeft: unlocked ? roomLeft(r) : null,
    visit: visit ? { name: visit.name, email: visit.email, files: visit.file_count, bytes: visit.byte_count } : null,
  };
}

export function openRequest(token: string): FileRequestRow {
  const r = requestByToken(token);
  if (!r) throw notFound("This file request doesn't exist.");
  const state = requestState(r);
  if (state === "paused") throw forbidden("This file request is paused. Ask the owner to turn it back on.");
  if (state !== "ok") throw new HttpError(410, "This file request has ended.", "request_ended");
  return r;
}

const attempts = new Map<string, { count: number; until: number }>();

export function unlockRequest(token: string, password: string, ip: string): { cookieName: string; value: string; request: FileRequestRow } {
  const r = openRequest(token);
  const key = `${ip}|${r.id}`;
  const a = attempts.get(key);
  if (a && a.until > now() && a.count >= 8) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.", "rate_limited");
  if (r.password_hash && !verifyPassword(String(password ?? ""), r.password_hash)) {
    if (!a || a.until < now()) attempts.set(key, { count: 1, until: now() + 15 * 60_000 });
    else a.count++;
    throw unauthorized("That password isn't right.");
  }
  attempts.delete(key);
  return { cookieName: unlockCookieName(r.id), value: sign(unlockValue(r)), request: r };
}

function cleanPersonName(raw: unknown): string {
  const n = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return n === "." || n === ".." ? "" : n;
}

export function startVisit(token: string, cookies: RequestCookies, input: { name?: unknown; email?: unknown }): { cookieName: string; value: string; visit: VisitRow; request: FileRequestRow } {
  const r = openRequest(token);
  if (!isUnlocked(r, cookies)) throw unauthorized("Enter the request's password first.");
  const name = cleanPersonName(input.name);
  if (r.ask_name && !name) throw badRequest("Add your name so the owner knows who sent the files.", "name_required");
  const rawEmail = String(input.email ?? "").trim();
  let email: string | null = null;
  if (r.ask_email || rawEmail) email = validateEmail(rawEmail);
  const existing = visitFrom(r, cookies);
  const d = getDb();
  let id: string;
  if (existing) {
    id = existing.id;
    d.prepare("update file_request_visits set name = ?, email = ? where id = ?").run(name || null, email, id);
  } else {
    id = randomToken(18);
    d.prepare("insert into file_request_visits (id, request_id, name, email, created_at) values (?, ?, ?, ?, ?)").run(id, r.id, name || null, email, now());
  }
  const visit = d.prepare("select * from file_request_visits where id = ?").get(id) as VisitRow;
  return { cookieName: visitCookieName(r.id), value: sign(id), visit, request: r };
}

export function requireVisit(token: string, cookies: RequestCookies, anyState = false): { request: FileRequestRow; visit: VisitRow } {
  const found = anyState ? requestByToken(token) : null;
  if (anyState && !found) throw notFound("This file request doesn't exist.");
  const r = found ?? openRequest(token);
  if (!isUnlocked(r, cookies)) throw unauthorized("Enter the request's password first.");
  const visit = visitFrom(r, cookies);
  if (!visit) throw unauthorized("Add your details before sending files.");
  return { request: r, visit };
}

const principalOf = (r: FileRequestRow, v: VisitRow) => `request:${r.id}:${v.id}`;

function destinationOf(r: FileRequestRow, v: VisitRow): string {
  if (!r.per_person_folder) return r.target;
  const folder = cleanPersonName(v.name) || "Someone";
  return r.target + folder + "/";
}

function sizeText(bytes: number) {
  const mb = bytes / 1024 ** 2;
  if (mb >= 1024) return `${Math.round((mb / 1024) * 10) / 10} GB`;
  return mb >= 1 ? `${Math.round(mb)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function tooBig(r: FileRequestRow) {
  return new HttpError(413, `This file is over the ${sizeText(r.max_file_bytes ?? 0)} limit for this request.`, "too_large");
}

function pendingBytes(r: FileRequestRow): number {
  const row = getDb()
    .prepare("select coalesce(sum(size), 0) as n from uploads where principal like ? and completed_at is null and created_at > ?")
    .get(`request:${r.id}:%`, now() - PENDING_FOR) as { n: number };
  return Number(row.n);
}

function roomLeft(r: FileRequestRow): number | null {
  if (!r.max_total_bytes) return null;
  return Math.max(0, r.max_total_bytes - r.byte_count - pendingBytes(r));
}

function requestFull(r: FileRequestRow, left: number) {
  const text = left > 0 ? `This file doesn’t fit: the request has ${sizeText(left)} of room left.` : "This request is full. Ask the owner to make room for more.";
  return new HttpError(413, text, "request_full", { roomLeft: left, maxTotalBytes: r.max_total_bytes });
}

export async function startRequestUpload(token: string, cookies: RequestCookies, input: { path: unknown; size: unknown }): Promise<StartResult> {
  const { request: r, visit } = requireVisit(token, cookies);
  const size = Number(input.size);
  if (!Number.isFinite(size) || size < 0) throw badRequest("Unknown file size.");
  if (r.max_file_bytes && size > r.max_file_bytes) throw tooBig(r);
  const left = roomLeft(r);
  if (left !== null && size > left) throw requestFull(r, left);
  const bucket = getBucket(r.bucket_id);
  if (r.target && !folderExists(bucket.id, r.target)) throw notFound("The folder for this request is gone. Ask the owner for a new link.");
  const path = cleanRelativePath(String(input.path ?? ""));
  checkUploadCap(`request:${r.id}`, `File request “${r.title}”`, size, `request:${r.id}:%`);
  const result = await startUpload(bucket, "uploader", principalOf(r, visit), { prefix: destinationOf(r, visit), path, size, onConflict: "keepBoth", exactLength: true });
  return { ...result, key: path };
}

function uploadOf(token: string, cookies: RequestCookies, id: string, anyState = false) {
  const { request, visit } = requireVisit(token, cookies, anyState);
  const upload = getUpload(id, principalOf(request, visit));
  return { request, visit, upload, bucket: getBucket(upload.bucket_id) };
}

export async function signRequestParts(token: string, cookies: RequestCookies, id: string, partNumbers: number[]) {
  const { bucket, upload } = uploadOf(token, cookies, id);
  return signParts(bucket, upload, partNumbers);
}

export async function requestUploadParts(token: string, cookies: RequestCookies, id: string) {
  const { bucket, upload } = uploadOf(token, cookies, id);
  return { size: upload.size, partSize: upload.part_size, parts: await listUploadedParts(bucket, upload) };
}

export async function abortRequestUpload(token: string, cookies: RequestCookies, id: string) {
  const { bucket, upload } = uploadOf(token, cookies, id, true);
  await abortUpload(bucket, upload);
}

async function removeUploaded(bucket: ReturnType<typeof getBucket>, upload: UploadRow, versionId: string | null) {
  await s3(bucket)
    .send(new DeleteObjectCommand({ Bucket: bucket.name, Key: upload.key, VersionId: versionId ?? undefined }))
    .catch(() => {});
  unindexKeys(bucket.id, [upload.key]);
}

export async function completeRequestUpload(token: string, cookies: RequestCookies, id: string, parts?: { PartNumber: number; ETag: string }[]) {
  const { request: r, visit, upload, bucket } = uploadOf(token, cookies, id, true);
  // A single PUT already landed in storage, so it is recorded even if the request closed meanwhile.
  if (upload.upload_id && requestState(r) !== "ok") {
    await abortUpload(bucket, upload);
    openRequest(token);
  }
  const head = await completeUpload(bucket, upload, parts, { label: visit.name || "Someone", via: "file request" });
  if (head.size !== upload.size || (r.max_file_bytes && head.size > r.max_file_bytes)) {
    await removeUploaded(bucket, upload, head.versionId);
    if (r.max_file_bytes && head.size > r.max_file_bytes) throw tooBig(r);
    throw badRequest("The file that arrived isn't the size that was announced. Send it again.");
  }
  const d = getDb();
  // The cap is checked again here because several uploads can finish at once.
  const counted = d
    .prepare(
      "update file_requests set file_count = file_count + 1, byte_count = byte_count + ?, last_upload_at = ? where id = ? and (max_total_bytes is null or byte_count + ? <= max_total_bytes)",
    )
    .run(head.size, now(), r.id, head.size).changes;
  if (!counted) {
    await removeUploaded(bucket, upload, head.versionId);
    const fresh = getRequest(r.id);
    throw requestFull(fresh, Math.max(0, (fresh.max_total_bytes ?? 0) - fresh.byte_count));
  }
  d.prepare("update file_request_visits set file_count = file_count + 1, byte_count = byte_count + ? where id = ?").run(head.size, visit.id);
  logRequestActivity(visit, "request.upload", r.bucket_id, upload.key, { size: head.size, request: r.id });
  recordUploadCap(`request:${r.id}`, head.size);
  try {
    notifyRequestUpload(r, visit, upload.key);
  } catch (err) {
    console.error("[drey] notifications:", (err as Error).message);
  }
  return { size: head.size };
}

function logRequestActivity(visit: VisitRow, action: string, bucketId: number, key: string | null, detail: unknown) {
  getDb()
    .prepare("insert into activity (at, user_id, actor, action, bucket_id, key, detail, source) values (?, null, ?, ?, ?, ?, ?, 'file request')")
    .run(now(), visit.name || "Someone", action, bucketId, key, JSON.stringify(detail));
}

export async function finishVisit(token: string, cookies: RequestCookies) {
  const { request: r, visit } = requireVisit(token, cookies);
  const fresh = visit.file_count - visit.notified_files;
  getDb().prepare("update file_request_visits set finished_at = ?, notified_files = file_count where id = ?").run(now(), visit.id);
  let emailed = false;
  if (fresh > 0) {
    const bucket = getBucket(r.bucket_id);
    const where = r.target ? nameOf(r.target) : bucket.name;
    const who = visit.name || "Someone";
    logRequestActivity(visit, "request.received", r.bucket_id, destinationOf(r, visit) || null, { files: fresh, request: r.id, email: visit.email });
    const owner = getOwner();
    if (owner && mailEnabled()) {
      emailed = await sendMail(
        owner.email,
        `${who} sent you ${fresh} file${fresh === 1 ? "" : "s"}`,
        [
          `${who}${visit.email ? ` (${visit.email})` : ""} sent ${fresh} file${fresh === 1 ? "" : "s"} through your file request “${r.title}”.`,
          `They're in “${where}”${r.per_person_folder ? `, in the folder “${nameOf(destinationOf(r, visit))}”` : ""}.`,
          `The request stays open until ${formatInZone(r.ends_at)}.`,
          "",
          `${publicUrl()}/shares?tab=requests`,
        ].join("\n"),
      );
    }
  }
  return { files: visit.file_count, bytes: visit.byte_count, emailed };
}
