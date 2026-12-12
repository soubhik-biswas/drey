"use client";

type G = CanvasRenderingContext2D;
type Rand = () => number;
type Painter = (g: G, S: number, r: Rand) => void;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const c01 = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const eOut = (t: number) => 1 - (1 - t) ** 3;
export const eInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export function eBack(t: number, s: number) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const u = t - 1;
  return 1 + u * u * ((s + 1) * u + s);
}
export function wrapPi(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Spring = { x: number; v: number };

// Steps a damped spring in small fixed slices so it stays stable on slow frames; returns whether it still moves.
export function spring(o: Spring, target: number, k: number, c: number, dt: number) {
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    o.v += (-k * (o.x - target) - c * o.v) * h;
    o.x += o.v * h;
  }
  if (Math.abs(o.x - target) < 0.0015 && Math.abs(o.v) < 0.02) {
    o.x = target;
    o.v = 0;
    return false;
  }
  return true;
}

export type Palette = { surface: string; sunken: string; line: string; lineStrong: string; ink: string; onInk: string; link: string; brass: string; green: string; print: string; shadow: string; shadowA: number };

export const PALETTES: Record<"light" | "dark", Palette> = {
  light: { surface: "#FFFEFB", sunken: "#EFECE5", line: "#E2DED5", lineStrong: "#CFC9BE", ink: "#141B2B", onInk: "#FFFEFB", link: "#285495", brass: "#B07A20", green: "#2F6B3F", print: "#FFFEFB", shadow: "20,27,43", shadowA: 0.17 },
  dark: { surface: "#171C25", sunken: "#1F2530", line: "#2A3241", lineStrong: "#3A4356", ink: "#F1EEE7", onInk: "#0F131A", link: "#A9CBFA", brass: "#C9974F", green: "#8FCB98", print: "#F1EEE7", shadow: "0,0,0", shadowA: 0.5 },
};

export function themeOf(root: HTMLElement, prefersDark: boolean): "light" | "dark" {
  const set = root.dataset.theme;
  if (set === "dark" || set === "light") return set;
  return prefersDark ? "dark" : "light";
}

export function rr(g: G, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function disc(g: G, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function vgrad(g: G, y0: number, y1: number, stops: string[]) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
  return gr;
}

function hex(c: string) {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

function mix(a: string, b: string, t: number) {
  const x = hex(a);
  const y = hex(b);
  return `rgb(${Math.round(lerp(x[0], y[0], t))},${Math.round(lerp(x[1], y[1], t))},${Math.round(lerp(x[2], y[2], t))})`;
}

const pick = <T,>(r: Rand, list: T[]) => list[Math.floor(r() * list.length) % list.length];

function cloud(g: G, x: number, y: number, w: number, col: string) {
  g.fillStyle = col;
  disc(g, x, y, w * 0.2);
  disc(g, x + w * 0.24, y - w * 0.1, w * 0.27);
  disc(g, x + w * 0.52, y - w * 0.02, w * 0.21);
  disc(g, x + w * 0.74, y + w * 0.04, w * 0.15);
  rr(g, x - w * 0.18, y, w * 1.05, w * 0.2, w * 0.1);
  g.fill();
}

function hill(g: G, S: number, base: number, amp: number, f: number, ph: number, col: string) {
  const y = (x: number) => base - amp * Math.sin((x / S) * Math.PI * f + ph) - amp * 0.35 * Math.sin((x / S) * Math.PI * f * 2.3 + ph * 1.7);
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(0, S);
  for (let i = 0; i <= 16; i++) g.lineTo((i * S) / 16, y((i * S) / 16));
  g.lineTo(S, S);
  g.closePath();
  g.fill();
  return y;
}

function tree(g: G, S: number, x: number, y: number, sc: number, pine: boolean, c1: string, c2: string | null, trunk: string) {
  const u = S * sc;
  g.fillStyle = trunk;
  g.fillRect(x - u * 0.012, y - u * 0.06, u * 0.024, u * 0.07);
  g.fillStyle = c1;
  if (pine) {
    for (let i = 0; i < 3; i++) {
      const w = u * (0.075 - i * 0.016);
      const ty = y - u * 0.05 - i * u * 0.045;
      g.beginPath();
      g.moveTo(x - w, ty);
      g.lineTo(x + w, ty);
      g.lineTo(x, ty - u * 0.08);
      g.closePath();
      g.fill();
    }
    return;
  }
  disc(g, x, y - u * 0.1, u * 0.058);
  if (c2) {
    g.fillStyle = c2;
    disc(g, x - u * 0.016, y - u * 0.115, u * 0.032);
  }
}

function palm(g: G, S: number, r: Rand, flip: boolean) {
  const dir = flip ? -1 : 1;
  const bx = S * (flip ? 0.76 : 0.24) + (r() - 0.5) * S * 0.08;
  const by = S * 1.02;
  const tx = bx + dir * S * (0.1 + r() * 0.08);
  const ty = S * (0.33 + r() * 0.1);
  const col = "#1A0E19";
  g.fillStyle = col;
  g.beginPath();
  g.ellipse(bx, S, S * 0.34, S * 0.075, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = col;
  g.lineCap = "round";
  g.lineWidth = S * 0.042;
  g.beginPath();
  g.moveTo(bx, by);
  g.quadraticCurveTo(bx - dir * S * 0.03, S * 0.66, tx, ty);
  g.stroke();
  for (const base of [-3.0, -2.45, -1.95, -1.25, -0.7, -0.15]) {
    const a = base + (r() - 0.5) * 0.25;
    const L = S * (0.21 + r() * 0.08);
    const ex = tx + Math.cos(a) * L;
    const ey = ty + Math.sin(a) * L + L * 0.42;
    const cx = tx + Math.cos(a) * L * 0.6;
    const cy = ty + Math.sin(a) * L * 0.6 - L * 0.22;
    g.beginPath();
    g.moveTo(tx, ty);
    g.quadraticCurveTo(cx, cy, ex, ey);
    g.quadraticCurveTo(cx + L * 0.04, cy + L * 0.2, tx, ty);
    g.fill();
  }
  disc(g, tx, ty, S * 0.03);
}

const WARM = [
  ["#2E1A47", "#B8405E", "#F28F3B", "#FFD27A"],
  ["#4A2468", "#D9596A", "#F6A24B", "#FFE3A0"],
  ["#7A2440", "#E8674A", "#F9B24E", "#FFE9A8"],
  ["#23265C", "#A8477A", "#F0854A", "#FFCB77"],
];

function sunAndSky(g: G, S: number, r: Rand, hy: number) {
  g.fillStyle = vgrad(g, 0, hy, pick(r, WARM));
  g.fillRect(0, 0, S, hy + 1);
  const sx = S * (0.3 + r() * 0.4);
  const sy = hy - S * (0.03 + r() * 0.1);
  const sr = S * (0.08 + r() * 0.035);
  const gl = g.createRadialGradient(sx, sy, sr * 0.5, sx, sy, S * 0.48);
  gl.addColorStop(0, "rgba(255,240,190,0.9)");
  gl.addColorStop(0.35, "rgba(255,214,140,0.38)");
  gl.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = gl;
  g.fillRect(0, 0, S, hy + 1);
  g.fillStyle = "#FFF4CF";
  disc(g, sx, sy, sr);
  return sx;
}

const sunset: Painter = (g, S, r) => {
  const hy = S * (0.64 + r() * 0.1);
  const sx = sunAndSky(g, S, r, hy);
  g.fillStyle = vgrad(g, hy, S, ["#70304C", "#2A1630"]);
  g.fillRect(0, hy, S, S - hy);
  g.fillStyle = "rgba(255,214,150,0.6)";
  for (let i = 0; i < 5; i++) {
    const w = S * (0.24 - i * 0.04) * (0.8 + r() * 0.4);
    g.fillRect(sx - w / 2 + (r() - 0.5) * S * 0.04, hy + S * 0.025 + i * S * 0.05, w, Math.max(1, S * 0.014));
  }
  palm(g, S, r, r() < 0.5);
  if (r() < 0.25) {
    g.save();
    g.translate(S * (r() < 0.5 ? 0.5 : -0.34), S * 0.12);
    g.scale(0.7, 0.7);
    palm(g, S, r, r() < 0.5);
    g.restore();
  }
};

const dusk: Painter = (g, S, r) => {
  const hy = S * (0.6 + r() * 0.08);
  sunAndSky(g, S, r, hy);
  g.fillStyle = "#7B3F5A";
  g.fillRect(0, hy - 1, S, S);
  const y1 = hill(g, S, S * 0.66, S * 0.06, 1.3, r() * 6, "#6A3552");
  const y2 = hill(g, S, S * 0.8, S * 0.07, 1.1, r() * 6, "#452542");
  hill(g, S, S * 0.95, S * 0.05, 1.6, r() * 6, "#27152B");
  for (let i = 0; i < 5; i++) {
    const x = S * (0.08 + r() * 0.84);
    const far = i < 2;
    const col = far ? "#532845" : "#2E1730";
    tree(g, S, x, (far ? y1 : y2)(x) + S * 0.01, far ? 0.8 : 1.15, r() < 0.5, col, null, col);
  }
};

const sea: Painter = (g, S, r) => {
  const sky = pick(r, [["#4FA9E6", "#BFE4F7"], ["#6EC3F4", "#E3F5FC"], ["#3E96D8", "#A9DAF2"]]);
  const water = pick(r, [["#1E86C4", "#0D5C94"], ["#22A7B5", "#0F7285"], ["#2F7FD0", "#184F9C"]]);
  const hy = S * (0.52 + r() * 0.14);
  g.fillStyle = vgrad(g, 0, hy, sky);
  g.fillRect(0, 0, S, hy + 1);
  if (r() < 0.4) {
    const sx = S * (r() < 0.5 ? 0.2 : 0.8);
    const sy = S * 0.18;
    g.fillStyle = "rgba(255,240,170,0.35)";
    disc(g, sx, sy, S * 0.13);
    g.fillStyle = "#FFE9A0";
    disc(g, sx, sy, S * 0.075);
  }
  const clouds = 2 + Math.floor(r() * 2);
  for (let i = 0; i < clouds; i++) cloud(g, S * (0.05 + r() * 0.7), S * (0.1 + r() * 0.26), S * (0.2 + r() * 0.16), "rgba(255,255,255,0.96)");
  g.fillStyle = vgrad(g, hy, S, water);
  g.fillRect(0, hy, S, S - hy);
  g.fillStyle = "rgba(255,255,255,0.4)";
  g.fillRect(0, hy, S, Math.max(1, S * 0.008));
  g.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = 0; i < 8; i++) g.fillRect(S * r() * 0.9, hy + S * (0.04 + r() * 0.36), S * (0.05 + r() * 0.1), Math.max(1, S * 0.012));
  const v = r();
  if (v < 0.36) {
    const bx = S * (0.25 + r() * 0.5);
    const by = hy + S * 0.06;
    const u = S * 0.11;
    g.fillStyle = "#FFFFFF";
    g.beginPath();
    g.moveTo(bx, by - u * 1.5);
    g.lineTo(bx, by - u * 0.15);
    g.lineTo(bx + u * 0.8, by - u * 0.15);
    g.closePath();
    g.fill();
    g.fillStyle = "#F3D9A0";
    g.beginPath();
    g.moveTo(bx - u * 0.1, by - u * 1.2);
    g.lineTo(bx - u * 0.1, by - u * 0.15);
    g.lineTo(bx - u * 0.6, by - u * 0.15);
    g.closePath();
    g.fill();
    g.fillStyle = "#20324A";
    g.beginPath();
    g.moveTo(bx - u * 0.8, by - u * 0.05);
    g.lineTo(bx + u * 0.95, by - u * 0.05);
    g.lineTo(bx + u * 0.65, by + u * 0.28);
    g.lineTo(bx - u * 0.55, by + u * 0.28);
    g.closePath();
    g.fill();
  } else if (v < 0.7) {
    const l = r() < 0.5;
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath();
    g.moveTo(l ? 0 : S, S * 0.74);
    g.quadraticCurveTo(S * 0.5, S * 0.8, l ? S : 0, S);
    g.lineTo(l ? 0 : S, S);
    g.closePath();
    g.fill();
    g.fillStyle = "#F0DDB2";
    g.beginPath();
    g.moveTo(l ? 0 : S, S * 0.78);
    g.quadraticCurveTo(S * 0.5, S * 0.84, l ? S * 0.92 : S * 0.08, S * 1.02);
    g.lineTo(l ? 0 : S, S * 1.02);
    g.closePath();
    g.fill();
  }
};

const hills: Painter = (g, S, r) => {
  g.fillStyle = vgrad(g, 0, S * 0.7, ["#79C2F1", "#DDF2FB"]);
  g.fillRect(0, 0, S, S);
  if (r() < 0.5) {
    g.fillStyle = "#FFE08A";
    disc(g, S * (r() < 0.5 ? 0.18 : 0.82), S * 0.17, S * 0.07);
  }
  cloud(g, S * (0.08 + r() * 0.3), S * (0.16 + r() * 0.1), S * 0.26, "rgba(255,255,255,0.96)");
  if (r() < 0.7) cloud(g, S * (0.5 + r() * 0.25), S * (0.26 + r() * 0.1), S * 0.19, "rgba(255,255,255,0.9)");
  hill(g, S, S * 0.58, S * 0.06, 1.2, r() * 6, "#A5D398");
  const y2 = hill(g, S, S * 0.72, S * 0.075, 1.0, r() * 6, "#6DB56A");
  const y3 = hill(g, S, S * 0.9, S * 0.06, 1.5, r() * 6, "#3F9150");
  const pine = r() < 0.45;
  for (let i = 0; i < 6; i++) {
    const x = S * (0.06 + r() * 0.88);
    const near = i > 2;
    tree(g, S, x, (near ? y3 : y2)(x) + S * 0.012, near ? 1.25 : 0.85, pine, near ? "#256339" : "#3B8548", pine ? null : near ? "#3F8F52" : "#5BA765", "#6B4A2B");
  }
};

const night: Painter = (g, S, r) => {
  const sky = pick(r, [["#070B1F", "#17245C"], ["#0B0A24", "#3A1F5C"], ["#061826", "#134260"]]);
  g.fillStyle = vgrad(g, 0, S, sky);
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = `rgba(255,255,255,${(0.45 + r() * 0.55).toFixed(2)})`;
    disc(g, S * r(), S * r() * 0.6, S * (0.005 + r() * 0.008));
  }
  const mx = S * (0.18 + r() * 0.64);
  const my = S * (0.14 + r() * 0.14);
  const mr = S * (0.075 + r() * 0.03);
  const gl = g.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 3);
  gl.addColorStop(0, "rgba(240,236,205,0.38)");
  gl.addColorStop(1, "rgba(240,236,205,0)");
  g.fillStyle = gl;
  g.fillRect(0, 0, S, S);
  g.fillStyle = "#F7F2D8";
  disc(g, mx, my, mr);
  if (r() < 0.45) {
    g.fillStyle = mix(sky[0], sky[1], my / S + 0.06);
    disc(g, mx + mr * 0.48, my - mr * 0.18, mr * 0.88);
  }
  g.fillStyle = mix(sky[1], "#0A0E22", 0.4);
  for (let x = -S * 0.04; x < S; ) {
    const w = S * (0.1 + r() * 0.1);
    const h = S * (0.24 + r() * 0.24);
    g.fillRect(x, S - h, w, h);
    x += w + S * 0.012;
  }
  const lit = ["#FFD36E", "#FFE7A6", "#FFC24D"];
  for (let x = -S * 0.03; x < S; ) {
    const w = S * (0.14 + r() * 0.1);
    const h = S * (0.2 + r() * 0.34);
    const top = S - h;
    g.fillStyle = "#070A18";
    g.fillRect(x, top, w, h);
    if (r() < 0.3) g.fillRect(x + w * 0.46, top - S * 0.07, Math.max(1, S * 0.012), S * 0.07);
    const cell = S * 0.045;
    const cols = Math.floor((w - cell * 0.6) / cell);
    const rows = Math.floor((h - cell * 0.5) / cell);
    for (let ci = 0; ci < cols; ci++)
      for (let ri = 0; ri < rows; ri++)
        if (r() < 0.42) {
          g.fillStyle = pick(r, lit);
          g.fillRect(x + cell * 0.55 + ci * cell, top + cell * 0.6 + ri * cell, cell * 0.48, cell * 0.56);
        }
    x += w + S * 0.014;
  }
};

const shot: Painter = (g, S, r) => {
  const dk = r() < 0.4;
  const u = S / 100;
  const bg = dk ? "#14171D" : "#F4F5F8";
  const card = dk ? "#222730" : "#FFFFFF";
  const t1 = dk ? "#E7EAF0" : "#252A33";
  const t2 = dk ? "#5F697B" : "#B4BBC8";
  const t3 = dk ? "#2E3541" : "#E1E5EC";
  const acc = pick(r, ["#3B82F6", "#22A06B", "#F97316", "#8B5CF6", "#E5484D"]);
  const soft = ["#F2B8A2", "#A9D3F5", "#BFE3B4", "#E6C6F2", "#F7DC9C"];
  const bar = (x: number, y: number, w: number, h: number, rad: number | null, col: string) => {
    g.fillStyle = col;
    rr(g, x * u, y * u, w * u, h * u, (rad ?? h / 2) * u);
    g.fill();
  };
  const dot = (x: number, y: number, rad: number, col: string) => {
    g.fillStyle = col;
    disc(g, x * u, y * u, rad * u);
  };
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);
  bar(6, 4.6, 13, 3.4, 1.7, t1);
  bar(73, 6.2, 2.2, 2, 0.5, t1);
  bar(76.6, 5.2, 2.2, 3, 0.5, t1);
  bar(80.2, 4.2, 2.2, 4, 0.5, t1);
  bar(85.5, 4.2, 9.5, 4.2, 1.2, t2);
  bar(86.3, 5, 6, 2.6, 0.6, t1);
  const lay = Math.floor(r() * 5);
  if (lay === 0) {
    bar(6, 14, 34, 6, 2, t1);
    bar(6, 24, 88, 8, 4, t3);
    for (let i = 0; i < 4; i++) {
      const y = 37 + i * 13;
      dot(12, y + 4.5, 4.6, pick(r, soft));
      bar(21, y + 1.2, 28 + r() * 26, 3.2, 1.6, t1);
      bar(21, y + 6.4, 38 + r() * 24, 2.6, 1.3, t2);
      if (r() < 0.5) dot(90, y + 4.5, 2.2, acc);
      else bar(84, y + 1.4, 9, 2.4, 1.2, t2);
    }
  } else if (lay === 1) {
    bar(6, 14, 30, 6, 2, t1);
    dot(89, 17, 4, pick(r, soft));
    for (let i = 0; i < 2; i++) {
      const y = 25 + i * 34;
      bar(6, y, 88, 30, 4, card);
      bar(6, y, 88, 18, 4, i ? mix(acc, bg, 0.45) : acc);
      bar(10, y + 21, 44 + r() * 20, 3, 1.5, t1);
      bar(10, y + 26, 30 + r() * 20, 2.4, 1.2, t2);
    }
  } else if (lay === 2) {
    dot(11, 17, 4.6, pick(r, soft));
    bar(19, 14.5, 30, 3.4, 1.7, t1);
    bar(19, 19.5, 18, 2.4, 1.2, t2);
    for (let i = 0; i < 6; i++) {
      const y = 27 + i * 10;
      const w = 28 + r() * 34;
      if (i % 3 === 1 || (i > 3 && r() < 0.6)) bar(94 - w, y, w, 7.6, 3.8, acc);
      else bar(6, y, w, 7.6, 3.8, t3);
    }
    bar(6, 89, 76, 7.4, 3.7, t3);
    dot(90, 92.7, 3.8, acc);
  } else if (lay === 3) {
    bar(6, 14, 26, 4, 2, t2);
    bar(6, 21, 42, 9, 2.5, t1);
    bar(52, 24, 14, 5, 2.5, mix(acc, bg, 0.6));
    bar(6, 36, 88, 46, 4, card);
    for (let i = 0; i < 7; i++) {
      const bh = 8 + r() * 28;
      bar(11 + i * 11.6, 77 - bh, 7, bh, 2, i === 5 ? acc : mix(acc, card, 0.62));
    }
  } else {
    bar(6, 14, 38, 6, 2, t1);
    for (let i = 0; i < 6; i++) {
      const y = 26 + i * 11;
      bar(6, y, 7.4, 7.4, 2.2, pick(r, soft));
      bar(18, y + 2.2, 30 + r() * 24, 3.2, 1.6, t1);
      const on = r() < 0.55;
      bar(81, y + 0.9, 13, 5.8, 2.9, on ? acc : t3);
      dot(on ? 91 : 84, y + 3.8, 2.1, "#FFFFFF");
    }
  }
  if (lay === 0 || lay === 1 || lay === 3) {
    g.fillStyle = card;
    g.fillRect(0, 89 * u, S, 11 * u);
    g.fillStyle = t3;
    g.fillRect(0, 89 * u, S, Math.max(1, 0.5 * u));
    for (let i = 0; i < 4; i++) dot(15 + i * 23.3, 94.6, 2.4, i === lay % 4 ? acc : t2);
  }
};

const video: Painter = (g, S, r) => {
  pick(r, [sea, sunset, hills, night])(g, S, r);
  g.fillStyle = "rgba(10,14,24,0.55)";
  disc(g, S / 2, S / 2, S * 0.2);
  g.fillStyle = "#FFFFFF";
  g.beginPath();
  g.moveTo(S * 0.44, S * 0.39);
  g.lineTo(S * 0.44, S * 0.61);
  g.lineTo(S * 0.64, S * 0.5);
  g.closePath();
  g.fill();
  g.fillStyle = "rgba(10,14,24,0.62)";
  rr(g, S * 0.6, S * 0.81, S * 0.34, S * 0.13, S * 0.04);
  g.fill();
  g.fillStyle = "#FFFFFF";
  rr(g, S * 0.66, S * 0.86, S * 0.22, S * 0.035, S * 0.017);
  g.fill();
};

const page = (g: G, S: number, r: Rand, accents: string[]) => {
  const acc = pick(r, accents);
  const u = S / 100;
  g.fillStyle = "#E7E3DA";
  g.fillRect(0, 0, S, S);
  g.fillStyle = "rgba(20,27,43,0.12)";
  rr(g, 23 * u, 13 * u, 58 * u, 78 * u, 3 * u);
  g.fill();
  g.fillStyle = "#FFFFFF";
  g.beginPath();
  g.moveTo(21 * u, 10 * u);
  g.lineTo(64 * u, 10 * u);
  g.lineTo(79 * u, 25 * u);
  g.lineTo(79 * u, 88 * u);
  g.lineTo(21 * u, 88 * u);
  g.closePath();
  g.fill();
  g.fillStyle = "#D9D4C9";
  g.beginPath();
  g.moveTo(64 * u, 10 * u);
  g.lineTo(64 * u, 25 * u);
  g.lineTo(79 * u, 25 * u);
  g.closePath();
  g.fill();
  if (r() < 0.35) {
    g.fillStyle = "#E4E7EC";
    for (let i = 0; i < 4; i++) g.fillRect(28 * u, (34 + i * 9) * u, 44 * u, 0.8 * u);
    for (let i = 0; i < 4; i++) g.fillRect((28 + i * 14.6) * u, 30 * u, 0.8 * u, 36 * u);
    g.fillStyle = acc;
    g.fillRect(28 * u, 30 * u, 44 * u, 5 * u);
  } else {
    g.fillStyle = "#2A303B";
    rr(g, 28 * u, 31 * u, 30 * u, 4 * u, 2 * u);
    g.fill();
    g.fillStyle = "#B9C0CC";
    for (let i = 0; i < 5; i++) {
      rr(g, 28 * u, (41 + i * 6.5) * u, (26 + r() * 18) * u, 2.6 * u, 1.3 * u);
      g.fill();
    }
  }
  g.fillStyle = acc;
  rr(g, 28 * u, 73 * u, 24 * u, 9 * u, 2 * u);
  g.fill();
  g.fillStyle = "#FFFFFF";
  rr(g, 31 * u, 76.2 * u, 18 * u, 2.6 * u, 1.3 * u);
  g.fill();
};

const doc: Painter = (g, S, r) => page(g, S, r, ["#D6453D", "#2F6FDB", "#22A06B", "#E0862A"]);
const other: Painter = (g, S, r) => page(g, S, r, ["#6B7385", "#8A8478"]);

const PAINT = { sunset, dusk, sea, hills, night, shot };
type Kind = keyof typeof PAINT;

const SCENES = { ...PAINT, video, doc, other };
export type Scene = keyof typeof SCENES;

export function paintScene(g: G, scene: Scene, size: number, seed: number) {
  SCENES[scene](g, size, rng(seed));
}

const CATEGORY: Record<Kind, number> = { sunset: 0, dusk: 0, sea: 1, hills: 1, night: 2, shot: 3 };
const COUNTS: Record<Kind, number> = { sunset: 18, dusk: 8, sea: 16, hills: 10, night: 20, shot: 18 };

export const FOLDERS = ["Golden hour", "Sky & sea", "Night & moody", "Screenshots"];
export type PhotoSpec = { kind: Kind; cat: number; seed: number };

export function photoSpecs(): PhotoSpec[] {
  const list: PhotoSpec[] = [];
  for (const kind of Object.keys(COUNTS) as Kind[]) for (let i = 0; i < COUNTS[kind]; i++) list.push({ kind, cat: CATEGORY[kind], seed: 1000 + list.length * 7919 });
  const r = rng(20261212);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export const PHOTO_SIZE = 108;
export const ATLAS_COLS = 10;

export function paintAtlas(doc: Document, specs: PhotoSpec[]) {
  const atlas = doc.createElement("canvas");
  atlas.width = ATLAS_COLS * PHOTO_SIZE;
  atlas.height = Math.ceil(specs.length / ATLAS_COLS) * PHOTO_SIZE;
  const a = atlas.getContext("2d")!;
  specs.forEach((s, i) => {
    a.save();
    a.translate((i % ATLAS_COLS) * PHOTO_SIZE, Math.floor(i / ATLAS_COLS) * PHOTO_SIZE);
    a.beginPath();
    a.rect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    a.clip();
    PAINT[s.kind](a, PHOTO_SIZE, rng(s.seed));
    a.restore();
  });
  return atlas;
}
