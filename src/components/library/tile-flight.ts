import { FLIGHT, arriveFromViewer, boxOf, flightFrom, leaveTile, leaveViewer, onScreen } from "@/client/flight";
import { noteImage } from "@/client/media-shape";
import { duration, gsap, reducedMotion } from "@/client/motion";

const TILE_PICTURE = "[data-flight-id]";
const VIEWER_PICTURE = "[data-flight]";

let landedAt = -Infinity;

export const stillLanding = (landed: number, now: number) => now - landed < FLIGHT.back * 1000;

export const landingNow = (now = performance.now()) => stillLanding(landedAt, now);

// The picture inside the pressed link carries the file's name in data-flight-id.
export function noteTile(e: React.MouseEvent<HTMLElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.currentTarget;
  const pic = link.matches(TILE_PICTURE) ? link : link.querySelector<HTMLElement>(TILE_PICTURE);
  if (!pic?.dataset.flightId) return;
  const img = pic.querySelector("img");
  const drawn = img?.complete && img.naturalWidth > 0 ? img : null;
  noteImage(drawn);
  leaveTile(pic.dataset.flightId, boxOf(pic), Date.now(), drawn ? drawn.currentSrc || drawn.src : undefined);
}

export function noteViewer(stage: HTMLElement | null, id: string | null) {
  const pic = stage?.querySelector(VIEWER_PICTURE);
  if (!pic || !id) return;
  const shown = [...pic.querySelectorAll("img")].filter((img) => img.complete && img.naturalWidth > 0).pop();
  if (shown) leaveViewer(id, boxOf(pic), shown.currentSrc || shown.src);
}

// The picture that was just open travels back to its tile on a copy, so the tile itself is never touched.
export function landOnTile(root: HTMLElement | null) {
  const mark = arriveFromViewer();
  if (!root || !mark || reducedMotion()) return;
  const pic = [...root.querySelectorAll<HTMLElement>(TILE_PICTURE)].find((el) => el.dataset.flightId === mark.id);
  if (!pic) return;
  const rest = boxOf(pic);
  const fly = onScreen(rest, window.innerWidth, window.innerHeight) ? flightFrom(rest, mark.box) : null;
  if (!fly) return;
  const copy = document.createElement("img");
  copy.alt = "";
  copy.draggable = false;
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    position: "fixed",
    left: `${mark.box.x}px`,
    top: `${mark.box.y}px`,
    width: `${mark.box.w}px`,
    height: `${mark.box.h}px`,
    objectFit: "contain",
    zIndex: "39",
    pointerEvents: "none",
  });
  copy.src = mark.src;
  document.body.append(copy);
  landedAt = performance.now();
  gsap
    .timeline({ onComplete: () => copy.remove() })
    .to(copy, { x: fly.x, y: fly.y, scale: fly.scale, duration: FLIGHT.back, ease: "move" })
    .to(copy, { autoAlpha: 0, duration: duration.instant, ease: "none" }, FLIGHT.back - duration.instant);
}
