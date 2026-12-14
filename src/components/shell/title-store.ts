"use client";

import { useEffect, useId, useSyncExternalStore } from "react";
import type { Up } from "./back";

export type PageEntry = { id: string; title: React.ReactNode; back?: Up | null };

let stack: PageEntry[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// The page header calls this so the phone app bar can show the title in place of the logo, and where Back goes.
export function usePublishTitle(title: React.ReactNode, back?: Up | null) {
  const id = useId();
  const href = back?.href;
  const label = back?.label;
  const history = back?.history;
  const given = back !== undefined;
  useEffect(() => {
    const empty = title === null || title === undefined || title === false || title === "";
    if (empty && !given) return;
    const up = !given ? undefined : href === undefined ? null : { href, label: label ?? "", history };
    stack = [...stack.filter((e) => e.id !== id), { id, title: empty ? null : title, back: up }];
    emit();
    return () => {
      stack = stack.filter((e) => e.id !== id);
      emit();
    };
  }, [id, title, given, href, label, history]);
}

export function usePageEntry(): PageEntry | null {
  return useSyncExternalStore(
    subscribe,
    () => stack.at(-1) ?? null,
    () => null,
  );
}

export function usePageTitle(): React.ReactNode {
  return usePageEntry()?.title ?? null;
}

export function PublishTitle({ title, back }: { title: React.ReactNode; back?: Up | null }) {
  usePublishTitle(title, back);
  return null;
}
