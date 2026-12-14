"use client";

import { useEffect, useId, useRef } from "react";
import { backStack } from "./back-history";

let current: { id: string; close: () => void } | null = null;

type Watcher = { onclose: (() => void) | null; destroy: () => void };
type WatcherClass = new () => Watcher;

// Dialogs never stack: opening one closes whichever kit dialog or sheet is already open.
export function useSingleDialog(open: boolean, close: () => void) {
  const id = useId();
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    if (current && current.id !== id) current.close();
    current = { id, close: () => closeRef.current() };
    return () => {
      if (current?.id === id) current = null;
    };
  }, [open, id]);

  useBackCloses(open, close);
}

// On a touch phone the system Back closes whatever is open here (a dialog, a sheet, a selection, an inline panel)
// rather than leaving the page. Only on touch screens: elsewhere Escape stays with each control, so a menu closes first.
export function useBackCloses(active: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!active || !window.matchMedia?.("(pointer: coarse)").matches) return;
    const CloseWatcher = (window as { CloseWatcher?: WatcherClass }).CloseWatcher;
    // Safari and Firefox have no CloseWatcher, so there a history entry stands in for what is open.
    if (!CloseWatcher) return backStack().open(() => closeRef.current());
    let watcher: Watcher;
    try {
      watcher = new CloseWatcher();
    } catch {
      return;
    }
    watcher.onclose = () => closeRef.current();
    return () => watcher.destroy();
  }, [active]);
}

export function closeOpenDialog() {
  const c = current;
  current = null;
  c?.close();
}
