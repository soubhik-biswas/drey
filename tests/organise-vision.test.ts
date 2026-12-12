import { describe, expect, it } from "vitest";
import { alike, BLUR_CEILING, BLUR_FLOOR, blurLimit, brightnessOf, groupSimilar, hamming, perceptualHash, resizeGray, sharpness, toneOfPixels, type Shot } from "@/lib/organise/vision";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scene(seed: number, w = 256, h = 192): Float32Array {
  const r = mulberry32(seed);
  const waves = Array.from({ length: 5 }, () => [r() * 0.08, r() * 0.08, r() * 6, 20 + r() * 40]);
  const blobs = Array.from({ length: 6 }, () => [r() * w, r() * h, 10 + r() * 40, r() * 200 - 100]);
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 120;
      for (const [fx, fy, ph, amp] of waves) v += amp * Math.sin(x * fx + y * fy + ph);
      for (const [bx, by, br, amp] of blobs) if ((x - bx) ** 2 + (y - by) ** 2 < br * br) v += amp;
      g[y * w + x] = Math.max(0, Math.min(255, v));
    }
  return g;
}

function boxBlur(g: Float32Array, w: number, h: number, radius: number): Float32Array {
  const out = new Float32Array(g.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          s += g[yy * w + xx];
          n++;
        }
      out[y * w + x] = s / n;
    }
  return out;
}

const fill = (n: number, rgb: [number, number, number]) => {
  const a = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) a.set([...rgb, 255], i * 4);
  return a;
};

describe("colour", () => {
  it("names plain colours", () => {
    expect(toneOfPixels(fill(64, [20, 20, 30]))).toBe("dark");
    expect(toneOfPixels(fill(64, [230, 150, 80]))).toBe("warm");
    expect(toneOfPixels(fill(64, [90, 140, 210]))).toBe("cool");
    expect(toneOfPixels(fill(64, [80, 160, 70]))).toBe("green");
    expect(toneOfPixels(fill(64, [235, 235, 230]))).toBe("bright");
    expect(toneOfPixels(fill(64, [128, 120, 118]))).toBe("neutral");
  });

  it("sees a sunset behind a dark foreground as warm, where an average colour would not", () => {
    const sky = fill(55, [250, 150, 60]);
    const ground = fill(45, [30, 28, 34]);
    const photo = new Uint8ClampedArray([...sky, ...ground]);
    expect(toneOfPixels(photo)).toBe("warm");
  });

  it("lets vivid pixels outweigh a dull background", () => {
    const wall = fill(65, [150, 145, 140]);
    const leaves = fill(35, [40, 170, 50]);
    expect(toneOfPixels(new Uint8ClampedArray([...wall, ...leaves]))).toBe("green");
  });
});

describe("perceptual hash", () => {
  const W = 256;
  const H = 192;

  it("survives resizing, brightening and noise", () => {
    const g = scene(1);
    const base = perceptualHash(g, W, H);
    const small = resizeGray(g, W, H, 128, 96);
    expect(hamming(base, perceptualHash(small, 128, 96))).toBeLessThanOrEqual(4);
    const brighter = g.map((v) => Math.min(255, v + 14));
    expect(hamming(base, perceptualHash(brighter, W, H))).toBeLessThanOrEqual(4);
    const r = mulberry32(9);
    const noisy = g.map((v) => Math.max(0, Math.min(255, v + (r() - 0.5) * 16)));
    expect(hamming(base, perceptualHash(noisy, W, H))).toBeLessThanOrEqual(4);
  });

  it("keeps different pictures apart", () => {
    const hashes = Array.from({ length: 12 }, (_, i) => perceptualHash(scene(100 + i), W, H));
    for (let i = 0; i < hashes.length; i++) for (let j = i + 1; j < hashes.length; j++) expect(hamming(hashes[i], hashes[j])).toBeGreaterThan(12);
  });

  it("is 64 bits of hex", () => {
    expect(perceptualHash(scene(3), W, H)).toMatch(/^[0-9a-f]{16}$/);
    expect(hamming("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hamming("0f00000000000000", "0000000000000001")).toBe(5);
  });
});

describe("similar groups", () => {
  function bruteForce(shots: Shot[]): string[][] {
    const parent = shots.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < shots.length; i++) for (let j = i + 1; j < shots.length; j++) if (alike(shots[i], shots[j])) parent[find(i)] = find(j);
    const groups = new Map<number, string[]>();
    shots.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), s.id]));
    return [...groups.values()].filter((g) => g.length > 1);
  }
  const norm = (gs: string[][]) => gs.map((g) => [...g].sort().join(",")).sort();

  it("finds exactly the groups a full comparison finds", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = mulberry32(seed);
      const hex = () => Array.from({ length: 16 }, () => Math.floor(r() * 16).toString(16)).join("");
      const flip = (h: string, bits: number) => {
        const a = h.split("").map((c) => parseInt(c, 16));
        for (let k = 0; k < bits; k++) {
          const b = Math.floor(r() * 64);
          a[b >> 2] ^= 8 >> (b & 3);
        }
        return a.map((v) => v.toString(16)).join("");
      };
      const shots: Shot[] = [];
      for (let c = 0; c < 25; c++) {
        const h = hex();
        const brightness = r();
        const landscape = r() < 0.7;
        const size = 1 + Math.floor(r() * 4);
        const time = r() < 0.8 ? Math.floor(r() * 1e9) : undefined;
        for (let k = 0; k < size; k++)
          shots.push({
            id: `${c}-${k}`,
            hash: flip(h, Math.floor(r() * 10)),
            brightness: brightness + (r() - 0.5) * 0.2,
            landscape: r() < 0.9 ? landscape : !landscape,
            time: time === undefined || r() < 0.1 ? undefined : time + Math.floor((r() - 0.3) * 30 * 60_000),
          });
      }
      expect(norm(groupSimilar(shots))).toEqual(norm(bruteForce(shots)));
    }
  });

  it("needs the same shape and light, not just a close hash", () => {
    const a: Shot = { id: "a", hash: "0123456789abcdef", brightness: 0.5, landscape: true };
    expect(groupSimilar([a, { ...a, id: "b" }])).toHaveLength(1);
    expect(groupSimilar([a, { ...a, id: "b", landscape: false }])).toHaveLength(0);
    expect(groupSimilar([a, { ...a, id: "b", brightness: 0.8 }])).toHaveLength(0);
  });

  it("groups only shots of the same moment", () => {
    const a: Shot = { id: "a", hash: "0123456789abcdef", brightness: 0.5, landscape: true, time: 0 };
    const near = "0123456789abcd1e";
    expect(hamming(a.hash, near)).toBe(5);
    expect(groupSimilar([a, { ...a, id: "b", hash: near, time: 90_000 }])).toHaveLength(1);
    expect(groupSimilar([a, { ...a, id: "b", hash: near, time: 3 * 86_400_000 }])).toHaveLength(0);
    expect(groupSimilar([{ ...a, time: undefined }, { ...a, id: "b", hash: near, time: undefined }])).toHaveLength(0);
    expect(groupSimilar([{ ...a, time: undefined }, { ...a, id: "b", time: undefined }])).toHaveLength(1);
  });
});

describe("sharpness", () => {
  const W = 192;
  const H = 144;

  it("drops sharply when a photo is blurred", () => {
    const g = scene(5, W, H);
    const crisp = sharpness(g, W, H);
    expect(sharpness(boxBlur(g, W, H, 2), W, H)).toBeLessThan(crisp / 5);
  });

  it("calls a sharp subject on a plain sky sharp", () => {
    const g = new Float32Array(W * H).fill(200);
    for (let y = 60; y < 100; y++) for (let x = 20; x < 90; x++) g[y * W + x] = (x + y) % 4 < 2 ? 30 : 230;
    const subject = sharpness(g, W, H);
    expect(subject).toBeGreaterThan(sharpness(boxBlur(g, W, H, 3), W, H) * 5);
    expect(subject).toBeGreaterThan(BLUR_CEILING);
  });

  it("sets the blur limit from the folder, within fixed bounds", () => {
    expect(blurLimit([5, 300, 400])).toBe(BLUR_FLOOR);
    expect(blurLimit(Array.from({ length: 20 }, (_, i) => 100 + i))).toBeCloseTo(110 * 0.3);
    expect(blurLimit(Array.from({ length: 20 }, () => 5000))).toBe(BLUR_CEILING);
    expect(blurLimit(Array.from({ length: 20 }, () => 1))).toBe(BLUR_FLOOR);
  });

  it("measures brightness from 0 to 1", () => {
    expect(brightnessOf(new Float32Array(10).fill(255))).toBe(1);
    expect(brightnessOf(new Float32Array(10))).toBe(0);
  });
});

describe("cloud look-alikes", () => {
  it("use the same limit as Drey's Clean up page", async () => {
    const { LOOKALIKE_DISTANCE: server } = await import("@/lib/photo-traits");
    const { LOOKALIKE_DISTANCE: organiser } = await import("@/lib/organise/vision");
    expect(organiser).toBe(server);
  });
  it("keep the biggest, then sharpest shot", async () => {
    const { bestFirst } = await import("@/lib/organise/vision");
    const shot = (id: string, width: number, sharpness: number) => ({ id, dir: [], name: id, ext: "jpg", kind: "image" as const, size: 1, modified: 0, width, height: 100, sharpness });
    expect([shot("b", 100, 10), shot("a", 200, 1), shot("c", 100, 50)].sort(bestFirst).map((f) => f.id)).toEqual(["a", "c", "b"]);
  });
});
