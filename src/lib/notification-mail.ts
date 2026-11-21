import { getDb, getMeta, now, setMeta } from "./db";
import { badRequest } from "./errors";
import { mailEnabled, sendMail } from "./mail";
import { getSettings } from "./settings";
import { publicUrl } from "./config";
import { dreyName } from "./auth";
import { folderHref, formatBytes, formatEnds, formatTime, formatWhen } from "@/client/format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const EMAIL_EVERY = HOUR;
const GATHER_FOR = 2 * MINUTE;
const KEEP_SENT = 30 * DAY;
const MAX_PENDING = 200;
const MAX_LINES = 20;
const MAX_FAILURES = 4;

const EMAIL_DEFAULTS: Record<string, boolean> = {
  upload: false,
  album_add: true,
  invite_accepted: false,
  share_ending: false,
  access_request: true,
  storage: true,
  budget: true,
  big_delete: true,
  guard: true,
};

const PLURAL: Record<string, string> = {
  upload: "updates about files added to your folders",
  album_add: "updates about photos added to your albums",
  invite_accepted: "invites accepted",
  share_ending: "shares ending soon",
  access_request: "requests for access",
  storage: "storage alerts",
  budget: "budget warnings",
  big_delete: "big deletions paused",
  guard: "deletions and uploads waiting for you",
};

export const URGENT_TYPES: readonly string[] = ["storage", "big_delete", "guard"];
const GATHERED: readonly string[] = ["upload", "album_add", "invite_accepted", "share_ending"];

type Payload = Record<string, unknown>;
type Role = "owner" | "guest";

export const emailOffered = (role: Role, type: string) => role === "owner" && Object.hasOwn(EMAIL_DEFAULTS, type);

// Guests get the owner's answer to what they asked for by email too; turning the notice off in Drey stops both.
const GUEST_MAIL: readonly string[] = ["guard"];

function guestMails(userId: number, role: Role, type: string): boolean {
  if (role !== "guest" || !GUEST_MAIL.includes(type)) return false;
  const row = getDb().prepare("select in_app from notification_prefs where user_id = ? and type = ?").get(userId, type) as { in_app: number } | undefined;
  return row ? row.in_app === 1 : true;
}

const mailsUser = (userId: number, role: Role, type: string) => (emailOffered(role, type) && emailChoice(userId, type)) || guestMails(userId, role, type);

export function emailChoice(userId: number, type: string): boolean {
  // The budget switch is the same one as on the Protection page.
  if (type === "budget") return getMeta("budget_email") !== "off";
  const row = getDb().prepare("select email from notification_prefs where user_id = ? and type = ?").get(userId, type) as { email: number | null } | undefined;
  return row && row.email !== null ? row.email === 1 : (EMAIL_DEFAULTS[type] ?? false);
}

export function setEmailChoice(userId: number, type: string, on: boolean, inApp: boolean) {
  if (type === "budget") {
    setMeta("budget_email", on ? "on" : "off");
    return;
  }
  getDb()
    .prepare("insert into notification_prefs (user_id, type, in_app, email) values (?, ?, ?, ?) on conflict(user_id, type) do update set email = excluded.email")
    .run(userId, type, inApp ? 1 : 0, on ? 1 : 0);
}

export type QuietHours = { on: boolean; start: number; end: number };

const QUIET_DEFAULT: QuietHours = { on: false, start: 22 * 60, end: 7 * 60 };

export function getQuietHours(): QuietHours {
  try {
    const v = JSON.parse(getMeta("notify_quiet") ?? "null") as Partial<QuietHours> | null;
    if (!v) return { ...QUIET_DEFAULT };
    const minute = (n: unknown, d: number) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1440 ? (n as number) : d);
    return { on: v.on === true, start: minute(v.start, QUIET_DEFAULT.start), end: minute(v.end, QUIET_DEFAULT.end) };
  } catch {
    return { ...QUIET_DEFAULT };
  }
}

export function setQuietHours(input: Record<string, unknown>): QuietHours {
  const q = getQuietHours();
  if ("on" in input) {
    if (typeof input.on !== "boolean") throw badRequest("Say whether quiet hours are on: true or false.");
    q.on = input.on;
  }
  for (const field of ["start", "end"] as const) {
    if (!(field in input)) continue;
    const n = input[field];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= 1440 || n % 15 !== 0) throw badRequest("Pick a time on the quarter hour.");
    q[field] = n;
  }
  if (q.start === q.end) throw badRequest("Quiet hours need different start and end times.");
  setMeta("notify_quiet", JSON.stringify(q));
  return q;
}

export function minuteOfDay(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get("hour") % 24) * 60 + get("minute");
}

export function inQuietHours(ms = now(), q = getQuietHours(), timeZone = getSettings().timeZone): boolean {
  if (!q.on || q.start === q.end) return false;
  const m = minuteOfDay(ms, timeZone);
  return q.start < q.end ? m >= q.start && m < q.end : m >= q.start || m < q.end;
}

export function quietLabel(q: QuietHours): string {
  const at = (m: number) => formatTime(Date.UTC(2026, 0, 1, Math.floor(m / 60), m % 60), { timeZone: "UTC" });
  return `${at(q.start)} to ${at(q.end)}`;
}

function wantsEmail(userId: number, type: string): boolean {
  if (!mailEnabled()) return false;
  const user = getDb().prepare("select role from users where id = ?").get(userId) as { role: Role } | undefined;
  return !!user && mailsUser(userId, user.role, type);
}

type MailRow = { id: number; user_id: number; type: string; payload: string; dedupe: string | null; created_at: number; sent_at: number | null };

export function queueEmail(userId: number, type: string, payload: Payload, opts: { dedupe?: string; within?: number; merge?: (old: Payload) => Payload } = {}): boolean {
  if (!wantsEmail(userId, type)) return false;
  const d = getDb();
  if (opts.dedupe) {
    const since = now() - (opts.within ?? DAY);
    const prior = d
      .prepare(`select * from notification_mail where user_id = ? and dedupe = ? and created_at > ? ${opts.merge ? "and sent_at is null" : ""} order by id desc limit 1`)
      .get(userId, opts.dedupe, since) as MailRow | undefined;
    if (prior && opts.merge) {
      let old: Payload = {};
      try {
        old = JSON.parse(prior.payload);
      } catch {}
      d.prepare("update notification_mail set payload = ? where id = ?").run(JSON.stringify(opts.merge(old)), prior.id);
      return true;
    }
    if (prior) return false;
  }
  d.prepare("insert into notification_mail (user_id, type, payload, dedupe, created_at) values (?, ?, ?, ?, ?)").run(userId, type, JSON.stringify(payload), opts.dedupe ?? null, now());
  d.prepare(
    `delete from notification_mail where user_id = ? and type = ? and sent_at is null and id <= (
       select id from notification_mail where user_id = ? and type = ? and sent_at is null order by id desc limit 1 offset ?)`,
  ).run(userId, type, userId, type, MAX_PENDING);
  return true;
}

const s = (v: unknown, fallback = "") => (typeof v === "string" && v ? v : fallback);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const money = (usd: number) => `$${usd.toFixed(2)}`;

function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function emailLine(type: string, p: Payload, timeZone: string): { text: string; href: string } {
  const target = s(p.targetName, s(p.bucketName, "a folder"));
  switch (type) {
    case "upload": {
      const count = n(p.count) || 1;
      return {
        text: `${s(p.actor, "Someone with your link")} added ${count > 1 ? `${count} files` : `“${s(p.lastName, "a file")}”`} to “${target}”`,
        href: folderHref(s(p.bucketName), s(p.folder, s(p.target))),
      };
    }
    case "album_add": {
      const count = n(p.count) || 1;
      const note = s(p.note);
      return {
        text: `${s(p.actor, "Someone")} added ${count > 1 ? `${count} photos and videos` : `“${s(p.lastName, "a photo")}”`} to your album “${s(p.albumName, "an album")}”${note ? ` and wrote “${note}”` : ""}`,
        href: `/albums/${n(p.albumId)}`,
      };
    }
    case "invite_accepted":
      return { text: `${s(p.actor, "Someone")} accepted your invite to “${target}”`, href: "/shares" };
    case "share_ending": {
      const when = p.endsAt ? lower(formatEnds(n(p.endsAt), { timeZone, relative: false })) : "ends soon";
      const lead = p.kind === "link" ? `The link to “${target}”` : `${s(p.who, "A guest")}’s access to “${target}”`;
      return { text: `${lead} ${when}`, href: "/shares" };
    }
    case "access_request": {
      const msg = s(p.message);
      return { text: `${s(p.name, "Someone")} (${s(p.email)}) asked for access to “${target}”${msg ? `: “${Array.from(msg).slice(0, 300).join("")}”` : ""}`, href: "/notifications?tab=requests" };
    }
    case "storage":
      return {
        text: p.reason === "scan" ? `Drey couldn’t finish looking through ${s(p.bucketName, "your storage")}` : `${s(p.bucketName, "Your storage")} can’t be reached${p.error ? `: ${s(p.error)}` : ""}`,
        href: "/settings/storage",
      };
    case "budget": {
      const pct = p.budget ? Math.round((n(p.usd) / n(p.budget)) * 100) : 0;
      return {
        text:
          p.level === "over"
            ? `This month’s storage estimate is about ${money(n(p.usd))}, over your ${money(n(p.budget))} budget (${pct}%)`
            : `This month’s storage estimate is about ${money(n(p.usd))}, ${pct}% of your ${money(n(p.budget))} budget`,
        href: "/cost",
      };
    }
    case "big_delete":
      return {
        text: `${s(p.actor, "Someone")} tried to delete ${n(p.files).toLocaleString("en-GB")} files (${formatBytes(n(p.bytes))}) from “${target}”. Drey paused it until they type the confirmation.`,
        href: "/activity",
      };
    case "guard":
      return guardLine(p, timeZone);
    default:
      return { text: "Something in Drey needs a look", href: "/notifications" };
  }
}

const PLACE_WORDS: Record<string, string> = { ready: "Ready", archive: "Archive", freeze: "Deep freeze" };

function guardLine(p: Payload, timeZone: string): { text: string; href: string } {
  const count = (v: unknown) => `${n(v).toLocaleString("en-GB")} ${n(v) === 1 ? "file" : "files"}`;
  const place = s(p.place, "a folder");
  const name = s(p.name, "a file");
  const where = PLACE_WORDS[s(p.place)] ?? "Archive";
  switch (p.kind) {
    case "upload_limit":
      return { text: `${s(p.actor, "A guest")} reached the ${n(p.limitGb).toLocaleString("en-GB")} GB monthly upload limit for guests`, href: "/settings/protection#guests" };
    case "delete_approved":
      return { text: `The owner let your deletion go ahead: ${count(p.files)} from “${place}”`, href: "/shared" };
    case "delete_declined":
      return {
        text: n(p.restored)
          ? `The owner stopped your deletion from “${place}” and brought back the ${count(p.restored)} that had gone to Recently deleted`
          : `The owner kept the ${count(p.files)} you asked to delete from “${place}”`,
        href: "/shared",
      };
    case "move_request":
      return {
        text:
          p.moveKind === "bring_back"
            ? `${s(p.actor, "A guest")} asks you to bring back “${name}” (${count(p.files)}). It waits for your OK`
            : `${s(p.actor, "A guest")} asks you to move “${name}” (${count(p.files)}) to ${where}. It waits for your OK`,
        href: "/moves",
      };
    case "move_approved":
      return {
        text:
          p.moveKind === "bring_back"
            ? `The owner is bringing back “${name}”${p.readyBy ? `. It should be ready ${formatWhen(n(p.readyBy), { timeZone, style: "sentence" })}` : ""}`
            : `The owner moved “${name}” to ${where}`,
        href: "/shared",
      };
    case "move_declined":
      return { text: p.moveKind === "bring_back" ? `The owner said no to bringing back “${name}” for now` : `The owner kept “${name}” where it is`, href: "/shared" };
    case "link_paused":
      return {
        text: `Downloads over ${n(p.limitGb).toLocaleString("en-GB")} GB from your link to “${s(p.targetName, "a folder")}” are paused because this month’s estimate is over your budget`,
        href: "/settings/protection#guards",
      };
    default: {
      const early = n(p.early);
      return {
        text: early
          ? `${s(p.actor, "Someone")} is deleting ${count(p.files)} from “${place}”. The first ${early.toLocaleString("en-GB")} went to Recently deleted, and Drey paused the rest until you choose`
          : `${s(p.actor, "Someone")} wants to delete ${count(p.files)} from “${place}”. Drey paused it until you choose`,
        href: `/paused/${n(p.pausedId)}`,
      };
    }
  }
}

type FlushState = { running: boolean };
const g = globalThis as typeof globalThis & { __dreyMailFlush?: FlushState };

export async function flushEmails(at = now()): Promise<number> {
  const state = (g.__dreyMailFlush ??= { running: false });
  if (state.running) return 0;
  state.running = true;
  try {
    return await flush(at);
  } finally {
    state.running = false;
  }
}

async function flush(at: number): Promise<number> {
  const d = getDb();
  d.prepare("delete from notification_mail where sent_at is not null and sent_at < ?").run(at - KEEP_SENT);
  if (!mailEnabled()) return 0;
  const groups = d
    .prepare("select user_id, type, min(created_at) as first from notification_mail where sent_at is null group by user_id, type")
    .all() as { user_id: number; type: string; first: number }[];
  if (!groups.length) return 0;
  const quiet = getQuietHours();
  const timeZone = getSettings().timeZone;
  const hushed = inQuietHours(at, quiet, timeZone);
  let sent = 0;
  for (const grp of groups) {
    const user = d.prepare("select id, name, email, role from users where id = ?").get(grp.user_id) as { id: number; name: string; email: string; role: Role } | undefined;
    if (!user || !mailsUser(user.id, user.role, grp.type)) {
      d.prepare("delete from notification_mail where user_id = ? and type = ? and sent_at is null").run(grp.user_id, grp.type);
      continue;
    }
    const urgent = URGENT_TYPES.includes(grp.type);
    if (hushed && !urgent) continue;
    if (GATHERED.includes(grp.type) && at - grp.first < GATHER_FOR) continue;
    const st = d.prepare("select * from notification_mail_state where user_id = ? and type = ?").get(user.id, grp.type) as
      | { last_sent_at: number | null; retry_at: number | null; failures: number }
      | undefined;
    if (st?.last_sent_at && at - st.last_sent_at < EMAIL_EVERY) continue;
    if (st?.retry_at && at < st.retry_at) continue;

    const rows = d.prepare("select * from notification_mail where user_id = ? and type = ? and sent_at is null order by id").all(user.id, grp.type) as MailRow[];
    const lines = rows.map((r) => {
      let p: Payload = {};
      try {
        p = JSON.parse(r.payload);
      } catch {}
      return { ...emailLine(grp.type, p, timeZone), at: r.created_at };
    });
    const base = publicUrl();
    const many = user.role === "guest" && grp.type === "guard" ? "answers from the owner" : (PLURAL[grp.type] ?? "updates");
    const subject = `${dreyName()}: ${lines.length === 1 ? lines[0].text.replace(/\.$/, "") : `${lines.length} ${many}`}`;
    const shown = lines.slice(-MAX_LINES).reverse();
    const body = [
      `Hi ${user.name},`,
      "",
      ...shown.flatMap((l) => [l.text.endsWith(".") ? l.text : `${l.text}.`, `${formatWhen(l.at, { timeZone, relative: false, style: "sentence" })}`, `${base}${l.href}`, ""]),
      lines.length > shown.length ? `And ${lines.length - shown.length} more. See them all: ${base}/notifications\n` : "",
      `Drey sends at most one email like this an hour${quiet.on ? `, and none from ${quietLabel(quiet)} unless it’s urgent` : ""}.`,
      user.role === "guest" ? `Turn these off under “A guard steps in”: ${base}/account#notifications` : `Choose what Drey emails you: ${base}/account#notifications`,
    ]
      .filter((x, i, all) => x !== "" || all[i - 1] !== "")
      .join("\n");

    const chars = Array.from(subject.replace(/\s+/g, " "));
    const ids = rows.map((r) => r.id);
    // Claim first so an upload landing mid-send waits for the next email.
    const mark = d.prepare("update notification_mail set sent_at = ? where id = ?");
    for (const id of ids) mark.run(at, id);
    const ok = await sendMail(user.email, chars.length > 180 ? `${chars.slice(0, 177).join("")}…` : chars.join(""), body);
    const upsert = d.prepare(
      `insert into notification_mail_state (user_id, type, last_sent_at, retry_at, failures) values (?, ?, ?, ?, ?)
       on conflict(user_id, type) do update set last_sent_at = coalesce(excluded.last_sent_at, last_sent_at), retry_at = excluded.retry_at, failures = excluded.failures`,
    );
    if (ok) {
      upsert.run(user.id, grp.type, at, null, 0);
      sent++;
    } else {
      const failures = (st?.failures ?? 0) + 1;
      if (failures >= MAX_FAILURES) {
        upsert.run(user.id, grp.type, null, null, 0);
      } else {
        for (const id of ids) mark.run(null, id);
        upsert.run(user.id, grp.type, null, at + failures * 15 * MINUTE, failures);
      }
    }
  }
  return sent;
}

export function pendingEmails(userId: number): number {
  return (getDb().prepare("select count(*) as n from notification_mail where user_id = ? and sent_at is null").get(userId) as { n: number }).n;
}
