import { curve, duration, reducedMotion } from "./motion";

const shown = new Set<string>();
const waiting = new WeakSet<HTMLImageElement>();
export const REMEMBERED = 4000;

// A picture that is already loaded, or was shown earlier in this visit, appears at once.
export function softImage(el: HTMLImageElement | null) {
  if (!el || el.complete || shown.has(el.src) || waiting.has(el)) return;
  waiting.add(el);
  el.style.opacity = "0";
  const settle = (e: Event) => {
    waiting.delete(el);
    el.style.opacity = "";
    if (e.type !== "load") return;
    if (shown.size >= REMEMBERED) shown.clear();
    shown.add(el.src);
    // Only the start is named, so the fade ends on whatever opacity the picture has by then.
    el.animate([{ opacity: 0, offset: 0 }], { duration: (reducedMotion() ? duration.instant : duration.base) * 1000, easing: `cubic-bezier(${curve.drey})` });
  };
  el.addEventListener("load", settle, { once: true });
  el.addEventListener("error", settle, { once: true });
}
