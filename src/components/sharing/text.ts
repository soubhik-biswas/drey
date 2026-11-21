import { calendarDayOffset, formatDateTime, formatEnds, formatRelative, formatShortDate, ROLE_LABEL } from "@/client/format";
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

export function extendTarget(share: Share): number {
  return Math.max(share.endsAt, Date.now()) + 30 * DAY;
}

export function targetLabel(type: string): string {
  if (type === "file") return "File";
  if (type === "folder") return "Folder";
  return "Whole drive";
}
