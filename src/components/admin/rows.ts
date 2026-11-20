"use client";

import { removeRows } from "@/client/motion";
import { calendarDayOffset, formatDay, formatShortDate, formatTime } from "@/client/format";

export function exitRows(container: HTMLElement | null, isGone: (el: HTMLElement) => boolean, remove: () => void) {
  if (!container) return remove();
  const all = Array.from(container.querySelectorAll<HTMLElement>("[data-exit-row]"));
  const gone = all.filter(isGone);
  if (!gone.length) return remove();
  removeRows(
    gone,
    all.filter((el) => !gone.includes(el)),
    remove,
  );
}

export function seenLabel(ms: number) {
  const offset = calendarDayOffset(ms);
  if (offset === 0) return `Today · ${formatTime(ms)}`;
  if (offset === -1) return `Yesterday · ${formatTime(ms)}`;
  return formatShortDate(ms);
}

export function dayHeading(ms: number) {
  const offset = calendarDayOffset(ms);
  return offset === 0 || offset === -1 ? `${formatDay(ms, { relative: true })} · ${formatDay(ms)}` : formatDay(ms);
}
