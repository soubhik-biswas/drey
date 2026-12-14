import { getDb, now, tx } from "./db";
import { badRequest, conflict, notFound } from "./errors";
import { dreyName, getOwner, type User } from "./auth";
import { getBucket } from "./buckets";
import { sendMail } from "./mail";
import { formatInZone } from "./settings";
import { publicUrl } from "./config";
import { getShare, publicShare, recentPeopleShares, targetLabel, targetTypeOf, validateEndsAt, validateRole } from "./shares";
import { principalForUser, type ShareRow } from "./access";
import { logActivity } from "./activity";

export type GroupRow = { id: number; name: string; created_at: number };

export function validGroupName(raw: unknown): string {
  const name = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw badRequest("Name the group, like “Family”.");
  if (name.length > 60) throw badRequest("Keep the group name under 60 characters.");
  return name;
}

export function getGroup(id: number): GroupRow {
  const g = getDb().prepare("select * from people_groups where id = ?").get(id) as GroupRow | undefined;
  if (!g) throw notFound("That group doesn't exist.");
  return g;
}

function guestIds(raw: unknown): number[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw badRequest("Expected a list of people.");
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) throw badRequest("Expected a list of people.");
  if (!ids.length) return [];
  const found = getDb()
    .prepare(`select id from users where role = 'guest' and id in (${ids.map(() => "?").join(",")})`)
    .all(...ids) as { id: number }[];
  if (found.length !== ids.length) throw badRequest("Only guests can be in a group. Someone on the list isn't a guest here.");
  return ids;
}

function nameTaken(name: string, exceptId = 0) {
  return !!getDb().prepare("select 1 from people_groups where name = ? and id != ?").get(name, exceptId);
}

export function createGroup(input: { name: unknown; members?: unknown }): GroupRow {
  const name = validGroupName(input.name);
  if (nameTaken(name)) throw conflict(`There's already a group called “${name}”.`);
  const members = guestIds(input.members);
  return tx(() => {
    const r = getDb().prepare("insert into people_groups (name, created_at) values (?, ?)").run(name, now());
    const id = Number(r.lastInsertRowid);
    setMembers(id, members);
    return getGroup(id);
  });
}

function setMembers(groupId: number, ids: number[]) {
  const d = getDb();
  d.prepare("delete from people_group_members where group_id = ?").run(groupId);
  const add = d.prepare("insert into people_group_members (group_id, user_id, added_at) values (?, ?, ?)");
  for (const id of ids) add.run(groupId, id, now());
}

export function updateGroup(id: number, patch: { name?: unknown; members?: unknown }): GroupRow {
  const g = getGroup(id);
  const name = patch.name === undefined ? undefined : validGroupName(patch.name);
  if (name && nameTaken(name, g.id)) throw conflict(`There's already a group called “${name}”.`);
  const members = patch.members === undefined ? undefined : guestIds(patch.members);
  return tx(() => {
    if (name) getDb().prepare("update people_groups set name = ? where id = ?").run(name, g.id);
    if (members) setMembers(g.id, members);
    return getGroup(g.id);
  });
}

export function deleteGroup(id: number) {
  const g = getGroup(id);
  const owner = getOwner();
  const live = getDb().prepare("select * from shares where group_id = ? and stopped_at is null and ends_at > ?").all(g.id, now()) as ShareRow[];
  // The group's shares go with it (on delete cascade), so each live one is written to Activity first.
  tx(() => {
    for (const s of live) logActivity(owner ? principalForUser(owner) : null, "share.stop", s.bucket_id, s.target, { reason: "group deleted", group: g.name });
    getDb().prepare("delete from people_groups where id = ?").run(g.id);
  });
  return g;
}

export function groupMembers(groupId: number) {
  return getDb()
    .prepare("select u.id, u.name, u.email, m.added_at from people_group_members m join users u on u.id = m.user_id where m.group_id = ? order by u.name collate nocase")
    .all(groupId) as { id: number; name: string; email: string; added_at: number }[];
}

export function listGroups(origin: string) {
  const groups = getDb().prepare("select * from people_groups order by name collate nocase").all() as GroupRow[];
  const at = now();
  const over = (s: ShareRow) => s.ends_at <= at;
  // Live shares first, soonest to end on top; then the ones that ended lately, newest first, as each person's list keeps them.
  const shares = recentPeopleShares()
    .filter((s) => s.group_id)
    .sort((a, b) => Number(over(a)) - Number(over(b)) || (over(a) ? b.ends_at - a.ends_at : a.ends_at - b.ends_at));
  const members = getDb()
    .prepare("select m.group_id, u.id, u.name, u.email from people_group_members m join users u on u.id = m.user_id order by u.name collate nocase")
    .all() as { group_id: number; id: number; name: string; email: string }[];
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    createdAt: g.created_at,
    members: members.filter((m) => m.group_id === g.id).map((m) => ({ id: m.id, name: m.name, email: m.email })),
    shares: shares.filter((s) => s.group_id === g.id).map((s) => publicShare(s, origin)),
  }));
}

export async function shareWithGroup(owner: User, groupId: number, input: { bucketId: number; target: string; role: string; endsAt: number; message?: string }) {
  const g = getGroup(groupId);
  const bucket = getBucket(input.bucketId);
  const role = validateRole(input.role);
  const endsAt = validateEndsAt(input.endsAt);
  const targetType = targetTypeOf(bucket.id, input.target);
  if (role === "uploader" && targetType === "file") throw badRequest("Uploader is for folders only. Pick Viewer or Editor for a file.");
  const message = input.message?.trim().slice(0, 1000) || null;
  const d = getDb();
  const existing = d.prepare("select * from shares where group_id = ? and bucket_id = ? and target = ? and stopped_at is null").get(g.id, bucket.id, input.target) as ShareRow | undefined;
  let id: number;
  if (existing) {
    id = existing.id;
    d.prepare("update shares set role = ?, ends_at = ?, reminded_at = null, ended_sent_at = null, message = coalesce(?, message) where id = ?").run(role, endsAt, message, id);
  } else {
    const r = d
      .prepare(
        "insert into shares (bucket_id, target, target_type, kind, group_id, role, message, ends_at, created_by, created_at) values (?, ?, ?, 'user', ?, ?, ?, ?, ?, ?)",
      )
      .run(bucket.id, input.target, targetType, g.id, role, message, endsAt, owner.id, now());
    id = Number(r.lastInsertRowid);
  }
  const what = targetLabel(bucket.name, input.target);
  let emailed = 0;
  for (const m of groupMembers(g.id)) {
    const ok = await sendMail(
      m.email,
      `${owner.name} shared “${what}” with ${g.name}`,
      [`${owner.name} shared “${what}” on ${dreyName()} with the ${g.name} group as ${role}.`, `Access ends ${formatInZone(endsAt)}.`, message ? `\n“${message}”\n` : "", `Sign in to see it: ${publicUrl()}/shared`].join("\n"),
    );
    if (ok) emailed++;
  }
  return { share: getShare(id), group: g, emailed };
}
