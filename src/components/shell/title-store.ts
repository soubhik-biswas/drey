"use client";

import { useEffect, useId, useSyncExternalStore } from "react";

type Entry = { id: string; title: React.ReactNode };

let stack: Entry[] = [];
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

// The page header calls this so the phone app bar can show the title in place of the logo.
export function usePublishTitle(title: React.ReactNode) {
  const id = useId();
  useEffect(() => {
    if (title === null || title === undefined || title === false || title === "") return;
    stack = [...stack.filter((e) => e.id !== id), { id, title }];
    emit();
    return () => {
      stack = stack.filter((e) => e.id !== id);
      emit();
    };
  }, [id, title]);
}

export function usePageTitle(): React.ReactNode {
  return useSyncExternalStore(
    subscribe,
    () => stack.at(-1)?.title ?? null,
    () => null,
  );
}

export function PublishTitle({ title }: { title: React.ReactNode }) {
  usePublishTitle(title);
  return null;
}
