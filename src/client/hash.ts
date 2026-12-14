"use client";

import { useEffect } from "react";
import { reducedMotion } from "./motion";

export const jumpTo = (el: Element | null | undefined) => el?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });

// The browser jumps to a #section before the page has loaded it, so jump again once it is there.
export function useScrollToHash(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const frame = requestAnimationFrame(() => jumpTo(document.getElementById(id)));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
}
