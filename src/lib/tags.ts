import { getDb, now, tx } from "./db";
import { ROLE_RANK, can, roleAt, scopesOf, sharesOf, type Principal } from "./access";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "./errors";
import { folderExists, rangeEnd } from "./indexer";
import { normalizePrefix, type Kind } from "./paths";

export const TAG_COLOURS = ["action", "ok", "brass", "vault", "archive", "freeze", "warn", "bad"] as const;
export type TagColour = (typeof TAG_COLOURS)[number];
export const RULE_KINDS: Kind[] = ["image", "video", "audio", "pdf", "text", "archive", "document", "other"];
const MAX_TAGS_PER_BUCKET = 500;
const MAX_TAGS_PER_FILE = 20;
const MAX_SMART_FOLDERS = 50;
const MATCH_LIMIT = 500;
const DAY = 86400_000;

export type Tag = { id: number; bucketId: number; bucketName: string; name: string; colour: TagColour; count: number };
type TagRow = { id: number; bucket_id: number; name: string; colour: string; created_at: number };

export type Where = { bucket: number; prefix: string };
export type Rules = { tags?: number[]; kind?: Kind; nameContains?: string; modifiedWithinDays?: number; sizeOver?: number; where?: Where };
export type Place = { bucketId: number; bucketName: string; prefix: string };
export type SmartFolder = { id: number; name: string; rules: Rules; place: Place | null; count: number; bytes: number; createdAt: number; updatedAt: number };
type SmartRow = { id: number; user_id: number; name: string; rules: string; created_at: number; updated_at: number };

type Scope = { sql: string; args: (string | number)[] };

export function scopeSql(p: Principal, alias = "o"): Scope | null {
  const scopes = scopesOf(p);
  if (scopes === "all") return { sql: "1", args: [] };
  if (!scopes.length) return null;
  const parts: string[] = [];
  const args: (string | number)[] = [];
  for (const s of scopes) {
    if (s.type === "bucket") (parts.push(`${alias}.bucket_id = ?`), args.push(s.bucketId));
    else if (s.type === "folder") (parts.push(`(${alias}.bucket_id = ? and ${alias}.key >= ? and ${alias}.key < ?)`), args.push(s.bucketId, s.target, rangeEnd(s.target)));
    else (parts.push(`(${alias}.bucket_id = ? and ${alias}.key = ?)`), args.push(s.bucketId, s.target));
  }
  return { sql: "(" + parts.join(" or ") + ")", args };
}

function visibleBuckets(p: Principal): number[] | "all" {
  if (p.type === "anon") throw unauthorized();
  if (p.type === "owner") return "all";
  return [...new Set(sharesOf(p).map((s) => s.bucket_id))];
}

export function canCreateTags(p: Principal, bucketId: number): boolean {
  if (p.type === "owner") return true;
  return sharesOf(p).some((s) => s.bucket_id === bucketId && ROLE_RANK[s.role] >= ROLE_RANK.editor);
}

function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) throw badRequest("Give the tag a name.", "name");
  if (name.length > 40) throw badRequest("Keep tag names to 40 characters or fewer.", "name");
  if (/[\u0000-\u001f\u007f]/.test(name)) throw badRequest("Tag names can't contain control characters.", "name");
  return name;
}

function cleanColour(raw: unknown, fallback?: TagColour): TagColour {
  if (raw === undefined && fallback) return fallback;
  if (typeof raw === "string" && (TAG_COLOURS as readonly string[]).includes(raw)) return raw as TagColour;
  throw badRequest("Pick one of the tag colours.", "colour");
}

export function listTags(p: Principal, bucketId?: number): Tag[] {
  const buckets = visibleBuckets(p);
  const scope = scopeSql(p);
  if (!scope || (buckets !== "all" && !buckets.length)) return [];
  const where: string[] = [];
  const args: (string | number)[] = [...scope.args];
  if (bucketId) (where.push("t.bucket_id = ?"), args.push(bucketId));
  if (buckets !== "all") (where.push(`t.bucket_id in (${buckets.map(() => "?").join(", ")})`), args.push(...buckets));
  const rows = getDb()
    .prepare(
      `select t.id, t.bucket_id, t.name, t.colour, b.name as bucket_name,
         (select count(*) from file_tags ft join objects o on o.bucket_id = ft.bucket_id and o.key = ft.key
           where ft.tag_id = t.id and ${scope.sql}) as count
       from tags t join buckets b on b.id = t.bucket_id
       ${where.length ? "where " + where.join(" and ") : ""}
       order by t.name collate nocase, b.name`,
    )
    .all(...args) as { id: number; bucket_id: number; name: string; colour: string; bucket_name: string; count: number }[];
  // People who can only read see the tags on files they can reach, not every tag name in the storage.
  const editable = new Set(sharesOf(p).filter((s) => ROLE_RANK[s.role] >= ROLE_RANK.editor).map((s) => s.bucket_id));
  const shown = p.type === "owner" ? rows : rows.filter((r) => r.count > 0 || editable.has(r.bucket_id));
  return shown.map((r) => ({ id: r.id, bucketId: r.bucket_id, bucketName: r.bucket_name, name: r.name, colour: r.colour as TagColour, count: r.count }));
}

function tagRow(id: number): TagRow {
  const row = getDb().prepare("select * from tags where id = ?").get(id) as TagRow | undefined;
  if (!row) throw notFound("This tag doesn't exist any more.");
  return row;
}

export function getTag(p: Principal, id: number): Tag {
  const tag = listTags(p).find((t) => t.id === id);
  if (!tag) throw notFound("This tag doesn't exist any more.");
  return tag;
}

export function createTag(p: Principal, bucketId: number, input: { name: unknown; colour?: unknown }): Tag {
  if (p.type === "anon") throw unauthorized();
  if (!canCreateTags(p, bucketId)) throw forbidden("Your role doesn't allow adding tags here.");
  const name = cleanName(input.name);
  const colour = cleanColour(input.colour ?? TAG_COLOURS[(tagCount(bucketId) % TAG_COLOURS.length)]);
  const d = getDb();
  if (d.prepare("select 1 from tags where bucket_id = ? and name = ?").get(bucketId, name)) throw conflict(`There's already a tag called “${name}”.`, "exists", { name });
  if (tagCount(bucketId) >= MAX_TAGS_PER_BUCKET) throw badRequest(`You can have up to ${MAX_TAGS_PER_BUCKET} tags in one storage.`);
  const r = d.prepare("insert into tags (bucket_id, name, colour, created_at) values (?, ?, ?, ?)").run(bucketId, name, colour, now());
  return getTag(p, Number(r.lastInsertRowid));
}

function tagCount(bucketId: number): number {
  return (getDb().prepare("select count(*) as n from tags where bucket_id = ?").get(bucketId) as { n: number }).n;
}

export function updateTag(p: Principal, id: number, input: { name?: unknown; colour?: unknown }): Tag {
  if (p.type !== "owner") throw forbidden("Only the owner can change tags.");
  const row = tagRow(id);
  const name = input.name === undefined ? row.name : cleanName(input.name);
  const colour = cleanColour(input.colour, row.colour as TagColour);
  const clash = getDb().prepare("select id from tags where bucket_id = ? and name = ? and id != ?").get(row.bucket_id, name, id);
  if (clash) throw conflict(`There's already a tag called “${name}”.`, "exists", { name });
  getDb().prepare("update tags set name = ?, colour = ? where id = ?").run(name, colour, id);
  return getTag(p, id);
}

export function deleteTag(p: Principal, id: number) {
  if (p.type !== "owner") throw forbidden("Only the owner can delete tags.");
  tagRow(id);
  tx(() => {
    getDb().prepare("delete from file_tags where tag_id = ?").run(id);
    getDb().prepare("delete from tags where id = ?").run(id);
  });
  for (const f of getDb().prepare("select id, rules from smart_folders").all() as { id: number; rules: string }[]) {
    const rules = parseRules(f.rules);
    if (!rules.tags?.includes(id)) continue;
    rules.tags = rules.tags.filter((t) => t !== id);
    if (!rules.tags.length) delete rules.tags;
    getDb().prepare("update smart_folders set rules = ?, updated_at = ? where id = ?").run(JSON.stringify(rules), now(), f.id);
  }
}

export function tagsOfFile(bucketId: number, key: string): number[] {
  return (getDb().prepare("select tag_id from file_tags where bucket_id = ? and key = ? order by created_at").all(bucketId, key) as { tag_id: number }[]).map((r) => r.tag_id);
}

export function tagsInFolder(bucketId: number, prefix: string): Record<string, number[]> {
  const rows = getDb()
    .prepare(
      `select ft.key, ft.tag_id from file_tags ft join objects o on o.bucket_id = ft.bucket_id and o.key = ft.key
       where ft.bucket_id = ? and o.parent = ? order by ft.created_at`,
    )
    .all(bucketId, prefix) as { key: string; tag_id: number }[];
  const out: Record<string, number[]> = {};
  for (const r of rows) (out[r.key] ??= []).push(r.tag_id);
  return out;
}

function idList(raw: unknown, label: string): number[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 100 || !raw.every((x) => Number.isInteger(x) && x > 0)) throw badRequest(`Expected a list of ${label}.`);
  return [...new Set(raw as number[])];
}

export function setFileTags(bucketId: number, key: string, input: { add?: unknown; remove?: unknown }): number[] {
  if (!key || key.endsWith("/")) throw badRequest("Tags go on files, not folders.");
  if (!getDb().prepare("select 1 from objects where bucket_id = ? and key = ?").get(bucketId, key)) throw notFound("This file isn't in storage any more.");
  const add = idList(input.add, "tags");
  const remove = idList(input.remove, "tags");
  for (const id of [...add, ...remove]) {
    if (tagRow(id).bucket_id !== bucketId) throw badRequest("That tag belongs to a different storage.");
  }
  tx(() => {
    const ins = getDb().prepare("insert or ignore into file_tags (bucket_id, key, tag_id, created_at) values (?, ?, ?, ?)");
    const del = getDb().prepare("delete from file_tags where bucket_id = ? and key = ? and tag_id = ?");
    for (const id of remove) del.run(bucketId, key, id);
    for (const id of add) ins.run(bucketId, key, id, now());
    const n = (getDb().prepare("select count(*) as n from file_tags where bucket_id = ? and key = ?").get(bucketId, key) as { n: number }).n;
    if (n > MAX_TAGS_PER_FILE) throw badRequest(`A file can have up to ${MAX_TAGS_PER_FILE} tags.`);
  });
  return tagsOfFile(bucketId, key);
}

export function moveFileTags(bucketId: number, from: string, to: string) {
  tx(() => {
    getDb().prepare("delete from file_tags where bucket_id = ? and key = ?").run(bucketId, to);
    getDb().prepare("update file_tags set key = ? where bucket_id = ? and key = ?").run(to, bucketId, from);
  });
}

export function moveFolderTags(bucketId: number, from: string, to: string) {
  moveSmartFolderPlaces(bucketId, from, to);
  tx(() => {
    getDb().prepare("delete from file_tags where bucket_id = ? and key >= ? and key < ?").run(bucketId, to, rangeEnd(to));
    getDb()
      .prepare("update file_tags set key = ? || substr(key, ?) where bucket_id = ? and key >= ? and key < ?")
      .run(to, from.length + 1, bucketId, from, rangeEnd(from));
  });
}

function moveSmartFolderPlaces(bucketId: number, from: string, to: string) {
  for (const f of getDb().prepare("select id, rules from smart_folders").all() as { id: number; rules: string }[]) {
    const rules = parseRules(f.rules);
    if (rules.where?.bucket !== bucketId || !rules.where.prefix.startsWith(from)) continue;
    rules.where = { bucket: bucketId, prefix: to + rules.where.prefix.slice(from.length) };
    getDb().prepare("update smart_folders set rules = ?, updated_at = ? where id = ?").run(JSON.stringify(rules), now(), f.id);
  }
}

export function dropFileTags(bucketId: number, keys: string[]) {
  tx(() => {
    const del = getDb().prepare("delete from file_tags where bucket_id = ? and key = ?");
    for (const k of keys) del.run(bucketId, k);
  });
}

export function dropFolderTags(bucketId: number, prefix: string) {
  getDb().prepare("delete from file_tags where bucket_id = ? and key >= ? and key < ?").run(bucketId, prefix, rangeEnd(prefix));
}

function parseRules(text: string): Rules {
  try {
    const r = JSON.parse(text);
    return r && typeof r === "object" ? (r as Rules) : {};
  } catch {
    return {};
  }
}

export function validateRules(p: Principal, raw: unknown): Rules {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw badRequest("Add at least one rule.", "rules");
  const r = raw as Record<string, unknown>;
  const out: Rules = {};
  if (r.tags !== undefined && r.tags !== null) {
    const ids = idList(r.tags, "tags");
    if (ids.length > 20) throw badRequest("Use up to 20 tags in one smart folder.", "rules");
    const known = new Set(listTags(p).map((t) => t.id));
    for (const id of ids) if (!known.has(id)) throw badRequest("One of those tags doesn't exist any more.", "rules");
    if (ids.length) out.tags = ids;
  }
  if (r.kind !== undefined && r.kind !== null && r.kind !== "") {
    if (!RULE_KINDS.includes(r.kind as Kind)) throw badRequest("Pick a file type from the list.", "rules");
    out.kind = r.kind as Kind;
  }
  if (r.nameContains !== undefined && r.nameContains !== null) {
    if (typeof r.nameContains !== "string") throw badRequest("The name rule needs some text.", "rules");
    const text = r.nameContains.trim();
    if (text.length > 100) throw badRequest("Keep the name rule to 100 characters or fewer.", "rules");
    if (text) out.nameContains = text;
  }
  if (r.modifiedWithinDays !== undefined && r.modifiedWithinDays !== null) {
    const days = Number(r.modifiedWithinDays);
    if (!Number.isInteger(days) || days < 1 || days > 36500) throw badRequest("Pick how many days back to look.", "rules");
    out.modifiedWithinDays = days;
  }
  if (r.sizeOver !== undefined && r.sizeOver !== null) {
    const size = Number(r.sizeOver);
    if (!Number.isFinite(size) || size < 0 || size > 5 * 1024 ** 4) throw badRequest("Pick a size for the size rule.", "rules");
    out.sizeOver = Math.floor(size);
  }
  if (r.where !== undefined && r.where !== null) {
    const where = cleanWhere(p, r.where);
    if (where) out.where = where;
  }
  if (!Object.keys(out).length) throw badRequest("Add at least one rule.", "rules");
  return out;
}

function cleanWhere(p: Principal, raw: unknown): Where | null {
  if (typeof raw !== "object" || Array.isArray(raw)) throw badRequest("Pick a folder for the where rule.", "rules");
  const w = raw as Record<string, unknown>;
  const bucket = Number(w.bucket);
  if (!Number.isInteger(bucket) || bucket < 1) throw badRequest("Pick a folder for the where rule.", "rules");
  if (w.prefix !== undefined && typeof w.prefix !== "string") throw badRequest("Pick a folder for the where rule.", "rules");
  const prefix = normalizePrefix(w.prefix as string | undefined);
  if (prefix.length > 1024 || /[\u0000-\u001f\u007f]/.test(prefix)) throw badRequest("That folder path isn't valid.", "rules");
  if (!getDb().prepare("select 1 from buckets where id = ?").get(bucket)) throw badRequest("That storage isn't connected any more.", "rules");
  if (!can(roleAt(p, bucket, prefix), "read")) throw badRequest("Pick a folder you can open.", "rules");
  if (!folderExists(bucket, prefix)) throw badRequest("That folder isn't in your storage any more.", "rules");
  return { bucket, prefix };
}

export function placeOf(where: Where | undefined): Place | null {
  if (!where) return null;
  const b = getDb().prepare("select name from buckets where id = ?").get(where.bucket) as { name: string } | undefined;
  return b ? { bucketId: where.bucket, bucketName: b.name, prefix: where.prefix } : null;
}

export type Match = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  size: number;
  lastModified: number;
  kind: string;
  storageClass: string | null;
  thumb: boolean;
  tags: number[];
};

function rulesWhere(rules: Rules, at: number): Scope {
  const parts: string[] = ["substr(o.key, 1, 6) != '.drey/'"];
  const args: (string | number)[] = [];
  for (const id of rules.tags ?? []) {
    parts.push("exists (select 1 from file_tags ft where ft.bucket_id = o.bucket_id and ft.key = o.key and ft.tag_id = ?)");
    args.push(id);
  }
  if (rules.kind) (parts.push("o.kind = ?"), args.push(rules.kind));
  if (rules.nameContains) (parts.push("instr(lower(o.name), lower(?)) > 0"), args.push(rules.nameContains));
  if (rules.modifiedWithinDays) (parts.push("o.last_modified >= ?"), args.push(at - rules.modifiedWithinDays * DAY));
  if (rules.sizeOver !== undefined) (parts.push("o.size > ?"), args.push(rules.sizeOver));
  if (rules.where) {
    parts.push("o.bucket_id = ?");
    args.push(rules.where.bucket);
    if (rules.where.prefix) (parts.push("o.key >= ? and o.key < ?"), args.push(rules.where.prefix, rangeEnd(rules.where.prefix)));
  }
  return { sql: parts.join(" and "), args };
}

export function matchRules(p: Principal, rules: Rules, opts: { limit?: number; countOnly?: boolean } = {}): { items: Match[]; total: number; bytes: number } {
  const scope = scopeSql(p);
  if (!scope) return { items: [], total: 0, bytes: 0 };
  const r = rulesWhere(rules, now());
  const where = `${scope.sql} and ${r.sql}`;
  const args = [...scope.args, ...r.args];
  const totals = getDb().prepare(`select count(*) as n, coalesce(sum(o.size), 0) as bytes from objects o where ${where}`).get(...args) as { n: number; bytes: number };
  if (opts.countOnly) return { items: [], total: totals.n, bytes: totals.bytes };
  const rows = getDb()
    .prepare(
      `select o.bucket_id, b.name as bucket_name, o.key, o.name, o.size, o.last_modified, o.kind, o.storage_class, o.thumb
       from objects o join buckets b on b.id = o.bucket_id where ${where}
       order by o.last_modified desc, o.key limit ?`,
    )
    .all(...args, Math.min(opts.limit ?? MATCH_LIMIT, MATCH_LIMIT)) as {
    bucket_id: number;
    bucket_name: string;
    key: string;
    name: string;
    size: number;
    last_modified: number;
    kind: string;
    storage_class: string | null;
    thumb: string | null;
  }[];
  const tagMap = tagsForFiles(rows.map((r) => ({ bucketId: r.bucket_id, key: r.key })));
  return {
    total: totals.n,
    bytes: totals.bytes,
    items: rows.map((o) => ({
      bucketId: o.bucket_id,
      bucketName: o.bucket_name,
      key: o.key,
      name: o.name,
      size: o.size,
      lastModified: o.last_modified,
      kind: o.kind,
      storageClass: o.storage_class,
      thumb: !!o.thumb && !["fail", "none"].includes(o.thumb),
      tags: tagMap.get(`${o.bucket_id}:${o.key}`) ?? [],
    })),
  };
}

export function tagsForFiles(files: { bucketId: number; key: string }[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const byBucket = new Map<number, string[]>();
  for (const f of files) byBucket.set(f.bucketId, [...(byBucket.get(f.bucketId) ?? []), f.key]);
  for (const [bucketId, keys] of byBucket) {
    const tagged = getDb()
      .prepare("select key, tag_id from file_tags where bucket_id = ? and key in (select value from json_each(?)) order by created_at")
      .all(bucketId, JSON.stringify(keys)) as { key: string; tag_id: number }[];
    for (const t of tagged) out.set(`${bucketId}:${t.key}`, [...(out.get(`${bucketId}:${t.key}`) ?? []), t.tag_id]);
  }
  return out;
}

// Tag ids go only to signed-in people; links and tokens never see tags.
export function withTags<T extends { bucketId: number; key: string; folder?: boolean }>(p: Principal, items: T[]): (T & { tags?: number[] })[] {
  if (p.type !== "owner" && p.type !== "guest") return items;
  const map = tagsForFiles(items.filter((i) => !i.folder && !i.key.endsWith("/")));
  return items.map((i) => (i.folder || i.key.endsWith("/") ? i : { ...i, tags: map.get(`${i.bucketId}:${i.key}`) ?? [] }));
}

export function photoTagCounts(p: Principal, bucketId?: number | null): { id: number; count: number }[] {
  if (p.type !== "owner" && p.type !== "guest") return [];
  const scope = scopeSql(p);
  if (!scope) return [];
  const rows = getDb()
    .prepare(
      `select ft.tag_id as id, count(*) as count from file_tags ft join objects o on o.bucket_id = ft.bucket_id and o.key = ft.key
       where o.kind in ('image', 'video') and ${scope.sql}${bucketId ? " and o.bucket_id = ?" : ""} group by ft.tag_id order by count desc`,
    )
    .all(...scope.args, ...(bucketId ? [bucketId] : [])) as { id: number; count: number }[];
  return rows;
}

export function tagNames(ids: number[]): string[] {
  if (!ids.length) return [];
  const rows = getDb().prepare("select id, name from tags where id in (select value from json_each(?))").all(JSON.stringify(ids)) as { id: number; name: string }[];
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return ids.map((id) => byId.get(id)).filter((n): n is string => !!n);
}

export function creatableStorages(p: Principal): { id: number; name: string }[] {
  const all = getDb().prepare("select id, name from buckets order by name collate nocase").all() as { id: number; name: string }[];
  if (p.type === "owner") return all;
  if (p.type !== "guest") return [];
  return all.filter((b) => canCreateTags(p, b.id));
}

export function wherePlaces(p: Principal): Place[] {
  const names = new Map((getDb().prepare("select id, name from buckets order by name collate nocase").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
  if (p.type === "owner") return [...names].map(([bucketId, bucketName]) => ({ bucketId, bucketName, prefix: "" }));
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const s of sharesOf(p)) {
    if (s.target_type === "file" || !names.has(s.bucket_id)) continue;
    const prefix = s.target_type === "bucket" ? "" : s.target;
    const id = `${s.bucket_id}:${prefix}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ bucketId: s.bucket_id, bucketName: names.get(s.bucket_id)!, prefix });
  }
  return out.sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.prefix.localeCompare(b.prefix));
}

export function whereFolders(p: Principal, bucketId: number, prefix: string): { prefix: string; name: string }[] {
  if (!can(roleAt(p, bucketId, prefix), "read")) throw notFound("This folder isn't shared with you.");
  return getDb()
    .prepare("select prefix, name from folders where bucket_id = ? and parent = ? and substr(prefix, 1, 6) != '.drey/' order by name collate nocase limit 500")
    .all(bucketId, prefix) as { prefix: string; name: string }[];
}

function smartRow(userId: number, id: number): SmartRow {
  const row = getDb().prepare("select * from smart_folders where id = ? and user_id = ?").get(id, userId) as SmartRow | undefined;
  if (!row) throw notFound("This smart folder doesn't exist any more.");
  return row;
}

function cleanFolderName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) throw badRequest("Give the smart folder a name.", "name");
  if (name.length > 60) throw badRequest("Keep the name to 60 characters or fewer.", "name");
  return name;
}

function smartJson(p: Principal, row: SmartRow): SmartFolder {
  const rules = parseRules(row.rules);
  const counts = Object.keys(rules).length ? matchRules(p, rules, { countOnly: true }) : { total: 0, bytes: 0 };
  return { id: row.id, name: row.name, rules, place: placeOf(rules.where), count: counts.total, bytes: counts.bytes, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function listSmartFolders(p: Principal, userId: number): SmartFolder[] {
  const rows = getDb().prepare("select * from smart_folders where user_id = ? order by name collate nocase").all(userId) as SmartRow[];
  return rows.map((r) => smartJson(p, r));
}

export function getSmartFolder(p: Principal, userId: number, id: number): SmartFolder {
  return smartJson(p, smartRow(userId, id));
}

export function createSmartFolder(p: Principal, userId: number, input: { name: unknown; rules: unknown }): SmartFolder {
  const name = cleanFolderName(input.name);
  const rules = validateRules(p, input.rules);
  const n = (getDb().prepare("select count(*) as n from smart_folders where user_id = ?").get(userId) as { n: number }).n;
  if (n >= MAX_SMART_FOLDERS) throw badRequest(`You can have up to ${MAX_SMART_FOLDERS} smart folders.`);
  const at = now();
  const r = getDb().prepare("insert into smart_folders (user_id, name, rules, created_at, updated_at) values (?, ?, ?, ?, ?)").run(userId, name, JSON.stringify(rules), at, at);
  return getSmartFolder(p, userId, Number(r.lastInsertRowid));
}

export function updateSmartFolder(p: Principal, userId: number, id: number, input: { name?: unknown; rules?: unknown }): SmartFolder {
  const row = smartRow(userId, id);
  const name = input.name === undefined ? row.name : cleanFolderName(input.name);
  const rules = input.rules === undefined ? parseRules(row.rules) : validateRules(p, input.rules);
  getDb().prepare("update smart_folders set name = ?, rules = ?, updated_at = ? where id = ?").run(name, JSON.stringify(rules), now(), id);
  return getSmartFolder(p, userId, id);
}

export function deleteSmartFolder(userId: number, id: number) {
  smartRow(userId, id);
  getDb().prepare("delete from smart_folders where id = ?").run(id);
}

export function smartFolderRules(userId: number, id: number): Rules {
  return parseRules(smartRow(userId, id).rules);
}
