"use client";

import { useEffect, useId } from "react";

const floors = new Map<string, number>();
let applied = "";

function apply() {
  const value = `${Math.max(0, ...floors.values())}px`;
  if (value === applied) return;
  applied = value;
  document.documentElement.style.setProperty("--float-floor", value);
}

// Something fixed to the bottom of the screen (upload button, selection bar, upload tray) reports its top edge,
// so toasts can rise above it instead of covering it.
export function useFloatFloor(ref: React.RefObject<HTMLElement | null>, active = true) {
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const measure = () => {
      // offsetTop ignores the entrance animation's transform, so the floor is where the element settles.
      if (getComputedStyle(el).display === "none") floors.delete(id);
      else floors.set(id, Math.max(0, window.innerHeight - el.offsetTop + 8));
      apply();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // The upload tray lifts other floaters by changing a variable on the root, which no resize reports.
    const mo = new MutationObserver(measure);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", measure);
      floors.delete(id);
      apply();
    };
  }, [ref, active, id]);
}
