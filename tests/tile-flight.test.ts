import { describe, expect, it } from "vitest";
import { arriveFromTile, arriveFromViewer, flightFrom, flightId, leaveTile, leaveViewer, onScreen } from "@/client/flight";

const tile = { x: 100, y: 200, w: 160, h: 120 };
const stage = { x: 0, y: 64, w: 1280, h: 720 };

describe("a picture travelling between its tile and the viewer", () => {
  it("starts over the tile, centred on it, with one scale for both directions", () => {
    const f = flightFrom(tile, stage)!;
    expect(f.scale).toBeCloseTo(Math.max(160 / 1280, 120 / 720));
    expect(f.x).toBeCloseTo(180 - 640);
    expect(f.y).toBeCloseTo(260 - 424);
  });

  it("does not fly from or to something with no size", () => {
    expect(flightFrom({ ...tile, w: 0 }, stage)).toBeNull();
    expect(flightFrom(tile, { ...stage, h: 0 })).toBeNull();
  });

  it("knows when a tile is in view", () => {
    expect(onScreen(tile, 1440, 900)).toBe(true);
    expect(onScreen({ ...tile, y: 950 }, 1440, 900)).toBe(false);
    expect(onScreen({ ...tile, y: -130 }, 1440, 900)).toBe(false);
    expect(onScreen({ ...tile, x: 1500 }, 1440, 900)).toBe(false);
  });

  it("names a file by its storage and path", () => {
    expect(flightId("family-drive", "Photos/a.jpg")).toBe("family-drive/Photos/a.jpg");
  });
});

describe("remembering where a picture came from", () => {
  it("opens from the tile that was pressed, once, and only for that file", () => {
    leaveTile("s/a.jpg", tile, 1000);
    expect(arriveFromTile("s/b.jpg", 1100)).toBeNull();
    leaveTile("s/a.jpg", tile, 1000);
    expect(arriveFromTile("s/a.jpg", 1100)).toEqual(tile);
    expect(arriveFromTile("s/a.jpg", 1200)).toBeNull();
  });

  it("forgets the tile when the viewer took too long to open", () => {
    leaveTile("s/a.jpg", tile, 1000);
    expect(arriveFromTile("s/a.jpg", 1000 + 2501)).toBeNull();
  });

  it("goes back to the tile only straight after the viewer closed", () => {
    leaveViewer("s/a.jpg", stage, "/api/preview?x=1", 1000);
    expect(arriveFromViewer(1300)).toEqual({ id: "s/a.jpg", box: stage, src: "/api/preview?x=1" });
    expect(arriveFromViewer(1310)).toBeNull();
    leaveViewer("s/a.jpg", stage, "/api/preview?x=1", 1000);
    expect(arriveFromViewer(1401)).toBeNull();
  });

  it("does not go back without a picture to show", () => {
    leaveViewer("s/a.jpg", stage, "", 1000);
    expect(arriveFromViewer(1100)).toBeNull();
  });
});
