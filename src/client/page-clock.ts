"use client";

import { createContext, createElement, useContext, useSyncExternalStore } from "react";
import type { DateOptions } from "./format";

const Clock = createContext<DateOptions | undefined>(undefined);

export function PageClock({ value, children }: { value: DateOptions; children: React.ReactNode }) {
  return createElement(Clock.Provider, { value }, children);
}

const never = () => () => {};

// False while the server draws the page and while the browser takes it over, true from then on.
export function usePageLive(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

// A date drawn on the server uses this Drey's time zone and the server's clock, so the browser writes the same words when it takes over.
export function usePageClock(): DateOptions | undefined {
  const sent = useContext(Clock);
  return usePageLive() ? undefined : sent;
}
