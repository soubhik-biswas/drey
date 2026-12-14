import { calendarDayOffset, formatDateTime, formatEnds, formatRelative, formatShortDate, formatWhen, ROLE_LABEL } from "@/client/format";
import type { Share } from "@/components/ShareDialog";

export const DAY = 86400_000;

export function whoOf(share: Share): string {
  if (share.kind === "link") return "Anyone with the link";
  return share.person?.name ?? share.person?.email ?? "Guest";
}

export function isOver(share: Share): boolean {
  return share.status === "ended" || share.status === "stopped";
}

export function endsShort(share: Share): string {
  if (share.status === "stopped") return "Stopped";
  if (share.status === "ended") return `Ended ${formatShortDate(share.endsAt)}`;
  const offset = calendarDayOffset(share.endsAt);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return formatShortDate(share.endsAt);
}

export function endsPhrase(share: Share): string {
  const short = endsShort(share);
  if (isOver(share)) return short;
  return `Ends ${short === "Today" || short === "Tomorrow" ? short.toLowerCase() : short}`;
}

export function endsLong(share: Share): string {
  if (share.status === "stopped") return "Sharing stopped";
  return formatEnds(share.endsAt);
}

export function lastUsed(share: Share): string {
  if (!share.lastUsedAt) return "Never";
  const text = formatRelative(share.lastUsedAt);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function lastUsedTitle(share: Share): string | undefined {
  return share.lastUsedAt ? formatDateTime(share.lastUsedAt) : undefined;
}

const COUNT = new Intl.NumberFormat("en-GB");

export const formatNumber = (n: number) => COUNT.format(n);

export function formatCount(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

export function linkCounts(share: Share): string | null {
  if (share.kind !== "link" || share.views == null) return null;
  return `${formatCount(share.views, "view", "views")} · ${formatCount(share.downloads ?? 0, "download", "downloads")}`;
}

export function roleOf(role: string | undefined): string {
  return (role && ROLE_LABEL[role]) || "Viewer";
}

export const EXTEND_STEPS = [1, 7, 30];

// More time counts from now once the end has passed, so an ended share comes back for the full stretch.
export function extendBy(endsAt: number, days: number, now = Date.now()): number {
  return Math.max(endsAt, now) + days * DAY;
}

export const extendLabel = (days: number) => `+${days} day${days === 1 ? "" : "s"}`;

export function extendChoices(endsAt: number, now = Date.now()): { days: number; endsAt: number; label: string }[] {
  return EXTEND_STEPS.map((days) => {
    const next = extendBy(endsAt, days, now);
    return { days, endsAt: next, label: `${extendLabel(days)} · to ${formatShortDate(next)}` };
  });
}

export function targetLabel(type: string): string {
  if (type === "file") return "File";
  if (type === "folder") return "Folder";
  return "Whole drive";
}

export type InviteLinkResult = { url: string; endsAt: number | null; emailed: boolean; replaced: boolean };

const until = (endsAt: number, now: number) => formatWhen(endsAt, { style: "sentence", now });

export function inviteLinkLife(ends: number | null | undefined, now = Date.now()): string {
  return ends && ends > now ? `Invite link works until ${until(ends, now)}` : "Invite link has run out";
}

export function inviteLife(share: Share, now = Date.now()): string {
  return inviteLinkLife(share.invite?.endsAt, now);
}

// Never says "send" or "sent" unless this Drey can really email.
export function invitePendingText(share: Share, now = Date.now()): string {
  const life = `${inviteLife(share, now)}.`;
  if (!share.invite?.byEmail) return `${life} Email isn't set up, so copy the link and send it yourself.`;
  const to = share.person?.email ? ` to ${share.person.email}` : "";
  return `${life} Copy gives you one more link to pass on. Resend emails a new one${to}, and earlier links stop working.`;
}

export function inviteLinkTitle(r: InviteLinkResult): string {
  if (r.emailed) return "Invite emailed again";
  return r.replaced ? "The email didn't go out" : "Invite link ready";
}

export function inviteLinkText(r: InviteLinkResult, now = Date.now()): string {
  const life = r.endsAt ? ` It works until ${until(r.endsAt, now)}.` : "";
  if (r.emailed) return `Earlier links have stopped working. You can also pass this one on yourself.${life}`;
  if (r.replaced) return `Copy the new link and send it yourself. Earlier links have stopped working.${life}`;
  return `Copy this link and send it yourself. Earlier links keep working.${life}`;
}
