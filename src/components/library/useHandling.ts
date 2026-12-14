"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { boxHits, boxOf, dragWords, draggedKeys, dropPlan } from "./handling";

const SLOP = 6;
const BAND = "pointer-events-none fixed top-0 left-0 z-40 rounded-xs border border-link bg-link/15";
const CHIP = "pointer-events-none fixed top-0 left-0 z-[70] inline-flex items-center rounded-md bg-ink px-3 py-2 text-small font-semibold text-paper shadow-xl";

type Options = {
  zone: React.RefObject<HTMLElement | null>;
  root: React.RefObject<HTMLElement | null>;
  from: string;
  canMove: boolean;
  selected: ReadonlySet<string>;
  crumbDest: (href: string) => string | null;
  onSelect: (keys: string[]) => void;
  onRange: (key: string) => void;
  onToggle: (key: string) => void;
  onMove: (keys: string[], dest: string) => void;
};

// Set straight on the element: a re-render while dragging would drop a class.
export function light(el: HTMLElement) {
  el.style.outline = "2px solid var(--link)";
  el.style.outlineOffset = el.matches("a") ? "2px" : "-2px";
  el.style.backgroundColor = "var(--selected)";
}

export function unlight(el: HTMLElement) {
  el.style.outline = "";
  el.style.outlineOffset = "";
  el.style.backgroundColor = "";
}

const elementOf = (t: EventTarget | null) => (t instanceof Element ? t : t instanceof Node ? t.parentElement : null);

export function useHandling(opts: Options) {
  const live = useRef(opts);
  useLayoutEffect(() => {
    live.current = opts;
  });
  const stop = useRef<(() => void) | null>(null);
  const swallow = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const zone = live.current.zone.current;
    const t = elementOf(e.target);
    if (!zone || !t || !zone.contains(t) || e.pointerType !== "mouse" || e.button !== 0 || stop.current) return;
    if (t.closest("button, input, textarea, select, [role='checkbox'], [role='menu']")) return;
    const item = t.closest<HTMLElement>("[data-key]");
    if (item ? !live.current.canMove || e.shiftKey || e.metaKey || e.ctrlKey : !!t.closest("a")) return;

    const zr = zone.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const start = { x: x0 - zr.left, y: y0 - zr.top };
    const keep = e.shiftKey ? [...live.current.selected] : [];
    let px = x0;
    let py = y0;
    let on = false;
    let frame = 0;
    let band: HTMLElement | null = null;
    let chip: HTMLElement | null = null;
    let keys: string[] = [];
    let dimmed: HTMLElement[] = [];
    let lit: HTMLElement | null = null;
    let plan: ReturnType<typeof dropPlan> = null;
    let last = keep.join("\n");

    const itemsIn = () => [...zone.querySelectorAll<HTMLElement>("[data-key]")];

    const begin = () => {
      on = true;
      swallow.current = true;
      document.documentElement.style.userSelect = "none";
      getSelection()?.removeAllRanges();
      if (!item) {
        band = Object.assign(document.createElement("div"), { className: BAND });
        document.body.append(band);
        return;
      }
      const key = item.dataset.key ?? "";
      keys = draggedKeys(key, live.current.selected);
      if (!live.current.selected.has(key)) live.current.onSelect([key]);
      chip = Object.assign(document.createElement("div"), { className: CHIP, textContent: dragWords(keys) });
      document.body.append(chip);
      document.documentElement.dataset.dragging = "move";
      const moving = new Set(keys);
      dimmed = itemsIn().filter((el) => moving.has(el.dataset.key ?? ""));
      for (const el of dimmed) el.style.opacity = "0.4";
    };

    const paint = () => {
      frame = 0;
      if (chip) {
        chip.style.transform = `translate(${px + 14}px, ${py + 14}px) rotate(-2deg)`;
        const under = document.elementFromPoint(px, py);
        const folder = under && zone.contains(under) ? under.closest<HTMLElement>('[data-key$="/"]') : null;
        const crumb = !folder && under ? under.closest<HTMLElement>('nav[aria-label="Breadcrumb"] a[href]') : null;
        const inRoot = !!crumb && !!live.current.root.current?.contains(crumb);
        const dest = folder ? (folder.dataset.key ?? null) : inRoot ? live.current.crumbDest(crumb?.getAttribute("href") ?? "") : null;
        plan = dropPlan(keys, dest, live.current.from);
        const next = plan ? (folder ?? crumb) : null;
        if (next === lit) return;
        if (lit) unlight(lit);
        if (next) light(next);
        lit = next;
        return;
      }
      if (!band) return;
      const r = zone.getBoundingClientRect();
      const box = boxOf(r.left + start.x, r.top + start.y, px, py);
      band.style.transform = `translate(${box.left}px, ${box.top}px)`;
      band.style.width = `${box.right - box.left}px`;
      band.style.height = `${box.bottom - box.top}px`;
      const hits = boxHits(box, itemsIn().map((el) => ({ key: el.dataset.key ?? "", box: el.getBoundingClientRect() })));
      const next = [...new Set([...keep, ...hits])];
      const sig = next.join("\n");
      if (sig === last) return;
      last = sig;
      live.current.onSelect(next);
    };

    const schedule = () => {
      if (on && !frame) frame = requestAnimationFrame(paint);
    };

    const move = (ev: PointerEvent) => {
      px = ev.clientX;
      py = ev.clientY;
      if (!on) {
        if (Math.hypot(px - x0, py - y0) < SLOP) return;
        begin();
      }
      schedule();
    };

    const end = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", schedule, true);
      cancelAnimationFrame(frame);
      if (on && commit) paint();
      const done = commit ? plan : null;
      chip?.remove();
      band?.remove();
      delete document.documentElement.dataset.dragging;
      for (const el of dimmed) el.style.opacity = "";
      if (lit) unlight(lit);
      stop.current = null;
      if (on) {
        document.documentElement.style.userSelect = "";
        // The click that follows a drag must not open the tile it ended on.
        setTimeout(() => (swallow.current = false), 0);
        if (band && !commit) live.current.onSelect(keep);
      }
      if (done) live.current.onMove(done.keys, done.dest);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !on) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      cancel();
    };

    stop.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", schedule, true);
  };

  const onMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    const t = elementOf(e.target);
    // Shift-click would otherwise select the text between two tiles.
    if (e.shiftKey && t?.closest("[data-key]") && !t.closest("input, textarea")) e.preventDefault();
  };

  const onDragStart = (e: React.DragEvent<HTMLElement>) => {
    // Tiles are links; the browser's own link drag would take the pointer away.
    if (live.current.canMove && elementOf(e.target)?.closest("[data-key]")) e.preventDefault();
  };

  const onClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    const zone = live.current.zone.current;
    const t = elementOf(e.target);
    if (!zone || !t || !zone.contains(t)) return;
    if (swallow.current) {
      swallow.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const key = t.closest<HTMLElement>("[data-key]")?.dataset.key;
    const tick = !!t.closest("[role='checkbox']");
    if (!key || (!tick && !t.closest("a[href]"))) return;
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      live.current.onRange(key);
    } else if (!tick && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      live.current.onToggle(key);
    }
  };

  return { onPointerDown, onMouseDown, onDragStart, onClickCapture };
}
