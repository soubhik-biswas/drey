import { getDb, getMeta, now, setMeta, tx } from "./db";
import { hashPassword, randomToken, sha256, verifyPassword } from "./crypto";
import { badRequest, conflict, forbidden, HttpError, unauthorized } from "./errors";
import { getSettings } from "./settings";

export type User = {
  id: number;
  email: string;
  name: string;
  role: "owner" | "guest";
  created_at: number;
  last_seen_at: number | null;
  session_method?: SignInMethod | null;
};

export const SIGN_IN_METHODS = ["password", "passkey", "email", "password+code", "email+code"] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];
export const asSignInMethod = (v: unknown): SignInMethod | null => ((SIGN_IN_METHODS as readonly unknown[]).includes(v) ? (v as SignInMethod) : null);

export const SESSION_COOKIE = "drey_session";
export const sessionDays = () => getSettings().sessionDays;
const USER_COLS = "id, email, name, role, created_at, last_seen_at";

export function validatePassword(password: unknown): string {
  if (typeof password !== "string" || password.length < 12) throw badRequest("Passwords need at least 12 characters.");
  if (password.length > 512) throw badRequest("That password is too long.");
  return password;
}

export function validateEmail(email: unknown): string {
  const e = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) throw badRequest("Enter a valid email address.");
  return e;
}

export function getUser(id: number): User | null {
  return (getDb().prepare(`select ${USER_COLS} from users where id = ?`).get(id) as User | undefined) ?? null;
}

export function getUserByEmail(email: string): User | null {
  return (getDb().prepare(`select ${USER_COLS} from users where email = ?`).get(email) as User | undefined) ?? null;
}

export function getOwner(): User | null {
  return (getDb().prepare(`select ${USER_COLS} from users where role = 'owner' limit 1`).get() as User | undefined) ?? null;
}

export function dreyName(): string {
  return getMeta("drey_name") || "Drey";
}

export function createOwner(input: { name: string; email: string; password: string; dreyName: string }): User {
  const name = input.name?.trim();
  if (!name) throw badRequest("Enter your name.");
  const email = validateEmail(input.email);
  const password = validatePassword(input.password);
  const title = input.dreyName?.trim() || "Drey";
  return tx(() => {
    if (getOwner()) throw forbidden("Setup is already finished. Sign in instead.");
    const r = getDb()
      .prepare("insert into users (email, name, role, password_hash, created_at) values (?, ?, 'owner', ?, ?)")
      .run(email, name, hashPassword(password), now());
    setMeta("drey_name", title.slice(0, 80));
    return getUser(Number(r.lastInsertRowid))!;
  });
}

export function createGuest(input: { email: string; name: string; password: string }): User {
  const email = validateEmail(input.email);
  const name = input.name?.trim();
  if (!name) throw badRequest("Enter your name.");
  const password = validatePassword(input.password);
  if (getUserByEmail(email)) throw conflict("There's already an account for this email. Sign in instead.", "exists");
  const r = getDb()
    .prepare("insert into users (email, name, role, password_hash, created_at) values (?, ?, 'guest', ?, ?)")
    .run(email, name, hashPassword(password), now());
  return getUser(Number(r.lastInsertRowid))!;
}

export function setPassword(userId: number, password: string) {
  getDb().prepare("update users set password_hash = ? where id = ?").run(hashPassword(validatePassword(password)), userId);
}

export function checkPassword(userId: number, password: string): boolean {
  const row = getDb().prepare("select password_hash from users where id = ?").get(userId) as { password_hash: string } | undefined;
  return verifyPassword(password, row?.password_hash);
}

const attempts = new Map<string, { count: number; until: number }>();

function throttle(key: string) {
  const a = attempts.get(key);
  if (a && a.until > now() && a.count >= 8) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.", "rate_limited");
}

function failed(key: string) {
  const a = attempts.get(key);
  if (!a || a.until < now()) attempts.set(key, { count: 1, until: now() + 15 * 60_000 });
  else a.count++;
}

export function signInWithPassword(emailInput: string, password: string, ip: string): User {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  const key = `${ip}|${email}`;
  throttle(key);
  const row = getDb().prepare(`select ${USER_COLS}, password_hash from users where email = ?`).get(email) as
    | (User & { password_hash: string })
    | undefined;
  if (!row || !verifyPassword(String(password ?? ""), row.password_hash)) {
    failed(key);
    throw unauthorized("That email and password don't match.");
  }
  attempts.delete(key);
  const { password_hash: _ignored, ...user } = row;
  const policy = getSettings().passkeys;
  if ((user.role === "owner" ? policy.owner : policy.guests) && passkeyCount(user.id) > 0) {
    throw unauthorized("This account has to sign in with its passkey.");
  }
  return user;
}

export function createSession(userId: number, ip?: string, userAgent?: string, method?: SignInMethod | null): string {
  const token = randomToken();
  getDb()
    .prepare("insert into sessions (id, public_id, user_id, created_at, last_seen_at, expires_at, ip, user_agent, method) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(sha256(token), randomToken(16), userId, now(), now(), now() + sessionDays() * 86400_000, ip ?? null, userAgent?.slice(0, 300) ?? null, method ?? null);
  getDb().prepare("update users set last_seen_at = ? where id = ?").run(now(), userId);
  return token;
}

export function destroySession(token: string | undefined) {
  if (token) getDb().prepare("delete from sessions where id = ?").run(sha256(token));
}

export function destroyUserSessions(userId: number) {
  getDb().prepare("delete from sessions where user_id = ?").run(userId);
}

export function userFromSession(token: string | undefined): User | null {
  if (!token) return null;
  const row = getDb()
    .prepare(
      `select u.id, u.email, u.name, u.role, u.created_at, u.last_seen_at, s.id as session_id, s.expires_at, s.last_seen_at as session_seen_at, s.method as session_method
       from sessions s join users u on u.id = s.user_id where s.id = ?`,
    )
    .get(sha256(token)) as (User & { session_id: string; expires_at: number; session_seen_at: number | null }) | undefined;
  if (!row || row.expires_at < now()) return null;
  if (!row.session_seen_at || now() - row.session_seen_at > 60_000) {
    getDb().prepare("update sessions set last_seen_at = ? where id = ?").run(now(), row.session_id);
  }
  if (!row.last_seen_at || now() - row.last_seen_at > 5 * 60_000) {
    getDb().prepare("update users set last_seen_at = ? where id = ?").run(now(), row.id);
  }
  const { expires_at: _e, session_id: _s, session_seen_at: _l, ...user } = row;
  return { ...user, session_method: asSignInMethod(user.session_method) };
}

export function createResetLink(userId: number): string {
  const token = randomToken();
  getDb().prepare("insert into resets (token_hash, user_id, expires_at) values (?, ?, ?)").run(sha256(token), userId, now() + 7 * 86400_000);
  return token;
}

export function resetInfo(token: string): User | null {
  const row = getDb().prepare("select user_id, expires_at, used_at from resets where token_hash = ?").get(sha256(token)) as
    | { user_id: number; expires_at: number; used_at: number | null }
    | undefined;
  if (!row || row.used_at || row.expires_at < now()) return null;
  return getUser(row.user_id);
}

export function useResetLink(token: string, password: string): User {
  const user = resetInfo(token);
  if (!user) throw badRequest("This reset link has ended or was already used. Ask the owner for a new one.", "reset_invalid");
  validatePassword(password);
  tx(() => {
    setPassword(user.id, password);
    getDb().prepare("update resets set used_at = ? where token_hash = ?").run(now(), sha256(token));
    destroyUserSessions(user.id);
  });
  return user;
}

export function anyPasskey(): boolean {
  return !!getDb().prepare("select 1 from passkeys limit 1").get();
}

export function passkeyCount(userId: number): number {
  return (getDb().prepare("select count(*) as n from passkeys where user_id = ?").get(userId) as { n: number }).n;
}
