"use client";

import { useLayoutEffect, useRef, useState } from "react";

export type Edges = { before: boolean; after: boolean };

const FADE = 40;

// Two pixels of slack, so a strip that fits is never treated as cut off by rounding.
export function scrollEdges(scrollLeft: number, clientWidth: number, scrollWidth: number): Edges {
  return { before: scrollLeft > 2, after: scrollLeft + clientWidth < scrollWidth - 2 };
}

// Labels that run off an edge fade out there, so a cut-off one reads as "more this way".
export function fadeMask({ before, after }: Edges): string | undefined {
  if (!before && !after) return undefined;
  return `linear-gradient(to right, ${before ? `transparent, #000 ${FADE}px` : "#000, #000"}, ${after ? `#000 calc(100% - ${FADE}px), transparent` : "#000"})`;
}

export const centred = (left: number, width: number, stripWidth: number) => Math.max(0, left - (stripWidth - width) / 2);

type Options = { active?: string; key?: unknown; onLayout?: (strip: HTMLElement) => void };

export function useEdgeFade<T extends HTMLElement>({ active, key, onLayout }: Options = {}) {
  const ref = useRef<T>(null);
  const settled = useRef(false);
  const layout = useRef(onLayout);
  const [edges, setEdges] = useState<Edges>({ before: false, after: false });
  useLayoutEffect(() => {
    layout.current = onLayout;
  });
  useLayoutEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const read = () => {
      const next = scrollEdges(strip.scrollLeft, strip.clientWidth, strip.scrollWidth);
      setEdges((old) => (old.before === next.before && old.after === next.after ? old : next));
    };
    const measure = () => {
      layout.current?.(strip);
      read();
    };
    const chosen = active ? strip.querySelector<HTMLElement>(active) : null;
    if (chosen) {
      const left = centred(chosen.offsetLeft, chosen.offsetWidth, strip.clientWidth);
      const calm = !settled.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      strip.scrollTo({ left, behavior: calm ? "auto" : "smooth" });
    }
    settled.current = true;
    measure();
    // The labels are watched too: a count that loads later widens the strip without resizing it.
    const watch = new ResizeObserver(measure);
    watch.observe(strip);
    for (const child of strip.children) watch.observe(child);
    strip.addEventListener("scroll", read, { passive: true });
    return () => {
      watch.disconnect();
      strip.removeEventListener("scroll", read);
    };
  }, [active, key]);
  const mask = fadeMask(edges);
  return { ref, style: { maskImage: mask, WebkitMaskImage: mask } };
}
