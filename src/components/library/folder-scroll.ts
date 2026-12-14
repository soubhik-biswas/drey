"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const saved = new Map<string, number>();
let backOrForward = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => (backOrForward = true));
  // A tap starts a fresh visit; browsers without the Navigation API have no other way to tell.
  document.addEventListener("click", () => (backOrForward = false), true);
  const nav = (window as { navigation?: EventTarget }).navigation;
  nav?.addEventListener("navigate", (e) => (backOrForward = (e as Event & { navigationType?: string }).navigationType === "traverse"));
}

// A folder loads after the page appears, so the browser's own Back restore finds a short page and gives up.
// Keep where each folder was scrolled to and put it back once its files are on screen.
export function useFolderScroll(key: string, ready: boolean) {
  const [fromHistory] = useState(() => {
    const was = backOrForward;
    backOrForward = false;
    return was;
  });
  const settled = useRef<string | null>(null);

  // A layout effect, so the listener is gone before the next page scrolls itself to the top.
  useLayoutEffect(() => {
    // Until the folder is settled, scrolling is the browser clamping a half-drawn page, not the reader.
    const keep = () => settled.current === key && saved.set(key, window.scrollY);
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, [key]);

  useEffect(() => {
    if (!ready || settled.current === key) return;
    const y = saved.get(key);
    if (!fromHistory || !y) return void (settled.current = key);
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, y);
      settled.current = key;
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, key, fromHistory]);
}
