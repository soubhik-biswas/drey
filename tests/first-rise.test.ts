import { describe, expect, it } from "vitest";
import { FIRST_RISE, firstScreenful, riseStagger } from "@/client/first-rise";
import { landingNow } from "@/components/library/tile-flight";

const rows = (count: number, height: number) => Array.from({ length: count }, (_, i) => i * height);

describe("first paint rise", () => {
  it("takes only the items that start inside the window", () => {
    expect(firstScreenful(rows(100, 56), 400)).toBe(8);
    expect(firstScreenful([0, 0, 0, 180, 180, 180, 900, 900], 800)).toBe(6);
  });

  it("never takes more than the cap, however tall the window is", () => {
    expect(firstScreenful(rows(500, 10), 100000)).toBe(FIRST_RISE.most);
    expect(firstScreenful(rows(500, 10), 100000, 5)).toBe(5);
  });

  it("takes nothing from an empty folder or one that starts below the window", () => {
    expect(firstScreenful([], 800)).toBe(0);
    expect(firstScreenful([900, 960], 800)).toBe(0);
  });

  it("stops at the first item below the window, even if later ones are higher", () => {
    expect(firstScreenful([0, 60, 900, 120], 800)).toBe(2);
  });

  it("keeps the usual gap for a few items and none for one", () => {
    expect(riseStagger(0)).toBe(0);
    expect(riseStagger(1)).toBe(0);
    expect(riseStagger(6)).toBe(FIRST_RISE.step);
  });

  it("starts the last item within the spread, so nothing waits long", () => {
    for (let count = 2; count <= FIRST_RISE.most; count++) {
      expect(riseStagger(count) * (count - 1)).toBeLessThanOrEqual(FIRST_RISE.spread + 1e-9);
    }
    expect(riseStagger(FIRST_RISE.most) * (FIRST_RISE.most - 1) + 0.2).toBeLessThanOrEqual(0.4);
  });

  it("is not held back when no picture is flying home", () => {
    expect(landingNow()).toBe(false);
  });
});
