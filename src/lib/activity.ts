import { AsyncLocalStorage } from "node:async_hooks";
import { getDb, now } from "./db";
import { principalLabel, principalUser, type Principal } from "./access";
import { onActivity } from "./notifications";
import { emitActivity } from "./webhooks";

export const requestContext = new AsyncLocalStorage<{ source: string }>();

export function sourceOf(p: Principal | null, userAgent: string | null): string {
  if (!p) return "worker";
  if (p.type === "link") return "link";
  if (p.type === "token") return "api token";
  return /Mobile|Android|iPhone|iPad/.test(userAgent ?? "") ? "phone" : "web";
}

export function logActivity(p: Principal | null, action: string, bucketId?: number | null, key?: string | null, detail?: unknown) {
  const source = p ? (requestContext.getStore()?.source ?? sourceOf(p, null)) : "worker";
  getDb()
    .prepare("insert into activity (at, user_id, actor, action, bucket_id, key, detail, source) values (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(
      now(),
      p ? principalUser(p)?.id ?? null : null,
      p ? principalLabel(p) : "Worker",
      action,
      bucketId ?? null,
      key ?? null,
      detail === undefined ? null : JSON.stringify(detail),
      source,
    );
  try {
    onActivity(p, action, bucketId ?? null, key ?? null, detail);
  } catch (err) {
    console.error("[drey] notifications:", (err as Error).message);
  }
  try {
    const bucket = bucketId ? (getDb().prepare("select name from buckets where id = ?").get(bucketId) as { name: string } | undefined) : undefined;
    emitActivity(action, { actor: p ? principalLabel(p) : "Worker", source, storage: bucket?.name ?? null, path: key ?? null, detail: detail ?? null });
  } catch (err) {
    console.error("[drey] webhook queue:", (err as Error).message);
  }
}

export type ActivityRow = {
  id: number;
  at: number;
  user_id: number | null;
  actor: string;
  action: string;
  bucket_id: number | null;
  bucket_name: string | null;
  key: string | null;
  detail: string | null;
  source: string | null;
};

export function listActivity(opts: { before?: number; limit?: number; userId?: number; action?: string; actor?: string; from?: number; to?: number }): ActivityRow[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.before) (where.push("a.id < ?"), args.push(opts.before));
  if (opts.userId) (where.push("a.user_id = ?"), args.push(opts.userId));
  if (opts.action) (where.push("a.action like ?"), args.push(opts.action + "%"));
  if (opts.actor) (where.push("a.actor = ?"), args.push(opts.actor));
  if (opts.from !== undefined) (where.push("a.at >= ?"), args.push(opts.from));
  if (opts.to !== undefined) (where.push("a.at <= ?"), args.push(opts.to));
  const sql = `select a.*, b.name as bucket_name from activity a left join buckets b on b.id = a.bucket_id
    ${where.length ? "where " + where.join(" and ") : ""} order by a.id desc limit ?`;
  return getDb().prepare(sql).all(...args, Math.min(opts.limit ?? 100, 50_000)) as ActivityRow[];
}
