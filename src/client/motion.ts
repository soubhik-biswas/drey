import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { Flip } from "gsap/Flip";
import { Draggable } from "gsap/Draggable";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

export const duration = { instant: 0.12, quick: 0.16, base: 0.2, sheet: 0.25, brand: 0.9 } as const;

export const ease = { drey: "drey", move: "move", exit: "exit", mascot: "mascot" } as const;

let ready = false;

export function initMotion() {
  if (ready || typeof window === "undefined") return;
  gsap.registerPlugin(CustomEase, Flip, Draggable, InertiaPlugin, DrawSVGPlugin, MorphSVGPlugin, MotionPathPlugin);
  CustomEase.create("drey", "0.2,0.8,0.2,1");
  CustomEase.create("move", "0.65,0,0.35,1");
  CustomEase.create("exit", "0.4,0,1,1");
  CustomEase.create("mascot", "M0,0 C0.34,1.56 0.64,1 1,1");
  gsap.defaults({ duration: duration.base, ease: "drey" });
  ready = true;
}

initMotion();

export { gsap, Flip, Draggable };

export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Targets = gsap.TweenTarget;

function list(t: Targets): Element[] {
  return gsap.utils.toArray<Element>(t);
}

export function respectMotion<T extends gsap.core.Timeline | gsap.core.Tween>(t: T): T {
  if (reducedMotion()) t.duration(Math.min(t.duration(), duration.instant));
  return t;
}

function fadeOnly(targets: Targets, vars: gsap.TweenVars = {}) {
  return gsap.fromTo(targets, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none", ...vars });
}

// Motion spec moments 2 and 4.
export function reflow(rows: Targets, change: () => void) {
  const state = Flip.getState(list(rows));
  change();
  return Flip.from(state, { duration: reducedMotion() ? 0 : duration.base, ease: "move" });
}

// Motion spec moment 3.
export function copied(icon: SVGPathElement, tickPath: string, marker: Element) {
  if (reducedMotion()) return gsap.timeline();
  return gsap
    .timeline()
    .to(icon, { morphSVG: tickPath, duration: duration.quick })
    .fromTo(marker, { scaleX: 0 }, { scaleX: 1, transformOrigin: "0 50%", duration: duration.quick }, 0);
}

// Motion spec moment 4.
export function removeRows(gone: Targets, rest: Targets, remove: () => void) {
  const items = list(gone).slice(0, 10);
  const reduce = reducedMotion();
  return gsap.to(items, {
    x: reduce ? 0 : -16,
    autoAlpha: 0,
    duration: reduce ? duration.instant : duration.base,
    ease: "exit",
    stagger: reduce ? 0 : 0.02,
    onComplete: () => {
      const state = Flip.getState(list(rest));
      remove();
      Flip.from(state, { duration: reduce ? 0 : duration.base, ease: "move" });
    },
  });
}

// Motion spec moment 5.
export function freeze(wash: Element | null, crystal: Element | null, mark: Element) {
  if (reducedMotion()) return fadeOnly(mark);
  const tl = gsap.timeline();
  if (wash) tl.fromTo(wash, { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: 0.6, ease: "move" });
  if (crystal) tl.from(crystal.children, { drawSVG: 0, stagger: 0.06, duration: 0.3 }, "<0.1");
  tl.from(mark, { scale: 0.6, autoAlpha: 0, ease: "mascot", duration: duration.sheet });
  return tl;
}

// Motion spec moment 6, without inertia so release always lands on a stop.
export function sheetDrag(
  el: HTMLElement,
  opts: { handle?: Element | null; scrim?: HTMLElement | null; stops: { full: number; half: number; closed: number }; onClose: () => void },
) {
  const { stops, scrim } = opts;
  const sync = () => {
    if (!scrim) return;
    const y = Number(gsap.getProperty(el, "y"));
    scrim.style.opacity = String(Math.max(0, Math.min(1, (stops.closed - y) / (stops.closed - stops.full))));
  };
  const settle = (y: number) => {
    const target = [stops.full, stops.half, stops.closed].reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
    const reduce = reducedMotion();
    gsap.to(el, {
      y: target,
      duration: reduce ? 0 : duration.sheet,
      ease: "drey",
      onUpdate: sync,
      onComplete: () => {
        if (target === stops.closed) opts.onClose();
      },
    });
  };
  let last = { y: 0, t: 0, v: 0 };
  const drag: Draggable = Draggable.create(el, {
    type: "y",
    trigger: opts.handle ?? el,
    bounds: { minY: stops.full, maxY: stops.closed },
    onPress: () => {
      last = { y: drag.y, t: performance.now(), v: 0 };
    },
    onDrag: () => {
      const t = performance.now();
      if (t > last.t) last = { y: drag.y, t, v: (drag.y - last.y) / (t - last.t) };
      sync();
    },
    // A flick carries the sheet about 150 ms further, so a fast swipe down closes it.
    onRelease: () => settle(drag.y + last.v * 150),
  })[0];
  return drag;
}

export function sheet(el: HTMLElement, scrim: HTMLElement, stops: { full: number; half: number; closed: number }) {
  const snap = (v: number) => [stops.full, stops.half, stops.closed].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  const sync = () => {
    scrim.style.opacity = String((stops.closed - Number(gsap.getProperty(el, "y"))) / (stops.closed - stops.full));
  };
  return Draggable.create(el, {
    type: "y",
    bounds: { minY: stops.full, maxY: stops.closed },
    inertia: !reducedMotion(),
    snap: { y: snap },
    onDrag: sync,
    onThrowUpdate: sync,
  })[0];
}

// Motion spec moment 7.
export function flipOpen(el: Element, change: () => void, controls?: Targets) {
  if (reducedMotion()) {
    change();
    fadeOnly(el);
    return;
  }
  const state = Flip.getState(el);
  change();
  Flip.from(state, { duration: duration.sheet, ease: "move", absolute: true });
  if (controls) gsap.from(controls, { autoAlpha: 0, delay: duration.instant, duration: duration.quick });
}

// Motion spec moment 8.
export function paletteIn(palette: Element, rows?: Targets) {
  if (reducedMotion()) return fadeOnly(palette);
  const tl = gsap.timeline().fromTo(palette, { scale: 0.98, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: duration.quick });
  if (rows) tl.from(list(rows).slice(0, 8), { y: 4, autoAlpha: 0, stagger: 0.02, duration: duration.quick }, "<");
  return tl;
}

// Motion spec moment 9.
export function meterFill(segments: Targets, numbers?: Targets) {
  if (reducedMotion()) return null;
  const tl = gsap.timeline();
  tl.from(segments, { scaleX: 0, transformOrigin: "0 50%", duration: duration.brand, ease: "move", stagger: 0.08 });
  if (numbers) {
    for (const n of list(numbers)) {
      const end = Number(n.getAttribute("data-value") ?? n.textContent ?? 0);
      if (!Number.isFinite(end)) continue;
      const decimals = Number(n.getAttribute("data-decimals") ?? 0);
      const box = { v: 0 };
      tl.to(box, {
        v: end,
        duration: duration.brand,
        ease: "move",
        onUpdate: () => {
          n.textContent = box.v.toFixed(decimals);
        },
      }, 0);
    }
  }
  return tl;
}

// Motion spec moment 10.
export function lockShut(shackle: Element, body: Element, stamp?: Element | null) {
  if (reducedMotion()) return null;
  const tl = gsap
    .timeline()
    .fromTo(shackle, { y: -3 }, { y: 0, duration: duration.instant, ease: "exit" })
    .to(body, { scaleY: 0.94, transformOrigin: "50% 100%", yoyo: true, repeat: 1, duration: 0.06 });
  if (stamp) tl.from(stamp, { rotate: -12, scale: 1.2, autoAlpha: 0, ease: "mascot", duration: duration.base });
  return tl;
}

// Motion spec moment 11.
export function mascotHop(el: Element) {
  if (reducedMotion()) return null;
  return gsap.to(el, { y: -6, yoyo: true, repeat: 1, duration: 0.15, ease: "mascot" });
}

// Motion spec moment 12.
export function drawIn(svg: Element, after?: Targets) {
  if (reducedMotion()) return null;
  const strokes = Array.from(svg.querySelectorAll("path, circle, line, polyline, ellipse, rect")).filter(
    (n) => (n.getAttribute("stroke") ?? "none") !== "none",
  );
  const filled = Array.from(svg.querySelectorAll("path, circle, ellipse, rect")).filter((n) => {
    const fill = n.getAttribute("fill");
    return fill !== null && fill !== "none";
  });
  const tl = gsap.timeline();
  tl.from(strokes, { drawSVG: 0, duration: 0.6, stagger: 0.04, ease: "move" });
  if (filled.length) tl.from(filled, { fillOpacity: 0, duration: 0.3, ease: "drey" }, 0.35);
  if (after) tl.from(after, { y: 6, autoAlpha: 0, stagger: 0.08, duration: duration.base }, 0.6);
  return tl;
}

// Motion spec moment 13; the logo marks its parts with data-part.
export function logoDraw(svg: Element) {
  if (reducedMotion()) return null;
  const part = (name: string) => svg.querySelectorAll(`[data-part="${name}"]`);
  return gsap
    .timeline()
    .from(part("body"), { drawSVG: 0, fillOpacity: 0, duration: 0.4, ease: "move" })
    .from(part("cap"), { drawSVG: 0, fillOpacity: 0, duration: duration.sheet, ease: "move" }, "-=0.1")
    .from(part("hatch"), { drawSVG: 0, duration: duration.base, stagger: 0.03 }, "-=0.1")
    .from(part("stem"), { drawSVG: 0, duration: duration.base, ease: "move" }, "<")
    .from(part("leaf"), { scale: 0, transformOrigin: "0% 50%", ease: "mascot", duration: duration.base });
}

// Motion spec moment 1, the tick.
export function tickIn(path: Element) {
  if (reducedMotion()) return fadeOnly(path);
  return gsap.fromTo(path, { drawSVG: 0 }, { drawSVG: "100%", duration: duration.base, ease: "drey" });
}

export function riseIn(targets: Targets, opts: { y?: number; stagger?: number; max?: number; delay?: number } = {}) {
  const items = list(targets).slice(0, opts.max ?? 12);
  if (!items.length) return null;
  if (reducedMotion()) return fadeOnly(items, { delay: 0 });
  return gsap.from(items, {
    y: opts.y ?? 6,
    autoAlpha: 0,
    duration: duration.base,
    stagger: opts.stagger ?? 0.03,
    delay: opts.delay ?? 0,
    ease: "drey",
    clearProps: "transform,opacity,visibility",
  });
}

export function fadeSwap(el: Element, change: () => void) {
  const reduce = reducedMotion();
  return gsap
    .timeline()
    .to(el, { autoAlpha: 0, duration: reduce ? 0.06 : duration.instant, ease: "exit", onComplete: change })
    .to(el, { autoAlpha: 1, duration: reduce ? 0.06 : duration.quick, ease: "drey" });
}

export function toastIn(el: Element) {
  if (reducedMotion()) return fadeOnly(el);
  return gsap.fromTo(el, { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: duration.sheet, ease: "drey" });
}

export function toastOut(el: Element, onComplete?: () => void) {
  return gsap.to(el, { autoAlpha: 0, y: reducedMotion() ? 0 : 8, duration: duration.instant, ease: "exit", onComplete });
}

export function oncePerSession(key: string): boolean {
  try {
    const k = `drey-once:${key}`;
    if (sessionStorage.getItem(k)) return false;
    sessionStorage.setItem(k, "1");
    return true;
  } catch {
    return true;
  }
}

export function oncePerDay(key: string): boolean {
  try {
    const k = `drey-day:${key}`;
    const today = new Date().toDateString();
    if (localStorage.getItem(k) === today) return false;
    localStorage.setItem(k, today);
    return true;
  } catch {
    return true;
  }
}

export const moments = [
  { id: 1, name: "Upload lands", trigger: "Files dropped or picked", duration: "250 ms flight · ring follows real progress · 200 ms tick", ease: "drey", stagger: "40 ms per file, first 8 only", reduced: "No flight. Ring and tick swap in with a 120 ms fade." },
  { id: 2, name: "Move by drag", trigger: "Pointer down and move 6 px on a row", duration: "160 ms lift · 200 ms reflow", ease: "drey / move", stagger: "None", reduced: "No lift or morph. Rows jump, then a 120 ms fade on the moved row." },
  { id: 3, name: "Share link copied", trigger: "Copy link pressed", duration: "160 ms", ease: "drey", stagger: "None", reduced: "Label swap only." },
  { id: 4, name: "Delete and undo", trigger: "Delete button, or ⌫ on a keyboard", duration: "200 ms out · 250 ms toast", ease: "exit / drey", stagger: "20 ms per row, first 10 only", reduced: "Fade only, no travel. Toast appears without rising." },
  { id: 5, name: "Freeze and thaw", trigger: "Item moved to Deep freeze or brought back", duration: "900 ms", ease: "move, mascot for the mark", stagger: "6 lines of the crystal, 60 ms", reduced: "Mark appears with a 120 ms fade, no wash." },
  { id: 6, name: "Phone sheet", trigger: "More pressed, or a drag on the handle", duration: "250 ms snap · flick uses inertia", ease: "drey", stagger: "None", reduced: "Snaps without travel; scrim fades 120 ms." },
  { id: 7, name: "Photo opens", trigger: "Tile opened", duration: "250 ms", ease: "move", stagger: "Controls after 120 ms", reduced: "Crossfade 120 ms." },
  { id: 8, name: "Command palette", trigger: "⌘K or the search bar", duration: "160 ms", ease: "drey", stagger: "20 ms per row", reduced: "Fade only." },
  { id: 9, name: "Storage meter fills", trigger: "First visit of the day to Home or Storage", duration: "900 ms", ease: "move", stagger: "80 ms per segment", reduced: "Static final state." },
  { id: 10, name: "Lock clicks shut", trigger: "Lock until a date confirmed", duration: "200 ms", ease: "mascot", stagger: "None", reduced: "Static locked state." },
  { id: 11, name: "Acorn moods", trigger: "Empty, waiting, success and offline moments", duration: "250 ms pose · 120 ms blink", ease: "mascot", stagger: "Blink every 6 s on empty states only", reduced: "Pose swaps with no morph; no blink or hop." },
  { id: 12, name: "Empty state draws", trigger: "An empty place opens, once per session", duration: "900 ms", ease: "move", stagger: "Lines 40 ms apart", reduced: "Shown complete." },
  { id: 13, name: "Logo draws", trigger: "App start, sign-in and the marketing hero", duration: "900 ms", ease: "move, mascot for the leaf", stagger: "Hatching 30 ms per line", reduced: "Logo shown complete." },
  { id: 14, name: "Marketing hero", trigger: "Landing page opens and scrolls", duration: "600 ms words · scroll-linked sketches", ease: "drey", stagger: "40 ms per word", reduced: "Everything shown; no scroll-linked motion." },
] as const;
