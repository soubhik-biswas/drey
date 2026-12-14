import { describe, expect, it } from "vitest";
import { beingMoved, canCarry, canLandIn, createMoving, type Move } from "@/components/library/moving";

const running: Move[] = [{ keys: ["Photos/a.jpg", "Photos/Trip/"], dest: "Photos/Goa/" }];

describe("what a drag may carry while a move is still running", () => {
  it("carries anything when nothing is on the move", () => {
    expect(canCarry(["Photos/a.jpg", "Photos/Trip/"], [])).toBe(true);
  });

  it("refuses the items that are being moved, and a whole drag that includes one of them", () => {
    expect(canCarry(["Photos/a.jpg"], running)).toBe(false);
    expect(canCarry(["Photos/Trip/"], running)).toBe(false);
    expect(canCarry(["Photos/b.jpg", "Photos/a.jpg"], running)).toBe(false);
    expect(canCarry(["Photos/b.jpg"], running)).toBe(true);
  });

  it("refuses what sits inside a folder on the move, so its contents cannot be split", () => {
    expect(canCarry(["Photos/Trip/day1.jpg"], running)).toBe(false);
    expect(canCarry(["Photos/Trip/Day 2/"], running)).toBe(false);
    expect(canCarry(["Photos/Trip.jpg", "Photos/Trips/"], running)).toBe(true);
  });

  it("refuses a folder that holds something on the move, and the folder the move is going to", () => {
    expect(canCarry(["Photos/"], running)).toBe(false);
    expect(canCarry(["Photos/Goa/"], running)).toBe(false);
    expect(canCarry(["Videos/"], running)).toBe(true);
  });

  it("still lets other files join the same destination, but not land in a folder on the move", () => {
    expect(canLandIn("Photos/Goa/", running)).toBe(true);
    expect(canLandIn("", running)).toBe(true);
    expect(canLandIn("Photos/Trip/", running)).toBe(false);
    expect(canLandIn("Photos/Trip/Day 2/", running)).toBe(false);
  });

  it("marks as busy only what is moving, not the folders around it", () => {
    expect(beingMoved("Photos/a.jpg", running)).toBe(true);
    expect(beingMoved("Photos/Trip/day1.jpg", running)).toBe(true);
    expect(beingMoved("Photos/", running)).toBe(false);
    expect(beingMoved("Photos/Goa/", running)).toBe(false);
    expect(beingMoved("Photos/b.jpg", running)).toBe(false);
  });
});

describe("keeping track of running moves", () => {
  it("holds a move until it settles, and tells whoever is watching each time", () => {
    const m = createMoving();
    let told = 0;
    const stop = m.subscribe(() => told++);
    const free = m.hold(1, ["Photos/a.jpg"], "Photos/Goa/");
    expect(m.get()).toEqual([{ bucket: 1, keys: ["Photos/a.jpg"], dest: "Photos/Goa/" }]);
    expect(told).toBe(1);
    free();
    expect(m.get()).toEqual([]);
    expect(told).toBe(2);
    stop();
    m.hold(1, ["Photos/b.jpg"], "");
    expect(told).toBe(2);
  });

  it("lets go of one move without touching another that carries the same paths", () => {
    const m = createMoving();
    const first = m.hold(1, ["Photos/a.jpg"], "Photos/Goa/");
    const second = m.hold(2, ["Photos/a.jpg"], "Photos/Goa/");
    first();
    expect(m.get()).toEqual([{ bucket: 2, keys: ["Photos/a.jpg"], dest: "Photos/Goa/" }]);
    first();
    expect(m.get()).toHaveLength(1);
    second();
    expect(m.get()).toEqual([]);
  });

  it("gives a new list each time, so a screen that watches it redraws", () => {
    const m = createMoving();
    const before = m.get();
    const free = m.hold(1, ["a.jpg"], "b/");
    expect(m.get()).not.toBe(before);
    const during = m.get();
    free();
    expect(m.get()).not.toBe(during);
  });
});
