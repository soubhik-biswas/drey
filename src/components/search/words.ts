import { plural } from "@/client/format";

export const resultCount = (n: number) => plural(n, "result");

export function searchStatus(s: { q: string; failed: boolean; searching: boolean; count: number }): string {
  const q = s.q.trim();
  if (!q || s.failed) return "";
  if (s.searching) return "Searching";
  return s.count ? resultCount(s.count) : `Nothing matches “${q}”`;
}

export const INSIDE_FILES = { href: "/settings/addons#addon-search", label: "turn on “Read documents” under Add-ons in Settings" };

export type WaitingPart = "photos" | "names" | "inside";

// What a Type filter can bring back, so the wait has the shape of the answer.
export function waitingParts(kind: string): WaitingPart[] {
  if (kind === "image" || kind === "video") return ["photos"];
  if (kind === "audio" || kind === "archive") return ["names"];
  if (kind === "pdf" || kind === "text" || kind === "document") return ["names", "inside"];
  return ["photos", "names"];
}
