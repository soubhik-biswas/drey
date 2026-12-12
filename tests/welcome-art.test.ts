import { describe, expect, it } from "vitest";
import { FOLDERS, c01, eBack, photoSpecs, rng, spring, themeOf, wrapPi, type Spring } from "@/client/welcome/art";

describe("welcome photos", () => {
  it("are the same 90 photos every visit, in the four folders the sort shows", () => {
    const a = photoSpecs();
    const b = photoSpecs();
    expect(a).toEqual(b);
    expect(a).toHaveLength(90);
    const perFolder = FOLDERS.map((_, i) => a.filter((s) => s.cat === i).length);
    expect(perFolder).toEqual([26, 26, 20, 18]);
  });

  it("are shuffled so no folder arrives in one block", () => {
    const cats = photoSpecs().map((s) => s.cat);
    const longestRun = cats.reduce((acc, c, i) => (i && c === cats[i - 1] ? { run: acc.run + 1, max: Math.max(acc.max, acc.run + 1) } : { run: 1, max: acc.max }), { run: 0, max: 0 }).max;
    expect(longestRun).toBeLessThan(6);
  });
});

describe("welcome motion maths", () => {
  it("settles a spring on its target and reports when it stops", () => {
    const s: Spring = { x: 0, v: 0 };
    let moving = true;
    let frames = 0;
    while (moving && frames < 600) {
      moving = spring(s, 1, 150, 21, 1 / 60);
      frames++;
    }
    expect(moving).toBe(false);
    expect(s).toEqual({ x: 1, v: 0 });
    expect(frames).toBeLessThan(120);
  });

  it("stays stable when a frame is very late", () => {
    const s: Spring = { x: 0, v: 0 };
    spring(s, 1, 700, 44, 0.05);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x)).toBeLessThan(2);
  });

  it("overshoots only inside the pop and lands exactly", () => {
    expect(eBack(0, 2)).toBe(0);
    expect(eBack(1, 2)).toBe(1);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => eBack(i / 50, 2)))).toBeGreaterThan(1);
  });

  it("keeps angles within half a turn and clamps to 0..1", () => {
    expect(wrapPi(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapPi(-3 * Math.PI)).toBeCloseTo(-Math.PI);
    expect(c01(-1)).toBe(0);
    expect(c01(2)).toBe(1);
  });

  it("repeats the same random sequence for the same seed", () => {
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("welcome theme", () => {
  const root = (theme?: string) => ({ dataset: theme ? { theme } : {} }) as HTMLElement;

  it("follows a chosen theme, then the system", () => {
    expect(themeOf(root("dark"), false)).toBe("dark");
    expect(themeOf(root("light"), true)).toBe("light");
    expect(themeOf(root(), true)).toBe("dark");
    expect(themeOf(root(), false)).toBe("light");
  });
});
