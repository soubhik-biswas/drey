"use client";

import { useEffect, useId, useRef } from "react";

let current: { id: string; close: () => void } | null = null;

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
}

export function closeOpenDialog() {
  const c = current;
  current = null;
  c?.close();
}
