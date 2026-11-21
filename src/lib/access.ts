import { getDb, now } from "./db";
import { sha256, unsign } from "./crypto";
import { getUser, SESSION_COOKIE, userFromSession, type User } from "./auth";
import { forbidden, linkPaused, unauthorized } from "./errors";
import { isHidden } from "./paths";

export type Role = "viewer" | "uploader" | "editor" | "owner";
export type Action = "read" | "upload" | "modify" | "share" | "admin";

export const ROLE_RANK: Record<Role, number> = { viewer: 1, uploader: 2, editor: 3, owner: 4 };
const NEEDS: Record<Action, Role> = { read: "viewer", upload: "uploader", modify: "editor", share: "owner", admin: "owner" };

export type ShareRow = {
  id: number;
  bucket_id: number;
  target: string;
  target_type: "bucket" | "folder" | "file";
  kind: "user" | "link";
  user_id: number | null;
  invite_email: string | null;
  invite_token_hash: string | null;
  invite_used_at: number | null;
  link_token: string | null;
  password_hash: string | null;
  role: Exclude<Role, "owner">;
  message: string | null;
  ends_at: number;
  created_by: number;
  created_at: number;
  stopped_at: number | null;
  last_used_at?: number | null;
  allow_download?: number;
  reminded_at?: number | null;
  paused_at?: number | null;
  view_count?: number;
  download_count?: number;
  last_viewed_at?: number | null;
  stats_since?: number | null;
  group_id?: number | null;
  ended_sent_at?: number | null;
};

export type TokenRow = {
  id: number;
  name: string;
  token_hash: string;
  role: Exclude<Role, "owner">;
  bucket_id: number | null;
  prefix: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export type Principal =
  | { type: "owner"; user: User }
  | { type: "guest"; user: User; shares: ShareRow[] }
  | { type: "link"; share: ShareRow; unlocked: boolean; byOwner?: boolean }
  | { type: "token"; token: TokenRow; shares: ShareRow[] }
  | { type: "anon" };

export type RequestLike = { cookie(name: string): string | undefined; header(name: string): string | undefined };

export const linkCookieName = (shareId: number) => `drey_link_${shareId}`;

export function isActive(share: ShareRow, at = now()): boolean {
  return !share.stopped_at && share.ends_at > at;
}

export function isPaused(share: Pick<ShareRow, "kind" | "paused_at">): boolean {
  return share.kind === "link" && !!share.paused_at;
}

export function requireLinkLive(p: Principal) {
  if (p.type === "link" && isPaused(p.share)) throw linkPaused();
}

export function activeSharesForUser(userId: number): ShareRow[] {
  return getDb()
    .prepare(
      "select * from shares where (user_id = ? or group_id in (select group_id from people_group_members where user_id = ?)) and stopped_at is null and ends_at > ? order by created_at",
    )
    .all(userId, userId, now()) as ShareRow[];
}

export function shareByLinkToken(token: string): ShareRow | null {
  return (getDb().prepare("select * from shares where kind = 'link' and link_token = ?").get(token) as ShareRow | undefined) ?? null;
}

export function linkUnlockValue(share: ShareRow): string {
  return `${share.id}:${sha256(share.password_hash ?? "")}`;
}

function tokenShares(t: TokenRow): ShareRow[] {
  const ids = t.bucket_id ? [t.bucket_id] : (getDb().prepare("select id from buckets").all() as { id: number }[]).map((b) => b.id);
  return ids.map(
    (bucket_id) =>
      ({
        id: -t.id,
        bucket_id,
        target: t.bucket_id ? t.prefix : "",
        target_type: t.bucket_id && t.prefix ? "folder" : "bucket",
        kind: "link",
        role: t.role,
        ends_at: Number.MAX_SAFE_INTEGER,
        stopped_at: null,
      }) as ShareRow,
  );
}

export function principalFromToken(raw: string): Principal | null {
  const t = getDb().prepare("select * from api_tokens where token_hash = ? and revoked_at is null").get(sha256(raw)) as TokenRow | undefined;
  if (!t) return null;
  if (!t.last_used_at || now() - t.last_used_at > 60_000) getDb().prepare("update api_tokens set last_used_at = ? where id = ?").run(now(), t.id);
  return { type: "token", token: t, shares: tokenShares(t) };
}

export function principalFrom(req: RequestLike): Principal {
  const auth = req.header("authorization");
  if (auth?.startsWith("Bearer ")) return principalFromToken(auth.slice(7).trim()) ?? { type: "anon" };
  const user = userFromSession(req.cookie(SESSION_COOKIE));
  const linkToken = req.header("x-drey-link");
  if (linkToken) {
    const share = shareByLinkToken(linkToken);
    if (share && isActive(share)) {
      const cookie = req.cookie(linkCookieName(share.id));
      const unlocked = !share.password_hash || (!!cookie && unsign(cookie) === linkUnlockValue(share));
      return { type: "link", share, unlocked, byOwner: user?.role === "owner" };
    }
  }
  if (user?.role === "owner") return { type: "owner", user };
  if (user) return { type: "guest", user, shares: activeSharesForUser(user.id) };
  return { type: "anon" };
}

export function principalUser(p: Principal): User | null {
  return p.type === "owner" || p.type === "guest" ? p.user : null;
}

export function principalLabel(p: Principal): string {
  if (p.type === "owner" || p.type === "guest") return p.user.name;
  if (p.type === "link") return `Link ${p.share.link_token?.slice(0, 4) ?? ""}…`;
  if (p.type === "token") return p.token.name;
  return "Anonymous";
}

export function principalKey(p: Principal): string {
  if (p.type === "owner" || p.type === "guest") return `user:${p.user.id}`;
  if (p.type === "link") return `link:${p.share.id}`;
  if (p.type === "token") return `token:${p.token.id}`;
  return "anon";
}

export function covers(share: Pick<ShareRow, "target" | "target_type">, key: string): boolean {
  if (share.target_type === "bucket") return true;
  if (share.target_type === "folder") return key.startsWith(share.target);
  return key === share.target;
}

export function sharesOf(p: Principal): ShareRow[] {
  if (p.type === "guest" || p.type === "token") return p.shares;
  if (p.type === "link") return p.unlocked && !isPaused(p.share) ? [p.share] : [];
  return [];
}

export function roleAt(p: Principal, bucketId: number, key: string): Role | null {
  if (p.type === "owner") return "owner";
  // Drey's own files, including database backups, are never shared.
  if (isHidden(key)) return null;
  let best: Role | null = null;
  for (const s of sharesOf(p)) {
    if (s.bucket_id !== bucketId || !covers(s, key)) continue;
    if (!best || ROLE_RANK[s.role] > ROLE_RANK[best]) best = s.role;
  }
  return best;
}

export function can(role: Role | null, action: Action): boolean {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[NEEDS[action]];
}

export function requireRole(p: Principal, bucketId: number, key: string, action: Action): Role {
  if (p.type === "anon") throw unauthorized();
  requireLinkLive(p);
  if (p.type === "link" && !p.unlocked) throw unauthorized("Enter the link's password first.");
  if (p.type !== "owner" && isHidden(key)) throw forbidden("You don't have access to this.");
  const role = roleAt(p, bucketId, key);
  if (!can(role, action)) throw forbidden(action === "read" ? "You don't have access to this." : "Your role doesn't allow this.");
  touchShares(p, bucketId, key);
  return role!;
}

export function requireOwner(p: Principal): User {
  if (p.type === "owner") return p.user;
  if (p.type === "anon") throw unauthorized();
  throw forbidden("Only the owner can do this.");
}

export function requireUser(p: Principal): User {
  const u = principalUser(p);
  if (!u) throw unauthorized();
  return u;
}

export function scopesOf(p: Principal): { bucketId: number; target: string; type: ShareRow["target_type"] }[] | "all" {
  if (p.type === "owner") return "all";
  return sharesOf(p).map((s) => ({ bucketId: s.bucket_id, target: s.target, type: s.target_type }));
}

export function refreshUser(p: Principal): Principal {
  if (p.type === "guest") {
    const user = getUser(p.user.id);
    return user ? { type: "guest", user, shares: activeSharesForUser(user.id) } : { type: "anon" };
  }
  return p;
}

export function principalForUser(user: User): Principal {
  return user.role === "owner" ? { type: "owner", user } : { type: "guest", user, shares: activeSharesForUser(user.id) };
}

const touched = new Map<number, number>();

function touchShares(p: Principal, bucketId: number, key: string) {
  if ((p.type !== "guest" && p.type !== "link") || (p.type === "link" && p.byOwner)) return;
  for (const s of sharesOf(p)) {
    if (s.id < 0 || s.bucket_id !== bucketId || !covers(s, key)) continue;
    if ((touched.get(s.id) ?? 0) > now() - 5 * 60_000) continue;
    touched.set(s.id, now());
    getDb().prepare("update shares set last_used_at = ? where id = ?").run(now(), s.id);
  }
}

export function allowsDownload(p: Principal, bucketId: number, key: string): boolean {
  if (p.type !== "link") return true;
  return !!p.share.allow_download || !covers(p.share, key) || p.share.bucket_id !== bucketId;
}
