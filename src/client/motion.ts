import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { Flip } from "gsap/Flip";
import { Draggable } from "gsap/Draggable";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";

export const duration = { instant: 0.12, quick: 0.16, base: 0.2, sheet: 0.25, brand: 0.9 } as const;

let ready = false;

function initMotion() {
  if (ready || typeof window === "undefined") return;
  gsap.registerPlugin(CustomEase, Flip, Draggable, DrawSVGPlugin, MorphSVGPlugin);
  CustomEase.create("drey", "0.2,0.8,0.2,1");
  CustomEase.create("move", "0.65,0,0.35,1");
  CustomEase.create("exit", "0.4,0,1,1");
  CustomEase.create("mascot", "M0,0 C0.34,1.56 0.64,1 1,1");
  gsap.defaults({ duration: duration.base, ease: "drey" });
  ready = true;
}

initMotion();

export { gsap };

export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Targets = gsap.TweenTarget;

function list(t: Targets): Element[] {
  return gsap.utils.toArray<Element>(t);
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

// Motion spec moment 8.
export function paletteIn(palette: Element, rows?: Targets) {
  // opacity, not autoAlpha: visibility:hidden would drop focus already inside the palette
  if (reducedMotion()) return gsap.fromTo(palette, { opacity: 0 }, { opacity: 1, duration: duration.instant, ease: "none" });
  const tl = gsap.timeline().fromTo(palette, { scale: 0.98, opacity: 0 }, { scale: 1, opacity: 1, duration: duration.quick });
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
