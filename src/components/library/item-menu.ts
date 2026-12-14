"use client";

import { useRef } from "react";

export const LONG_PRESS_MS = 500;
const SLOP = 10;

export const pressMoved = (from: { x: number; y: number }, to: { x: number; y: number }) => Math.hypot(to.x - from.x, to.y - from.y) > SLOP;

// Typing fields keep the browser's own menu, for paste and spelling.
export const keepsOwnMenu = (tag: string, editable: boolean) => editable || tag === "INPUT" || tag === "TEXTAREA";

function open(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || keepsOwnMenu(target.tagName, target.isContentEditable)) return false;
  const button = target.closest("[data-key]")?.querySelector<HTMLElement>('button[aria-haspopup="menu"]');
  if (!button) return false;
  if (button.getAttribute("aria-expanded") !== "true") button.click();
  return true;
}

// A right-click or a long press on an item opens the same menu as its More button.
export function useItemMenu() {
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const swallow = useRef(0);
  const drop = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  return {
    onContextMenu: (e: React.MouseEvent) => {
      if (e.shiftKey) return;
      if (open(e.target)) e.preventDefault();
    },
    onPointerDown: (e: React.PointerEvent) => {
      drop();
      if (e.pointerType !== "touch") return;
      const target = e.target;
      const timer = setTimeout(() => {
        press.current = null;
        if (open(target)) swallow.current = Date.now();
      }, LONG_PRESS_MS);
      press.current = { x: e.clientX, y: e.clientY, timer };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press.current && pressMoved(press.current, { x: e.clientX, y: e.clientY })) drop();
    },
    onPointerUp: drop,
    onPointerCancel: drop,
    // Lifting the finger after a long press must not also open the file.
    onClickCapture: (e: React.MouseEvent) => {
      if (!swallow.current || Date.now() - swallow.current > 1500) return;
      swallow.current = 0;
      if (e.target instanceof Element && e.target.closest("a")) e.preventDefault();
    },
  };
}
