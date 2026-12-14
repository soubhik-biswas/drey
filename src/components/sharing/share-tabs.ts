import type { Share } from "@/components/ShareDialog";

export type SharesTab = "active" | "ending" | "ended" | "requests";
export type ShareTab = Exclude<SharesTab, "requests">;

export const SHARES_TAB_LABEL: Record<SharesTab, string> = { active: "Active", ending: "Ending this week", ended: "Ended", requests: "File requests" };

// Only these two tabs are kept in the address; the rest open on Active.
export function tabInAddress(wanted: string | null | undefined): SharesTab | null {
  return wanted === "requests" || wanted === "ending" ? wanted : null;
}

export function tabForAddress(current: SharesTab, wanted: string | null | undefined): SharesTab {
  return tabInAddress(wanted) ?? (current === "requests" ? "active" : current);
}

export function groupShares(all: Share[]): Record<ShareTab, Share[]> {
  return {
    active: all.filter((s) => ["active", "pending", "ending", "paused"].includes(s.status)),
    ending: all.filter((s) => s.endingSoon ?? s.status === "ending"),
    ended: all.filter((s) => s.status === "ended" || s.status === "stopped"),
  };
}

export function openRequests(requests: { status: string }[]): number {
  return requests.filter((r) => r.status !== "ended" && r.status !== "stopped").length;
}

export function tabCounts(shares: Share[], requests: { status: string }[]): Record<SharesTab, number> {
  const groups = groupShares(shares);
  return { active: groups.active.length, ending: groups.ending.length, ended: groups.ended.length, requests: openRequests(requests) };
}

const MOST_WAITING_ROWS = 12;

// As many placeholder rows as the table will have, so what sits under it stays where it is.
export const waitingRows = (rows: number) => Math.min(rows, MOST_WAITING_ROWS);
