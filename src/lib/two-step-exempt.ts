import { getDb, now } from "./db";
import { getUser, type User } from "./auth";
import { badRequest, notFound } from "./errors";

export type Exemption = { id: number; name: string; email: string; at: number };

type Row = { created_at: number; ended_at: number | null };
const rowFor = (userId: number) => getDb().prepare("select created_at, ended_at from two_step_exempt where user_id = ?").get(userId) as Row | undefined;

export function isExempt(userId: number): boolean {
  const r = rowFor(userId);
  return !!r && r.ended_at === null;
}

// When an exemption ends, the person gets the usual time to set two-step up from that moment.
export function exemptionEndedAt(userId: number): number | null {
  return rowFor(userId)?.ended_at ?? null;
}

export function listExemptions(): Exemption[] {
  return getDb()
    .prepare(
      "select u.id, u.name, u.email, e.created_at as at from two_step_exempt e join users u on u.id = e.user_id where e.ended_at is null order by u.name collate nocase",
    )
    .all() as Exemption[];
}

function personFrom(input: unknown): User {
  const id = typeof input === "number" ? input : typeof input === "string" && /^\d+$/.test(input) ? Number(input) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Pick the person to leave out.");
  const person = getUser(id);
  if (!person) throw notFound("That person isn't here any more.");
  return person;
}

export function exemptPerson(input: unknown): { person: User; changed: boolean } {
  const person = personFrom(input);
  if (person.role === "owner") throw badRequest("Your own account always follows the policy.", "owner_not_exempt");
  const r = getDb()
    .prepare(
      "insert into two_step_exempt (user_id, created_at) values (?, ?) on conflict(user_id) do update set created_at = excluded.created_at, ended_at = null where two_step_exempt.ended_at is not null",
    )
    .run(person.id, now());
  return { person, changed: Number(r.changes) > 0 };
}

export function removeExemption(input: unknown): { person: User; changed: boolean } {
  const person = personFrom(input);
  const r = getDb().prepare("update two_step_exempt set ended_at = ? where user_id = ? and ended_at is null").run(now(), person.id);
  return { person, changed: Number(r.changes) > 0 };
}
