export type Box = { x: number; y: number; w: number; h: number };
export type Flight = { x: number; y: number; scale: number };
type Mark = { id: string; box: Box; at: number; src?: string };

export const FLIGHT = { open: 0.3, back: 0.25 } as const;
const OPEN_WITHIN = 2500;
const BACK_WITHIN = 400;

let fromTile: Mark | null = null;
let fromViewer: Mark | null = null;

export const flightId = (storage: string, path: string) => `${storage}/${path}`;

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

// One scale for both axes, so the picture keeps its shape while it travels.
export function flightFrom(from: Box, resting: Box): Flight | null {
  if (!(from.w > 0 && from.h > 0 && resting.w > 0 && resting.h > 0)) return null;
  return {
    scale: Math.max(from.w / resting.w, from.h / resting.h),
    x: from.x + from.w / 2 - (resting.x + resting.w / 2),
    y: from.y + from.h / 2 - (resting.y + resting.h / 2),
  };
}

export function onScreen(box: Box, width: number, height: number): boolean {
  return box.w > 0 && box.h > 0 && box.x < width && box.x + box.w > 0 && box.y < height && box.y + box.h > 0;
}

export function leaveTile(id: string, box: Box, now = Date.now()) {
  fromTile = { id, box, at: now };
}

export function arriveFromTile(id: string, now = Date.now()): Box | null {
  const mark = fromTile;
  fromTile = null;
  return mark && mark.id === id && now - mark.at <= OPEN_WITHIN ? mark.box : null;
}

export function leaveViewer(id: string, box: Box, src: string, now = Date.now()) {
  fromViewer = { id, box, src, at: now };
}

export function arriveFromViewer(now = Date.now()): { id: string; box: Box; src: string } | null {
  const mark = fromViewer;
  fromViewer = null;
  return mark?.src && now - mark.at <= BACK_WITHIN ? { id: mark.id, box: mark.box, src: mark.src } : null;
}
