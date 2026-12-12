"use client";

import { useEffect, useRef, useState } from "react";
import { themeOf } from "@/client/welcome/art";
import type { Painter } from "@/client/organise/start-art";
import type { Theme } from "@/client/organise/stage";

export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const root = document.documentElement;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const read = () => setTheme(themeOf(root, dark.matches));
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    dark.addEventListener("change", read);
    return () => {
      watch.disconnect();
      dark.removeEventListener("change", read);
    };
  }, []);
  return theme;
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = matchMedia(query);
    const read = () => setMatches(mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, [query]);
  return matches;
}

export function Art({ paint, theme }: { paint: Painter; theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const draw = () => paint(cv, theme);
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [paint, theme]);
  return <canvas ref={ref} aria-hidden="true" />;
}
