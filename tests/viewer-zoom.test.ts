import { describe, expect, it } from "vitest";
import { MAX_ZOOM, REST, TAP_ZOOM, settle, zoomAround, type Point, type View } from "@/components/viewer/zoom";

const centre: Point = { x: 195, y: 300 };
// Where a spot of the picture, measured from its centre before any zoom, sits on screen.
const onScreen = (v: View, spot: Point): Point => ({ x: centre.x + v.x + v.s * spot.x, y: centre.y + v.y + v.s * spot.y });

describe("zooming a picture", () => {
  it("keeps the spot under a double-tap where it was", () => {
    const tap = { x: 300, y: 250 };
    const spot = { x: tap.x - centre.x, y: tap.y - centre.y };
    const v = zoomAround(REST, tap, tap, TAP_ZOOM, centre);
    expect(onScreen(v, spot).x).toBeCloseTo(tap.x);
    expect(onScreen(v, spot).y).toBeCloseTo(tap.y);
  });

  it("follows the fingers of a pinch that also moves", () => {
    const from: View = { s: 2, x: 40, y: -30 };
    const was = { x: 120, y: 340 };
    const now = { x: 150, y: 310 };
    const spot = { x: (was.x - centre.x - from.x) / from.s, y: (was.y - centre.y - from.y) / from.s };
    const v = zoomAround(from, was, now, 3.2, centre);
    expect(onScreen(v, spot).x).toBeCloseTo(now.x);
    expect(onScreen(v, spot).y).toBeCloseTo(now.y);
  });

  it("never shrinks below the fitted size or grows past the limit", () => {
    expect(settle({ s: 0.4, x: 80, y: 80 }, 390, 260)).toEqual(REST);
    expect(settle({ s: 9, x: 0, y: 0 }, 390, 260).s).toBe(MAX_ZOOM);
  });

  it("stops a drag when the picture's edge reaches the edge of its box", () => {
    const v = settle({ s: 2, x: 5000, y: -5000 }, 390, 260);
    expect(v).toEqual({ s: 2, x: 195, y: -130 });
    expect(settle({ s: 2, x: 20, y: 10 }, 390, 260)).toEqual({ s: 2, x: 20, y: 10 });
  });
});
