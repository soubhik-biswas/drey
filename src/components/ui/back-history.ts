"use client";

import { BACK_MARK, createBackStack, type BackStack } from "./back-stack";

type Kept = Window & { dreyBackStack?: BackStack };

// Safari on iPhone and Firefox for Android: touch browsers with no CloseWatcher.
export function backNeedsHistory() {
  return typeof window !== "undefined" && !("CloseWatcher" in window) && !!window.matchMedia?.("(pointer: coarse)").matches;
}

// Landing on the page under the guard makes the browser scroll to where that page was when the guard went in.
function keepScroll(y: number | null) {
  const history = window.history;
  const mode = history.scrollRestoration;
  const put = () => {
    if (y !== null && Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: "instant" });
  };
  // Safari scrolls after this event and asks the entry first; Firefox scrolls regardless, so it is put back after.
  history.scrollRestoration = "manual";
  put();
  window.setTimeout(() => {
    history.scrollRestoration = mode;
    put();
  }, 0);
}

export function backStack(): BackStack {
  // Kept on the window so a hot reload in development doesn't wrap history a second time.
  const kept = window as Kept;
  if (kept.dreyBackStack) return kept.dreyBackStack;

  const history = window.history;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const stack = createBackStack({
    state: () => history.state,
    url: () => window.location.href,
    push: (state, url) => push(state, "", url),
    replace: (state, url) => replace(state, "", url),
    back: () => history.back(),
    later: (run, ms = 0) => void window.setTimeout(run, ms),
  });
  // Every page change goes through these two, which is how the stack knows the guard is no longer the entry on top.
  history.pushState = (state, _unused, url) => stack.push(state, url);
  history.replaceState = (state, _unused, url) => stack.replace(state, url);

  let scrolledTo: number | null = null;
  window.addEventListener("scroll", () => (scrolledTo = window.scrollY), { passive: true });
  window.addEventListener(
    "popstate",
    (e) => {
      if (stack.closes()) keepScroll(scrolledTo);
      // Capture runs first, so the router never hears about a Back that only closed something.
      if (stack.pop() !== "pass") e.stopImmediatePropagation();
    },
    true,
  );
  return (kept.dreyBackStack = stack);
}

// A reload keeps a guard in history; without this the first Back after it would seem to do nothing.
if (backNeedsHistory() && typeof (window.history.state as Record<string, unknown> | null)?.[BACK_MARK] === "string") backStack().adopt();
