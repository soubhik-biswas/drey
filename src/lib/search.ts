import { getDb } from "./db";
import { scopesOf, type Principal } from "./access";
import { rangeEnd } from "./indexer";
import { getSettings } from "./settings";

export type SearchHit = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  folder: boolean;
  size: number | null;
  lastModified: number | null;
  kind: string | null;
  thumb?: boolean;
  snippet?: string;
  page?: number | null;
  match: "name" | "content";
};

function likeEscape(s: string) {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

export function scopeSql(p: Principal, keyCol: string): { sql: string; args: (string | number)[] } | null {
  const scopes = scopesOf(p);
  if (scopes === "all") return { sql: "1", args: [] };
  if (!scopes.length) return null;
  const parts: string[] = [];
  const args: (string | number)[] = [];
  for (const s of scopes) {
    if (s.type === "bucket") (parts.push("(bucket_id = ?)"), args.push(s.bucketId));
    else if (s.type === "folder") (parts.push(`(bucket_id = ? and ${keyCol} >= ? and ${keyCol} < ?)`), args.push(s.bucketId, s.target, rangeEnd(s.target)));
    else (parts.push(`(bucket_id = ? and ${keyCol} = ?)`), args.push(s.bucketId, s.target));
  }
  return { sql: "(" + parts.join(" or ") + ")", args };
}

export function ftsQuery(q: string): string {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((t) => `"${t.replaceAll('"', '""')}"*`)
    .join(" ");
}

export function search(p: Principal, q: string, opts: { bucketId?: number; kind?: string; limit?: number; since?: number } = {}): SearchHit[] {
  const query = q.trim();
  if (!query) return [];
  const scope = scopeSql(p, "key");
  if (!scope) return [];
  const limit = Math.min(opts.limit ?? 100, 300);
  const d = getDb();
  const terms = query.split(/\s+/).filter(Boolean).slice(0, 8);
  const likeParts = terms.map(() => "key like ? escape '\\'").join(" and ");
  const likeArgs = terms.map((t) => `%${likeEscape(t)}%`);
  const extra: string[] = [];
  const extraArgs: (string | number)[] = [];
  if (opts.bucketId) (extra.push("bucket_id = ?"), extraArgs.push(opts.bucketId));
  if (opts.kind) (extra.push("kind = ?"), extraArgs.push(opts.kind));
  if (opts.since) (extra.push("last_modified >= ?"), extraArgs.push(opts.since));
  const extraSql = extra.length ? " and " + extra.join(" and ") : "";

  const files = d
    .prepare(
      `select bucket_id, key, name, size, last_modified, kind, thumb from objects
       where ${likeParts} and ${scope.sql}${extraSql}
       order by (case when name like ? escape '\\' then 0 when name like ? escape '\\' then 1 else 2 end), name collate nocase, key limit ?`,
    )
    .all(...likeArgs, ...scope.args, ...extraArgs, `${likeEscape(query)}%`, `%${likeEscape(query)}%`, limit) as {
    bucket_id: number;
    key: string;
    name: string;
    size: number;
    last_modified: number;
    kind: string;
    thumb: string | null;
  }[];
  const folderScope = scopeSql(p, "prefix")!;
  const folders = opts.kind || opts.since
    ? []
    : (d
        .prepare(
          `select bucket_id, prefix, name from folders where ${terms.map(() => "prefix like ? escape '\\'").join(" and ")} and ${folderScope.sql}${opts.bucketId ? " and bucket_id = ?" : ""} order by length(prefix) limit 30`,
        )
        .all(...likeArgs, ...folderScope.args, ...(opts.bucketId ? [opts.bucketId] : [])) as { bucket_id: number; prefix: string; name: string }[]);

  const names = new Map((d.prepare("select id, name from buckets").all() as { id: number; name: string }[]).map((b) => [b.id, b.name]));
  const hits: SearchHit[] = [
    ...folders.map((f) => ({
      bucketId: f.bucket_id,
      bucketName: names.get(f.bucket_id) ?? "",
      key: f.prefix,
      name: f.name,
      folder: true,
      size: null,
      lastModified: null,
      kind: null,
      match: "name" as const,
    })),
    ...files.map((f) => ({
      bucketId: f.bucket_id,
      bucketName: names.get(f.bucket_id) ?? "",
      key: f.key,
      name: f.name,
      folder: false,
      size: f.size,
      lastModified: f.last_modified,
      kind: f.kind,
      thumb: !!f.thumb && f.thumb !== "fail" && f.thumb !== "none",
      match: "name" as const,
    })),
  ];

  if (getSettings().addons.search) {
    const seen = new Set(hits.map((h) => `${h.bucketId}:${h.key}`));
    const contentScope = scopeSql(p, "c.key")!;
    const rows = d
      .prepare(
        `select c.bucket_id, c.key, c.page, snippet(content_fts, 3, '«', '»', '…', 14) as snip, o.name, o.size, o.last_modified, o.kind
         from content_fts c join objects o on o.bucket_id = c.bucket_id and o.key = c.key
         where content_fts match ? and ${contentScope.sql.replaceAll("bucket_id", "c.bucket_id")}${opts.bucketId ? " and c.bucket_id = ?" : ""}${opts.kind ? " and o.kind = ?" : ""}${opts.since ? " and o.last_modified >= ?" : ""}
         order by rank limit ?`,
      )
      .all(ftsQuery(query), ...contentScope.args, ...(opts.bucketId ? [opts.bucketId] : []), ...(opts.kind ? [opts.kind] : []), ...(opts.since ? [opts.since] : []), 80) as {
      bucket_id: number;
      key: string;
      page: number | null;
      snip: string;
      name: string;
      size: number;
      last_modified: number;
      kind: string;
    }[];
    for (const r of rows) {
      if (seen.has(`${r.bucket_id}:${r.key}`)) continue;
      hits.push({
        bucketId: r.bucket_id,
        bucketName: names.get(r.bucket_id) ?? "",
        key: r.key,
        name: r.name,
        folder: false,
        size: r.size,
        lastModified: r.last_modified,
        kind: r.kind,
        snippet: r.snip,
        page: r.page,
        match: "content",
      });
    }
  }
  return hits;
}

export function searchCounts(p: Principal): { names: number; docs: number } {
  const scope = scopeSql(p, "key");
  if (!scope) return { names: 0, docs: 0 };
  const row = getDb()
    .prepare(`select count(*) as names, coalesce(sum(content_state = 'ok'), 0) as docs from objects where ${scope.sql}`)
    .get(...scope.args) as { names: number; docs: number };
  return { names: row.names, docs: row.docs };
}
