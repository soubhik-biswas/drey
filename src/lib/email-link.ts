import { getDb, getMeta, now, setMeta, tx } from "./db";
import { randomToken, sha256 } from "./crypto";
import { dreyName, getUser, getUserByEmail, passkeyCount, validateEmail, type User } from "./auth";
import { getSettings } from "./settings";
import { formatWhen } from "@/client/format";
import { mailEnabled, sendMail } from "./mail";
import { publicUrl } from "./config";
import { badRequest, HttpError } from "./errors";

export const EMAIL_LINK_MINUTES = 15;
const TTL = EMAIL_LINK_MINUTES * 60_000;
const WINDOW = 15 * 60_000;
const PER_EMAIL = 3;
const PER_IP = 10;

type Sender = (to: string, subject: string, text: string) => Promise<boolean>;
let sender: Sender = sendMail;

export function setEmailLinkSender(fn: Sender | null) {
  sender = fn ?? sendMail;
}

export function emailLinksAllowed(): boolean {
  return getMeta("email_links") !== "off";
}

export function setEmailLinksAllowed(on: boolean) {
  setMeta("email_links", on ? "on" : "off");
}

// Anyone can ask for a link, so its address must never come from request headers.
export function emailLinksAvailable(): boolean {
  return emailLinksAllowed() && mailEnabled() && !!process.env.DREY_PUBLIC_URL;
}

const hits = new Map<string, number[]>();

export function clearEmailLinkLimits() {
  hits.clear();
}

function recent(key: string): number[] {
  if (hits.size > 10_000) sweep();
  const cutoff = now() - WINDOW;
  const list = (hits.get(key) ?? []).filter((t) => t > cutoff);
  if (list.length) hits.set(key, list);
  else hits.delete(key);
  return list;
}

function sweep() {
  const cutoff = now() - WINDOW;
  for (const [key, list] of hits) if (!list.some((t) => t > cutoff)) hits.delete(key);
}

function deliver(to: string, subject: string, text: string) {
  sender(to, subject, text).catch((err) => console.error("[drey] sign-in email failed:", (err as Error).message));
}

function takeSlot(email: string, ip: string) {
  const byEmail = recent(`e|${email}`);
  const byIp = recent(`i|${ip}`);
  if (byEmail.length >= PER_EMAIL || byIp.length >= PER_IP) {
    throw new HttpError(429, "Too many sign-in links were asked for. Wait 15 minutes, or use your password.", "rate_limited");
  }
  hits.set(`e|${email}`, [...byEmail, now()]);
  hits.set(`i|${ip}`, [...byIp, now()]);
}

export function passkeyRequired(user: User): boolean {
  const policy = getSettings().passkeys;
  return (user.role === "owner" ? policy.owner : policy.guests) && passkeyCount(user.id) > 0;
}

export function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || next.length > 512) return null;
  // Browsers drop tabs and newlines and read a backslash as a slash, so "/\t/evil.test" would leave the site.
  return next.startsWith("/") && !next.startsWith("//") && !/[\\\x00-\x1f\x7f]/.test(next) ? next : null;
}

export function requestEmailLink(input: { email: unknown; ip: string; next?: unknown }): { expiresAt: number } {
  if (!emailLinksAvailable()) throw new HttpError(404, "Email sign-in links aren't turned on here. Use your passkey or password.", "email_links_off");
  const email = validateEmail(input.email);
  takeSlot(email, input.ip);
  const at = now();
  const expiresAt = at + TTL;
  const d = getDb();
  d.prepare("delete from email_links where expires_at < ?").run(at - 86400_000);
  const user = getUserByEmail(email);
  if (!user) return { expiresAt };
  const name = dreyName();
  const base = publicUrl();
  if (passkeyRequired(user)) {
    deliver(
      user.email,
      `Sign in to ${name} with your passkey`,
      `Hi ${user.name},\n\nSomeone asked for a sign-in link for your account on ${name}. This account signs in with its passkey, so no link was made.\n\nOpen ${base}/signin and choose Continue with passkey.\n\nIf it wasn't you, you can ignore this email.`,
    );
    return { expiresAt };
  }
  const token = randomToken();
  tx(() => {
    d.prepare("update email_links set used_at = ? where user_id = ? and used_at is null").run(at, user.id);
    d.prepare("insert into email_links (token_hash, user_id, created_at, expires_at, next) values (?, ?, ?, ?, ?)").run(
      sha256(token),
      user.id,
      at,
      expiresAt,
      safeNext(input.next),
    );
  });
  deliver(
    user.email,
    `Sign in to ${name}`,
    `Hi ${user.name},\n\nUse this link to sign in to ${name}. It works once, until ${formatWhen(expiresAt, { timeZone: getSettings().timeZone, relative: false, style: "sentence" })}:\n${base}/signin/link/${token}\n\nIf you didn't ask for it, you can ignore this email. Nobody can sign in without the link.`,
  );
  return { expiresAt };
}

type LinkRow = { user_id: number; expires_at: number; used_at: number | null; next: string | null };

function liveRow(token: string): LinkRow | null {
  if (typeof token !== "string" || !token || token.length > 200) return null;
  const row = getDb().prepare("select user_id, expires_at, used_at, next from email_links where token_hash = ?").get(sha256(token)) as LinkRow | undefined;
  if (!row || row.used_at || row.expires_at < now() || !emailLinksAllowed()) return null;
  return row;
}

export function emailLinkInfo(token: string): { user: User; expiresAt: number; passkeyRequired: boolean } | null {
  const row = liveRow(token);
  const user = row && getUser(row.user_id);
  if (!row || !user) return null;
  return { user, expiresAt: row.expires_at, passkeyRequired: passkeyRequired(user) };
}

export function redeemEmailLink(token: string): { user: User; next: string | null } {
  return tx(() => {
    const row = liveRow(token);
    const user = row && getUser(row.user_id);
    if (!row || !user) throw badRequest("This sign-in link has ended or was already used. Ask for a new one.", "link_invalid");
    if (passkeyRequired(user)) throw new HttpError(401, "This account has to sign in with its passkey.", "passkey_required");
    const r = getDb().prepare("update email_links set used_at = ? where token_hash = ? and used_at is null").run(now(), sha256(token));
    if (Number(r.changes) !== 1) throw badRequest("This sign-in link has ended or was already used. Ask for a new one.", "link_invalid");
    return { user, next: row.next };
  });
}
