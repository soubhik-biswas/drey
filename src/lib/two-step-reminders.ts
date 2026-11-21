import { getDb, getMeta, now, setMeta } from "./db";
import { dreyName, type User } from "./auth";
import { getSettings } from "./settings";
import { mailEnabled, sendMail } from "./mail";
import { publicUrl } from "./config";
import { badRequest } from "./errors";
import { formatWhen } from "@/client/format";
import { passkeyRequired } from "./email-link";
import { getPolicy, isEnabled, statusFor } from "./two-step";

export const REMIND_EVERY_DAYS = 3;
const REMIND_MS = REMIND_EVERY_DAYS * 86400_000;

export function remindersOn(): boolean {
  return getMeta("two_step_remind") === "on";
}

export function setReminders(on: unknown) {
  if (typeof on !== "boolean") throw badRequest("Say whether to remind people by email.");
  if (on && !mailEnabled()) throw badRequest("Set up email first, so Drey can send the reminders.", "mail_off");
  setMeta("two_step_remind", on ? "on" : "off");
}

function lastSent(userId: number): number | null {
  const r = getDb().prepare("select sent_at from two_step_reminders where user_id = ?").get(userId) as { sent_at: number } | undefined;
  return r?.sent_at ?? null;
}

function markSent(userId: number, at: number | null) {
  if (at === null) getDb().prepare("delete from two_step_reminders where user_id = ?").run(userId);
  else getDb().prepare("insert into two_step_reminders (user_id, sent_at) values (?, ?) on conflict(user_id) do update set sent_at = excluded.sent_at").run(userId, at);
}

function reminderText(user: User, deadline: number) {
  const name = dreyName();
  const when = formatWhen(deadline, { timeZone: getSettings().timeZone, relative: false, style: "sentence" });
  return {
    subject: `Turn on two-step sign-in for ${name}`,
    text: `Hi ${user.name},\n\nThe owner of ${name} asks you to use two-step sign-in. After your password, you type a 6-digit code from an authenticator app on your phone.\n\nPlease set it up by ${when}. After that, your files and shares are paused until you do.\n\nIt takes about a minute in My account:\n${publicUrl()}/account#two-step\n\nSigning in with a passkey counts too.`,
  };
}

// Emails people who still have to turn on two-step sign-in, at most once every few days and only before their deadline.
export async function sendTwoStepReminders(): Promise<number> {
  if (!remindersOn() || !mailEnabled()) return 0;
  const { policy } = getPolicy();
  if (policy === "off" || policy === "owner") return 0;
  const people = getDb().prepare("select id, email, name, role, created_at, last_seen_at from users where role = 'guest'").all() as User[];
  let sent = 0;
  for (const person of people) {
    if (isEnabled(person.id) || passkeyRequired(person)) continue;
    const { required, deadline } = statusFor(person);
    const at = now();
    if (!required || deadline === null || deadline <= at) continue;
    const before = lastSent(person.id);
    if (before !== null && at - before < REMIND_MS) continue;
    markSent(person.id, at);
    const { subject, text } = reminderText(person, deadline);
    if (await sendMail(person.email, subject, text)) sent++;
    else markSent(person.id, before);
  }
  return sent;
}
