import crypto from "node:crypto";
import { getDb, getMeta, now, setMeta, tx } from "./db";
import { decrypt, encrypt, randomToken, sha256, sign, unsign } from "./crypto";
import { badRequest, forbidden, HttpError, unauthorized } from "./errors";
import { dreyName, getUser, passkeyCount, type User } from "./auth";
import { activeSharesForUser } from "./access";
import { exemptionEndedAt, isExempt } from "./two-step-exempt";

export const STEP_MS = 30_000;
export const TRUST_COOKIE = "drey_trust";
export const TRUST_DAYS = 30;
export const RECOVERY_CODE_COUNT = 10;
export const GRACE_CHOICES = [0, 3, 7, 14, 30] as const;
export const POLICIES = ["off", "owner", "editors", "everyone"] as const;
export type Policy = (typeof POLICIES)[number];

const TICKET_MINUTES = 10;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

type Row = {
  user_id: number;
  secret_enc: string;
  enabled_at: number | null;
  created_at: number;
  last_step: number;
  failed_count: number;
  failed_until: number | null;
};

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = BASE32.indexOf(ch);
    if (i < 0) throw new Error("Not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 15;
  const bin = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

export const stepAt = (at: number) => Math.floor(at / STEP_MS);

export function totpCode(secretBase32: string, at = now()): string {
  return hotp(base32Decode(secretBase32), stepAt(at));
}

function matchStep(secret: Buffer, code: string, at: number, lastStep: number): number | "replay" | null {
  const current = stepAt(at);
  let replay = false;
  for (const step of [current - 1, current, current + 1]) {
    const expected = Buffer.from(hotp(secret, step));
    if (expected.length === code.length && crypto.timingSafeEqual(expected, Buffer.from(code))) {
      if (step <= lastStep) replay = true;
      else return step;
    }
  }
  return replay ? "replay" : null;
}

const cleanCode = (code: unknown) => (typeof code === "string" ? code.replace(/[\s-]/g, "") : "");
const cleanRecovery = (code: unknown) => (typeof code === "string" ? code.toUpperCase().replace(/[^0-9A-Z]/g, "") : "");
const recoveryHash = (userId: number, code: string) => sha256(`drey-recovery:${userId}:${code}`);

function row(userId: number): Row | null {
  return (getDb().prepare("select * from two_step where user_id = ?").get(userId) as Row | undefined) ?? null;
}

export function isEnabled(userId: number): boolean {
  return !!row(userId)?.enabled_at;
}

function secretOf(r: Row): Buffer {
  return base32Decode(decrypt(r.secret_enc));
}

function guard(r: Row) {
  if (r.failed_until && r.failed_until > now() && r.failed_count >= MAX_FAILS) {
    throw new HttpError(429, "Too many wrong codes. Wait 15 minutes and try again.", "rate_limited");
  }
}

function recordFailure(r: Row) {
  const fresh = !r.failed_until || r.failed_until < now();
  const count = fresh ? 1 : r.failed_count + 1;
  // The lockout runs a full 15 minutes from the try that triggers it.
  const until = fresh || count >= MAX_FAILS ? now() + LOCK_MS : r.failed_until;
  getDb().prepare("update two_step set failed_count = ?, failed_until = ? where user_id = ?").run(count, until, r.user_id);
}

function clearFailures(userId: number) {
  getDb().prepare("update two_step set failed_count = 0, failed_until = null where user_id = ?").run(userId);
}

function newRecoveryCodes(userId: number): string[] {
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    let c = "";
    for (let j = 0; j < 8; j++) c += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
    codes.push(`${c.slice(0, 4)}-${c.slice(4)}`);
  }
  const d = getDb();
  d.prepare("delete from recovery_codes where user_id = ?").run(userId);
  const insert = d.prepare("insert into recovery_codes (user_id, code_hash, created_at) values (?, ?, ?)");
  for (const c of codes) insert.run(userId, recoveryHash(userId, cleanRecovery(c)), now());
  return codes;
}

export type Proof = { code?: unknown; recoveryCode?: unknown };
export type ProofMethod = "code" | "recovery code";

// Checks a 6-digit code or a recovery code, counting failures towards the lockout.
export function verifyProof(userId: number, proof: Proof, meta: { ip?: string; userAgent?: string } = {}): ProofMethod {
  const r = row(userId);
  if (!r?.enabled_at) throw badRequest("Two-step sign-in isn't on for this account.");
  guard(r);
  const recovery = cleanRecovery(proof.recoveryCode);
  if (recovery) {
    const hit = getDb()
      .prepare("select id from recovery_codes where user_id = ? and code_hash = ? and used_at is null")
      .get(userId, recoveryHash(userId, recovery)) as { id: number } | undefined;
    if (!hit) {
      recordFailure(r);
      throw unauthorized("That recovery code isn't right, or it was already used.");
    }
    getDb()
      .prepare("update recovery_codes set used_at = ?, used_ip = ?, used_agent = ? where id = ?")
      .run(now(), meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null, hit.id);
    clearFailures(userId);
    return "recovery code";
  }
  const code = cleanCode(proof.code);
  if (!/^\d{6}$/.test(code)) throw badRequest("Enter the 6-digit code from your authenticator app.");
  const step = matchStep(secretOf(r), code, now(), r.last_step);
  if (step === "replay") {
    recordFailure(r);
    throw unauthorized("That code was already used. Wait for the next one in your app.");
  }
  if (step === null) {
    recordFailure(r);
    throw unauthorized("That code isn't right. Check the time on your phone and try the newest code.");
  }
  getDb().prepare("update two_step set last_step = ?, failed_count = 0, failed_until = null where user_id = ?").run(step, userId);
  return "code";
}

export function startEnrolment(user: User) {
  const existing = row(user.id);
  if (existing?.enabled_at) throw badRequest("Two-step sign-in is already on.");
  const secret = base32Encode(crypto.randomBytes(20));
  getDb()
    .prepare(
      `insert into two_step (user_id, secret_enc, enabled_at, created_at, last_step) values (?, ?, null, ?, 0)
       on conflict(user_id) do update set secret_enc = excluded.secret_enc, enabled_at = null, created_at = excluded.created_at, last_step = 0, failed_count = 0, failed_until = null`,
    )
    .run(user.id, encrypt(secret), now());
  const issuer = dreyName();
  const label = encodeURIComponent(`${issuer}:${user.email}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  return { secret, uri };
}

export function confirmEnrolment(user: User, codeInput: unknown): string[] {
  const r = row(user.id);
  if (!r) throw badRequest("Start the setup again.", "two_step_not_started");
  if (r.enabled_at) throw badRequest("Two-step sign-in is already on.");
  guard(r);
  const code = cleanCode(codeInput);
  if (!/^\d{6}$/.test(code)) throw badRequest("Enter the 6-digit code from your authenticator app.");
  const step = matchStep(secretOf(r), code, now(), r.last_step);
  if (typeof step !== "number") {
    recordFailure(r);
    throw unauthorized("That code isn't right. Check the time on your phone and try the newest code.");
  }
  return tx(() => {
    getDb().prepare("update two_step set enabled_at = ?, last_step = ?, failed_count = 0, failed_until = null where user_id = ?").run(now(), step, user.id);
    return newRecoveryCodes(user.id);
  });
}

export function cancelEnrolment(userId: number) {
  getDb().prepare("delete from two_step where user_id = ? and enabled_at is null").run(userId);
}

export function turnOff(user: User, proof: Proof, meta?: { ip?: string; userAgent?: string }) {
  if (requiredFor(user)) {
    throw forbidden(
      user.role === "owner"
        ? "Your two-step policy covers you. Change it in Settings before turning this off."
        : "The owner asks everyone with your access to use two-step sign-in, so it has to stay on.",
    );
  }
  verifyProof(user.id, proof, meta);
  removeTwoStep(user.id);
}

export function removeTwoStep(userId: number) {
  tx(() => {
    getDb().prepare("delete from two_step where user_id = ?").run(userId);
    getDb().prepare("delete from recovery_codes where user_id = ?").run(userId);
  });
}

export function regenerateCodes(user: User, proof: Proof, meta?: { ip?: string; userAgent?: string }): string[] {
  verifyProof(user.id, proof, meta);
  return tx(() => newRecoveryCodes(user.id));
}

export type FirstStep = "password" | "email";

export function issueTicket(userId: number, first: FirstStep = "password"): string {
  const ticket = randomToken();
  getDb().prepare("delete from challenges where purpose = 'two-step' and expires_at < ?").run(now());
  getDb()
    .prepare("insert into challenges (id, challenge, user_id, purpose, expires_at) values (?, ?, ?, 'two-step', ?)")
    .run(sha256(ticket), first, userId, now() + TICKET_MINUTES * 60_000);
  return ticket;
}

export function ticketInfo(ticket: unknown): { user: User; first: FirstStep } {
  const id = typeof ticket === "string" && ticket ? sha256(ticket) : "";
  const r = getDb().prepare("select user_id, challenge, expires_at from challenges where id = ? and purpose = 'two-step'").get(id) as
    | { user_id: number; challenge: string; expires_at: number }
    | undefined;
  const user = r && r.expires_at > now() ? getUser(r.user_id) : null;
  if (!r || !user) throw new HttpError(401, "This sign-in took too long. Enter your password again.", "two_step_expired");
  return { user, first: r.challenge === "email" ? "email" : "password" };
}

export function ticketUser(ticket: unknown): User {
  return ticketInfo(ticket).user;
}

export function useTicket(ticket: string) {
  getDb().prepare("delete from challenges where id = ? and purpose = 'two-step'").run(sha256(ticket));
}

export function trustValue(userId: number): string | null {
  const r = row(userId);
  if (!r?.enabled_at) return null;
  return sign(`${userId}.${now() + TRUST_DAYS * 86400_000}.${r.enabled_at}`);
}

export function isTrusted(userId: number, cookie: string | undefined): boolean {
  const value = cookie ? unsign(cookie) : null;
  if (!value) return false;
  const [id, until, enabledAt] = value.split(".").map(Number);
  const r = row(userId);
  return id === userId && until > now() && !!r?.enabled_at && r.enabled_at === enabledAt;
}

export function getPolicy(): { policy: Policy; graceDays: number; since: number } {
  const raw = getMeta("two_step_policy") as Policy | null;
  const grace = Number(getMeta("two_step_grace_days"));
  return {
    policy: raw && (POLICIES as readonly string[]).includes(raw) ? raw : "off",
    graceDays: (GRACE_CHOICES as readonly number[]).includes(grace) ? grace : 7,
    since: Number(getMeta("two_step_since")) || 0,
  };
}

const RANK: Record<Policy, number> = { off: 0, owner: 1, editors: 2, everyone: 3 };

export function setPolicy(owner: User, input: { policy?: unknown; graceDays?: unknown }) {
  const current = getPolicy();
  const policy = input.policy === undefined ? current.policy : (input.policy as Policy);
  if (!(POLICIES as readonly string[]).includes(policy)) throw badRequest("Pick who has to use two-step sign-in.");
  const graceDays = input.graceDays === undefined ? current.graceDays : Number(input.graceDays);
  if (!(GRACE_CHOICES as readonly number[]).includes(graceDays)) throw badRequest("Pick 0, 3, 7, 14 or 30 days.");
  if (policy !== "off" && !isEnabled(owner.id)) {
    throw badRequest("Turn on two-step sign-in for your own account first.", "owner_two_step_off");
  }
  setMeta("two_step_policy", policy);
  setMeta("two_step_grace_days", String(graceDays));
  if (RANK[policy] > RANK[current.policy]) setMeta("two_step_since", String(now()));
  return getPolicy();
}

function coveredByPolicy(user: User): boolean {
  const { policy } = getPolicy();
  if (policy === "off") return false;
  if (user.role === "owner") return true;
  if (policy === "everyone") return true;
  if (policy === "editors") return activeSharesForUser(user.id).some((s) => s.role === "editor");
  return false;
}

export function requiredFor(user: User): boolean {
  return coveredByPolicy(user) && (user.role === "owner" || !isExempt(user.id));
}

export function deviceLabel(ua: string | null): string | null {
  if (!ua) return null;
  if (/iPhone/.test(ua)) return "an iPhone";
  if (/iPad/.test(ua)) return "an iPad";
  if (/Android/.test(ua)) return "an Android phone";
  if (/Macintosh|Mac OS X/.test(ua)) return "a Mac";
  if (/Windows/.test(ua)) return "a Windows computer";
  if (/CrOS/.test(ua)) return "a Chromebook";
  if (/Linux/.test(ua)) return "a Linux computer";
  return null;
}

// A passkey proves something you have and something you are, so a passkey sign-in meets the policy on its own.
export const passkeySession = (user: User) => user.session_method === "passkey";

export function statusFor(user: User) {
  const r = row(user.id);
  const enabled = !!r?.enabled_at;
  const covered = coveredByPolicy(user);
  const exempt = user.role !== "owner" && covered && isExempt(user.id);
  const required = covered && !exempt;
  const { policy, since, graceDays } = getPolicy();
  let coveredFrom = Math.max(since, user.created_at, (user.role !== "owner" && exemptionEndedAt(user.id)) || 0);
  if (required && policy === "editors" && user.role !== "owner") {
    const editorSince = Math.min(...activeSharesForUser(user.id).filter((s) => s.role === "editor").map((s) => s.created_at));
    coveredFrom = Math.max(coveredFrom, editorSince);
  }
  const deadline = required && !enabled ? coveredFrom + graceDays * 86400_000 : null;
  const codes = enabled
    ? (getDb().prepare("select used_at, used_agent from recovery_codes where user_id = ? order by created_at, id").all(user.id) as { used_at: number | null; used_agent: string | null }[])
    : [];
  return {
    enabled,
    enabledAt: r?.enabled_at ?? null,
    pending: !!r && !r.enabled_at,
    required,
    deadline,
    blocked: user.role !== "owner" && deadline !== null && deadline <= now() && !passkeySession(user),
    exempt,
    passkeySession: passkeySession(user),
    signedInWith: user.session_method ?? null,
    recovery: {
      total: codes.length,
      left: codes.filter((c) => !c.used_at).length,
      used: codes
        .filter((c) => c.used_at)
        .map((c) => ({ at: c.used_at as number, device: deviceLabel(c.used_agent) }))
        .sort((a, b) => b.at - a.at),
    },
  };
}

// Once the grace period ends, people who must use two-step can only reach their own account pages.
export function enforceTwoStep(user: User | null, path: string[]) {
  if (!user || user.role === "owner" || passkeySession(user)) return;
  if (path[0] === "auth" || path[0] === "state" || path[0] === "me") return;
  if (!requiredFor(user) || isEnabled(user.id)) return;
  const { deadline, blocked } = statusFor(user);
  if (blocked && deadline !== null) {
    throw new HttpError(403, "Turn on two-step sign-in in My account to keep using Drey.", "two_step_required");
  }
}

export function peopleStatus() {
  const users = getDb().prepare("select id, email, name, role, created_at, last_seen_at from users order by role desc, name collate nocase").all() as User[];
  return users.map((u) => {
    const s = statusFor(u);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      enabled: s.enabled,
      required: s.required,
      deadline: s.deadline,
      exempt: u.role !== "owner" && isExempt(u.id),
      passkey: passkeyCount(u.id) > 0,
    };
  });
}
