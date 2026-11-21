import { formatWhen } from "@/client/format";

export type Place = "ready" | "archive" | "freeze";
export type Tier = "Expedited" | "Standard" | "Bulk";
export type Speed = { tier: Tier; hours: number; cost: number; readyBy: number };

export const PLACE_NAME: Record<Place, string> = { ready: "Ready", archive: "Archive", freeze: "Deep freeze" };

export type RestoreStatus = {
  key: string;
  name: string;
  place: Place | "other";
  state: "none" | "archived" | "restoring" | "restored";
  size: number;
  readyBy: number | null;
  expiresAt: number | null;
  days: number | null;
  tier: Tier | null;
  notify: boolean;
  speeds: Speed[];
  lockedUntil: number | null;
  canNotify: boolean;
};

export type ComingBack = {
  key: string;
  name: string;
  state: "restoring" | "restored";
  place: Place | "other";
  tier: Tier;
  days: number;
  requestedAt: number;
  readyBy: number;
  expiresAt: number | null;
  notify: boolean;
};

export type FolderStatus = { restores: ComingBack[]; locks: { key: string; until: number }[]; canNotify: boolean };

export function money(n: number): string {
  if (n <= 0) return "free";
  if (n < 0.01) return "under $0.01";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function perMonth(n: number): string {
  return n < 0.01 ? "under $0.01 a month" : `about ${money(n)} a month`;
}

export function waitWords(hours: number): string {
  if (hours < 1) return "In a few minutes";
  return `In about ${hours} hours`;
}

export function readyWords(ms: number): string {
  return formatWhen(ms, { style: "sentence" });
}

export function placeLabel(place: Place | "other"): string {
  return place === "other" ? "Archive" : PLACE_NAME[place];
}
