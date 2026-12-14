import { duration } from "./motion";

export const LEAVE_MS = duration.instant * 1000;

export type Presence = { shown: boolean; leaving: boolean };

// Hiding starts a leave unless it is skipped; showing again ends one.
export function presenceStep(p: Presence, show: boolean, skip: () => boolean): Presence {
  if (p.shown === show) return p;
  return { shown: show, leaving: !show && !skip() };
}
