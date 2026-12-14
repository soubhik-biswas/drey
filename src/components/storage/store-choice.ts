import type { Place } from "./words";

export type Monthly = Record<Place, number>;

const from = (current: Place | "other" | null): Place => (current === "archive" || current === "freeze" ? current : "ready");

// What moving to a place saves each month, in the smallest amount the summary can show. Never negative.
export function saving(monthly: Monthly, current: Place | "other" | null, to: Place): number {
  return Math.max(0, Math.round((monthly[from(current)] - monthly[to]) * 100) / 100);
}

// Archive is offered first only when it really saves money. Nothing slower or dearer is ever picked for the person.
export function startingPlace(monthly: Monthly, current: Place | "other" | null): Place {
  const now = from(current);
  return now === "ready" && saving(monthly, current, "archive") > 0 ? "archive" : now;
}

export function nothingToSave(monthly: Monthly, current: Place | "other" | null): boolean {
  return from(current) === "ready" && saving(monthly, current, "archive") === 0 && saving(monthly, current, "freeze") === 0;
}

export function noSavingWords(cost: string, minDays: { archive: number; freeze: number }): string {
  return `Moving this wouldn’t save anything: it costs ${cost} wherever it’s kept. Archive is also charged for at least ${minDays.archive} days and Deep freeze for at least ${minDays.freeze}, so it’s best kept ready.`;
}
