import { describe, expect, it } from "vitest";
import { LONG_PRESS_MS, keepsOwnMenu, pressMoved } from "@/components/library/item-menu";

describe("opening an item's menu by right-click or long press", () => {
  it("treats a small wobble as the same press and a scroll as a different gesture", () => {
    expect(pressMoved({ x: 100, y: 100 }, { x: 104, y: 103 })).toBe(false);
    expect(pressMoved({ x: 100, y: 100 }, { x: 100, y: 130 })).toBe(true);
    expect(pressMoved({ x: 100, y: 100 }, { x: 92, y: 92 })).toBe(true);
  });

  it("waits about half a second, like the system's own long press", () => {
    expect(LONG_PRESS_MS).toBeGreaterThanOrEqual(400);
    expect(LONG_PRESS_MS).toBeLessThanOrEqual(600);
  });

  it("leaves the browser's own menu on a field being typed in", () => {
    expect(keepsOwnMenu("INPUT", false)).toBe(true);
    expect(keepsOwnMenu("TEXTAREA", false)).toBe(true);
    expect(keepsOwnMenu("SPAN", true)).toBe(true);
    expect(keepsOwnMenu("A", false)).toBe(false);
    expect(keepsOwnMenu("IMG", false)).toBe(false);
  });
});
