// Drey motion. GSAP 3.13+ (all plugins ship free). Import once on the client.
import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { Flip } from "gsap/Flip";
import { Draggable } from "gsap/Draggable";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

gsap.registerPlugin(CustomEase, Flip, Draggable, InertiaPlugin, DrawSVGPlugin, MorphSVGPlugin, MotionPathPlugin);

/** Timing tokens, in seconds for GSAP. Mirrors --duration-* in tokens.css. */
export const duration = { instant: 0.12, quick: 0.16, base: 0.2, sheet: 0.25, brand: 0.9 } as const;

/** The four eases. Mirrors --ease-* in tokens.css. */
export const ease = {
  drey: CustomEase.create("drey", "0.2,0.8,0.2,1"),     // default: things arriving
  move: CustomEase.create("move", "0.65,0,0.35,1"),     // things changing place
  exit: CustomEase.create("exit", "0.4,0,1,1"),         // things leaving
  mascot: CustomEase.create("mascot", "M0,0 C0.34,1.56 0.64,1 1,1"), // small overshoot, mascot and marks only
} as const;

/** True when the person asked their system for less motion. Check before every moment. */
export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

gsap.defaults({ duration: duration.base, ease: "drey" });

/** Shrinks any timeline to a 120 ms settle when reduced motion is on. */
export function respectMotion<T extends gsap.core.Timeline | gsap.core.Tween>(t: T): T {
  if (reducedMotion()) t.duration(duration.instant);
  return t;
}

/** Reflow a list after rows are added, moved or removed (moments 2 and 4). */
export function reflow(rows: Element[], change: () => void) {
  const state = Flip.getState(rows);
  change();
  return Flip.from(state, { duration: reducedMotion() ? 0 : duration.base, ease: "move" });
}

/** Copy-link confirmation (moment 3). */
export function copied(icon: SVGPathElement, tickPath: string, marker: Element) {
  return respectMotion(gsap.timeline()
    .to(icon, { morphSVG: tickPath, duration: duration.quick })
    .fromTo(marker, { scaleX: 0 }, { scaleX: 1, transformOrigin: "0 50%", duration: duration.quick }, 0));
}

/** Phone sheet with snap points (moment 6). Returns the Draggable. */
export function sheet(el: HTMLElement, scrim: HTMLElement, stops: { full: number; half: number; closed: number }) {
  const snap = (v: number) => [stops.full, stops.half, stops.closed].reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  const sync = () => { scrim.style.opacity = String((stops.closed - Number(gsap.getProperty(el, "y"))) / (stops.closed - stops.full)); };
  return Draggable.create(el, { type: "y", bounds: { minY: stops.full, maxY: stops.closed }, inertia: !reducedMotion(), snap: { y: snap }, onDrag: sync, onThrowUpdate: sync })[0];
}

/** The fourteen moments, for docs and tests. Full spec: design/handoff/specs/motion.md */
export const moments = [
  { id: 1, name: "Upload lands", trigger: "Files dropped or picked", duration: "250 ms flight \u00b7 ring follows real progress \u00b7 200 ms tick", ease: "drey", stagger: "40 ms per file, first 8 only", reduced: "No flight. Ring and tick swap in with a 120 ms fade." },
  { id: 2, name: "Move by drag", trigger: "Pointer down and move 6 px on a row", duration: "160 ms lift \u00b7 200 ms reflow", ease: "drey / move", stagger: "None", reduced: "No lift or morph. Rows jump, then a 120 ms fade on the moved row." },
  { id: 3, name: "Share link copied", trigger: "Copy link pressed", duration: "160 ms", ease: "drey", stagger: "None", reduced: "Label swap only." },
  { id: 4, name: "Delete and undo", trigger: "Delete button, or \u232b on a keyboard", duration: "200 ms out \u00b7 250 ms toast", ease: "exit / drey", stagger: "20 ms per row, first 10 only", reduced: "Fade only, no travel. Toast appears without rising." },
  { id: 5, name: "Freeze and thaw", trigger: "Item moved to Deep freeze or brought back", duration: "900 ms", ease: "move, mascot for the mark", stagger: "6 lines of the crystal, 60 ms", reduced: "Mark appears with a 120 ms fade, no wash." },
  { id: 6, name: "Phone sheet", trigger: "More pressed, or a drag on the handle", duration: "250 ms snap \u00b7 flick uses inertia", ease: "drey", stagger: "None", reduced: "Snaps without travel; scrim fades 120 ms." },
  { id: 7, name: "Photo opens", trigger: "Tile opened", duration: "250 ms", ease: "move", stagger: "Controls after 120 ms", reduced: "Crossfade 120 ms." },
  { id: 8, name: "Command palette", trigger: "\u2318K or the search bar", duration: "160 ms", ease: "drey", stagger: "20 ms per row", reduced: "Fade only." },
  { id: 9, name: "Storage meter fills", trigger: "First visit of the day to Home or Storage", duration: "900 ms", ease: "move", stagger: "80 ms per segment", reduced: "Static final state." },
  { id: 10, name: "Lock clicks shut", trigger: "Lock until a date confirmed", duration: "200 ms", ease: "mascot", stagger: "None", reduced: "Static locked state." },
  { id: 11, name: "Acorn moods", trigger: "Empty, waiting, success and offline moments", duration: "250 ms pose \u00b7 120 ms blink", ease: "mascot", stagger: "Blink every 6 s on empty states only", reduced: "Pose swaps with no morph; no blink or hop." },
  { id: 12, name: "Empty state draws", trigger: "An empty place opens, once per session", duration: "900 ms", ease: "move", stagger: "Lines 40 ms apart", reduced: "Shown complete." },
  { id: 13, name: "Logo draws", trigger: "App start, sign-in and the marketing hero", duration: "900 ms", ease: "move, mascot for the leaf", stagger: "Hatching 30 ms per line", reduced: "Logo shown complete." },
  { id: 14, name: "Marketing hero", trigger: "Landing page opens and scrolls", duration: "600 ms words \u00b7 scroll-linked sketches", ease: "drey", stagger: "40 ms per word", reduced: "Everything shown; no scroll-linked motion." }
] as const;
