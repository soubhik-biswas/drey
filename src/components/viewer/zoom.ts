export type View = { s: number; x: number; y: number };
export type Point = { x: number; y: number };

export const REST: View = { s: 1, x: 0, y: 0 };
export const MAX_ZOOM = 5;
export const TAP_ZOOM = 2.5;

export const between = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const zoomLevel = (s: number) => Math.min(Math.max(s, 1), MAX_ZOOM);

// The picture may be dragged until its edge meets the edge of its box, never further.
export function settle(next: View, width: number, height: number): View {
  const s = zoomLevel(next.s);
  if (s === 1) return REST;
  const mx = (width * (s - 1)) / 2;
  const my = (height * (s - 1)) / 2;
  return { s, x: Math.min(Math.max(next.x, -mx), mx), y: Math.min(Math.max(next.y, -my), my) };
}

// Keeps the spot that was under the fingers at the start under them as the picture grows.
export function zoomAround(from: View, was: Point, now: Point, s: number, centre: Point): View {
  const k = s / from.s;
  return { s, x: now.x - centre.x - k * (was.x - centre.x - from.x), y: now.y - centre.y - k * (was.y - centre.y - from.y) };
}
