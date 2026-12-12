import type { FileFacts, Tone } from "./types";

export const HASH_SIDE = 32;
export const SHARP_SIDE = 384;
export const SIMILAR_DISTANCE = 7;
// The difference hashes Drey stores for cloud photos use the Clean up page's limit.
export const LOOKALIKE_DISTANCE = 5;

export function toGray(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return out;
}

// Area-averaging resize, so the hash sees the same picture at any source size.
export function resizeGray(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh);
  const fx = sw / dw;
  const fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = y * fy;
    const y1 = y0 + fy;
    for (let x = 0; x < dw; x++) {
      const x0 = x * fx;
      const x1 = x0 + fx;
      let sum = 0;
      let area = 0;
      for (let sy = Math.floor(y0); sy < Math.min(sh, Math.ceil(y1)); sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
        for (let sx = Math.floor(x0); sx < Math.min(sw, Math.ceil(x1)); sx++) {
          const wx = Math.min(x1, sx + 1) - Math.max(x0, sx);
          sum += src[sy * sw + sx] * wx * wy;
          area += wx * wy;
        }
      }
      out[y * dw + x] = area ? sum / area : 0;
    }
  }
  return out;
}

const COS = (() => {
  const n = HASH_SIDE;
  const t = new Float32Array(n * n);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) t[k * n + i] = Math.cos(((2 * i + 1) * k * Math.PI) / (2 * n));
  return t;
})();

// Perceptual hash: the sign of the lowest 8 × 8 DCT frequencies against their median.
export function perceptualHash(gray: Float32Array, w: number, h: number): string {
  const n = HASH_SIDE;
  const g = w === n && h === n ? gray : resizeGray(gray, w, h, n, n);
  const rows = new Float32Array(8 * n);
  for (let y = 0; y < n; y++)
    for (let k = 0; k < 8; k++) {
      let s = 0;
      for (let x = 0; x < n; x++) s += g[y * n + x] * COS[k * n + x];
      rows[k * n + y] = s;
    }
  const coef = new Float32Array(64);
  for (let u = 0; u < 8; u++)
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < n; y++) s += rows[u * n + y] * COS[v * n + y];
      coef[v * 8 + u] = s;
    }
  const ac = Array.from(coef.subarray(1)).sort((a, b) => a - b);
  const median = (ac[31] + ac[32]) / 2;
  let hex = "";
  for (let nib = 0; nib < 16; nib++) {
    let v = 0;
    for (let b = 0; b < 4; b++) {
      const i = nib * 4 + b;
      v = (v << 1) | (i > 0 && coef[i] > median ? 1 : 0);
    }
    hex += v.toString(16);
  }
  return hex;
}

const POP = Array.from({ length: 16 }, (_, i) => (i & 1) + ((i >> 1) & 1) + ((i >> 2) & 1) + ((i >> 3) & 1));

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return d;
}

export type Shot = { id: string; hash: string; brightness: number; landscape: boolean; time?: number };

export const SAME_MOMENT_MS = 10 * 60_000;
export const UNTIMED_DISTANCE = 4;

// Eight 8-bit bands: two hashes within 7 bits must share a band, so nothing in range is missed.
export function groupSimilar(shots: Shot[], maxDistance = SIMILAR_DISTANCE): string[][] {
  const parent = shots.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const bands = new Map<string, number[]>();
  shots.forEach((s, i) => {
    for (let b = 0; b < 8; b++) {
      const key = `${b}:${s.hash.slice(b * 2, b * 2 + 2)}`;
      const list = bands.get(key);
      if (list) list.push(i);
      else bands.set(key, [i]);
    }
  });
  const seen = new Set<number>();
  for (const list of bands.values()) {
    for (let x = 0; x < list.length; x++)
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x];
        const j = list[y];
        const pair = i * shots.length + j;
        if (seen.has(pair)) continue;
        seen.add(pair);
        if (alike(shots[i], shots[j], maxDistance)) parent[find(i)] = find(j);
      }
  }
  const groups = new Map<number, string[]>();
  shots.forEach((s, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(s.id);
    else groups.set(r, [s.id]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

// Similar means the same moment: close in time, same shape and light, and a close picture hash.
// Without capture times only a much closer hash counts, so a week of beach photos stays apart.
export function alike(a: Shot, b: Shot, maxDistance = SIMILAR_DISTANCE): boolean {
  if (a.landscape !== b.landscape || Math.abs(a.brightness - b.brightness) >= 0.12) return false;
  const timed = a.time !== undefined && b.time !== undefined;
  if (timed && Math.abs(a.time! - b.time!) > SAME_MOMENT_MS) return false;
  return hamming(a.hash, b.hash) <= (timed ? maxDistance : Math.min(maxDistance, UNTIMED_DISTANCE));
}

function laplacianVariance(gray: Float32Array, w: number, x0: number, y0: number, x1: number, y1: number): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = Math.max(1, y0); y < y1; y++)
    for (let x = Math.max(1, x0); x < x1; x++) {
      const i = y * w + x;
      const l = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      sum += l;
      sq += l * l;
      n++;
    }
  if (!n) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

// Focus is judged where the subject is: the second-sharpest cell of a 4 × 4 grid, so a soft sky can't hide a sharp subject.
export function sharpness(gray: Float32Array, w: number, h: number): number {
  if (w < 8 || h < 8) return laplacianVariance(gray, w, 1, 1, w - 1, h - 1);
  const cells: number[] = [];
  for (let gy = 0; gy < 4; gy++)
    for (let gx = 0; gx < 4; gx++)
      cells.push(laplacianVariance(gray, w, Math.floor((gx * w) / 4), Math.floor((gy * h) / 4), Math.min(w - 1, Math.floor(((gx + 1) * w) / 4)), Math.min(h - 1, Math.floor(((gy + 1) * h) / 4))));
  cells.sort((a, b) => b - a);
  return cells[1];
}

export const BLUR_FLOOR = 12;
export const BLUR_CEILING = 60;

// A photo is blurry when it is far softer than this folder's typical photo, and soft in absolute terms too.
export function blurLimit(values: number[]): number {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length < 8) return BLUR_FLOOR;
  const median = v[Math.floor(v.length / 2)];
  return Math.max(BLUR_FLOOR, Math.min(BLUR_CEILING, median * 0.3));
}

function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, max ? d / max : 0, max / 255];
}

const hueTone = (h: number): Tone => (h < 55 || h >= 290 ? "warm" : h < 165 ? "green" : "cool");

// Colour as a person sees it: vivid pixels count more than dull or dark ones.
export function toneOfPixels(rgba: ArrayLike<number>): Tone {
  const n = Math.floor(rgba.length / 4);
  if (!n) return "neutral";
  let luma = 0;
  let dark = 0;
  let chroma = 0;
  const weight: Record<Tone, number> = { warm: 0, green: 0, cool: 0, dark: 0, bright: 0, neutral: 0 };
  for (let i = 0; i < n * 4; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    luma += y;
    if (y < 0.22) dark++;
    const [h, s, v] = hsv(r, g, b);
    const w = s * v * v;
    chroma += w;
    weight[hueTone(h)] += w;
  }
  luma /= n;
  if (luma < 0.3 && dark / n > 0.5) return "dark";
  if (chroma / n < 0.09) return luma > 0.78 ? "bright" : "neutral";
  const best = (["warm", "green", "cool"] as const).reduce((a, b) => (weight[b] > weight[a] ? b : a));
  return weight[best] / chroma >= 0.5 ? best : luma > 0.78 ? "bright" : "neutral";
}

export const brightnessOf = (gray: Float32Array) => {
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i];
  return gray.length ? s / gray.length / 255 : 0;
};

const pixelsOf = (f: FileFacts) => (f.width ?? 0) * (f.height ?? 0);

// The shot that stays: most pixels, then sharpest, then the plainest name.
export const bestFirst = (a: FileFacts, b: FileFacts) =>
  pixelsOf(b) - pixelsOf(a) || (b.sharpness ?? 0) - (a.sharpness ?? 0) || a.id.length - b.id.length || a.id.localeCompare(b.id);
