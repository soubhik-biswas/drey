import { formatRelative, formatShortDate } from "@/client/format";

export type Used = { kind: "person" | "link" | "token"; createdAt: number; lastUsedAt: number | null; opens?: number | null; unused: boolean };

export function openedText(opens: number): string {
  if (opens === 1) return "Opened once";
  if (opens === 2) return "Opened twice";
  return `Opened ${opens.toLocaleString("en-GB")} times`;
}

export function usedText(i: Used, now = Date.now()): string {
  if (i.kind === "link" && typeof i.opens === "number") {
    if (!i.opens) return `Never opened since ${formatShortDate(i.createdAt)}`;
    const opened = openedText(i.opens);
    if (i.unused && i.lastUsedAt) return `${opened} · not opened since ${formatShortDate(i.lastUsedAt)}`;
    return i.lastUsedAt ? `${opened} · last opened ${formatRelative(i.lastUsedAt, { now })}` : opened;
  }
  if (!i.lastUsedAt) return `Never used since ${formatShortDate(i.createdAt)}`;
  return i.unused ? `Not used since ${formatShortDate(i.lastUsedAt)}` : `Last used ${formatRelative(i.lastUsedAt, { now })}`;
}
