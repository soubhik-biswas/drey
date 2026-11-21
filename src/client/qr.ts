export type QrMatrix = boolean[][];

export const QR_MAX_VERSION = 10;

// Error correction level M, versions 1 to 10: [EC codewords per block, blocks in group 1, data per block, blocks in group 2, data per block].
const BLOCKS: [number, number, number, number, number][] = [
  [10, 1, 16, 0, 0],
  [16, 1, 28, 0, 0],
  [26, 1, 44, 0, 0],
  [18, 2, 32, 0, 0],
  [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0],
  [18, 4, 31, 0, 0],
  [22, 2, 38, 2, 39],
  [22, 3, 36, 2, 37],
  [26, 4, 43, 1, 44],
];

const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function generator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

export function reedSolomon(data: number[], ecLength: number): number[] {
  const gen = generator(ecLength);
  const rem = new Array(ecLength).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift()!;
    rem.push(0);
    for (let i = 0; i < ecLength; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

const dataCapacity = (version: number) => {
  const [, b1, d1, b2, d2] = BLOCKS[version - 1];
  return b1 * d1 + b2 * d2;
};

export const qrSize = (version: number) => version * 4 + 17;

export function pickVersion(byteLength: number): number | null {
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const bits = 4 + (v < 10 ? 8 : 16) + byteLength * 8;
    if (bits <= dataCapacity(v) * 8) return v;
  }
  return null;
}

function dataCodewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCapacity(version) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; out.length < capacity / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

export function interleave(data: number[], version: number): number[] {
  const [ec, b1, d1, b2, d2] = BLOCKS[version - 1];
  const blocks: number[][] = [];
  let at = 0;
  for (let i = 0; i < b1 + b2; i++) {
    const len = i < b1 ? d1 : d2;
    blocks.push(data.slice(at, at + len));
    at += len;
  }
  const ecBlocks = blocks.map((b) => reedSolomon(b, ec));
  const out: number[] = [];
  const longest = Math.max(d1, d2);
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const b of ecBlocks) out.push(b[i]);
  return out;
}

export function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}

export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | (rem & 0xfff);
}

export const MASKS: ((row: number, col: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] };

function emptyGrid(size: number): Grid {
  const make = () => Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  return { size, dark: make(), fixed: make() };
}

function setFixed(g: Grid, row: number, col: number, dark: boolean) {
  g.dark[row][col] = dark;
  g.fixed[row][col] = true;
}

function drawFinder(g: Grid, top: number, left: number) {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const row = top + r;
      const col = left + c;
      if (row < 0 || col < 0 || row >= g.size || col >= g.size) continue;
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      setFixed(g, row, col, ring !== 2 && ring !== 4);
    }
  }
}

function drawFormat(g: Grid, mask: number) {
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  const n = g.size;
  for (let i = 0; i <= 5; i++) setFixed(g, i, 8, bit(i));
  setFixed(g, 7, 8, bit(6));
  setFixed(g, 8, 8, bit(7));
  setFixed(g, 8, 7, bit(8));
  for (let i = 9; i < 15; i++) setFixed(g, 8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) setFixed(g, 8, n - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) setFixed(g, n - 15 + i, 8, bit(i));
  setFixed(g, n - 8, 8, true);
}

function functionPatterns(version: number): Grid {
  const g = emptyGrid(qrSize(version));
  const n = g.size;
  for (let i = 0; i < n; i++) {
    setFixed(g, 6, i, i % 2 === 0);
    setFixed(g, i, 6, i % 2 === 0);
  }
  drawFinder(g, 0, 0);
  drawFinder(g, 0, n - 7);
  drawFinder(g, n - 7, 0);
  const centres = ALIGN[version - 1];
  for (const r of centres) {
    for (const c of centres) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFixed(g, r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  drawFormat(g, 0);
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFixed(g, b, a, dark);
      setFixed(g, a, b, dark);
    }
  }
  return g;
}

// Walks the data area in the standard two-column zigzag from the bottom-right corner.
export function dataPositions(fixed: boolean[][]): [number, number][] {
  const n = fixed.length;
  const out: [number, number][] = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let v = 0; v < n; v++) {
      const row = upward ? n - 1 - v : v;
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        if (!fixed[row][col]) out.push([row, col]);
      }
    }
  }
  return out;
}

export function penalty(m: QrMatrix): number {
  const n = m.length;
  let score = 0;
  const line = (get: (i: number) => boolean) => {
    let s = 0;
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) s += 3 + (run - 5);
        run = 1;
      }
    }
    // The quiet zone around the code is light, so modules past the edge count as light.
    const lightAt = (i: number) => i < 0 || i >= n || !get(i);
    for (let i = 0; i + 7 <= n; i++) {
      if (![1, 0, 1, 1, 1, 0, 1].every((b, k) => get(i + k) === (b === 1))) continue;
      if ([1, 2, 3, 4].every((k) => lightAt(i - k))) s += 40;
      if ([7, 8, 9, 10].every((k) => lightAt(i + k))) s += 40;
    }
    return s;
  };
  for (let r = 0; r < n; r++) score += line((i) => m[r][i]);
  for (let c = 0; c < n; c++) score += line((i) => m[i][c]);
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
    }
  }
  let dark = 0;
  for (const row of m) for (const v of row) if (v) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

export function encodeQr(text: string, opts: { mask?: number } = {}): { matrix: QrMatrix; version: number; mask: number } {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  if (version === null) throw new RangeError("That text is too long for a QR code.");
  const codewords = interleave(dataCodewords(bytes, version), version);
  const base = functionPatterns(version);
  const positions = dataPositions(base.fixed);
  const bits: boolean[] = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push(((cw >>> i) & 1) === 1);

  const build = (mask: number): QrMatrix => {
    const g: Grid = { size: base.size, dark: base.dark.map((r) => r.slice()), fixed: base.fixed };
    positions.forEach(([row, col], i) => {
      g.dark[row][col] = (bits[i] ?? false) !== MASKS[mask](row, col);
    });
    drawFormat(g, mask);
    return g.dark;
  };

  if (opts.mask !== undefined) return { matrix: build(opts.mask), version, mask: opts.mask };
  let best = { matrix: build(0), version, mask: 0 };
  let bestScore = penalty(best.matrix);
  for (let mask = 1; mask < 8; mask++) {
    const matrix = build(mask);
    const score = penalty(matrix);
    if (score < bestScore) (best = { matrix, version, mask }), (bestScore = score);
  }
  return best;
}

export function qrPath(matrix: QrMatrix, margin = 4): string {
  let d = "";
  matrix.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < row.length && row[c]) c++;
      d += `M${start + margin} ${r + margin}h${c - start}v1h-${c - start}z`;
    }
  });
  return d;
}

export function qrSvg(text: string, margin = 4): { size: number; path: string } | null {
  try {
    const { matrix } = encodeQr(text);
    return { size: matrix.length + margin * 2, path: qrPath(matrix, margin) };
  } catch {
    return null;
  }
}
