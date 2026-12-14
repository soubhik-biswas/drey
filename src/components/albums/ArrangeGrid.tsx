"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { errorText } from "@/client/api";
import { reflow } from "@/client/motion";
import { Banner, Button, Icon, IconButton, cn, useFloatFloor } from "@/components/ui";
import { MEDIA_GRID, Thumb } from "./MediaTile";
import type { AlbumItem } from "./types";

type Drag = { id: number; startX: number; startY: number; moved: boolean; target: number | null; side: "before" | "after" };

export function ArrangeGrid({
  items,
  thumbSrc,
  onSave,
  onDone,
}: {
  items: AlbumItem[];
  thumbSrc: (i: AlbumItem) => string;
  onSave: (ids: number[]) => Promise<void>;
  onDone: () => void;
}) {
  const [order, setOrder] = useState(() => items.map((i) => i.id));
  const [picked, setPicked] = useState<{ id: number; from: number } | null>(null);
  const [drop, setDrop] = useState<{ id: number; side: "before" | "after" } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [say, setSay] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useFloatFloor(barRef);
  const drag = useRef<Drag | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(order);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (drag.current) delete document.documentElement.dataset.dragging;
    },
    [],
  );

  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("li[data-id]") ?? [])];

  function save(ids: number[]) {
    setSaving("saving");
    setSaveError("");
    const run = onSave(ids).then(
      () => {
        if (latest.current === ids) setSaving("saved");
        return true;
      },
      (e) => {
        setSaving("error");
        setSaveError(errorText(e));
        return false;
      },
    );
    inFlight.current = run;
    void run.finally(() => {
      if (inFlight.current === run) inFlight.current = null;
    });
    return run;
  }

  function finish() {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      void save(latest.current).then((ok) => ok && onDone());
    } else if (saving === "error") {
      void save(latest.current).then((ok) => ok && onDone());
    } else if (inFlight.current) {
      void inFlight.current.then((ok) => ok && onDone());
    } else {
      onDone();
    }
  }

  function apply(next: number[], afterChange?: () => void) {
    latest.current = next;
    reflow(rows(), () =>
      flushSync(() => {
        afterChange?.();
        setOrder(next);
      }),
    );
    if (timer.current) clearTimeout(timer.current);
    setSaving("saving");
    timer.current = setTimeout(() => {
      timer.current = null;
      void save(next);
    }, 500);
  }

  function moveTo(id: number, index: number, afterChange?: () => void, keep?: "handle" | "earlier" | "later") {
    const from = latest.current.indexOf(id);
    const to = Math.max(0, Math.min(latest.current.length - 1, index));
    if (from < 0 || (from === to && !afterChange)) return;
    const next = latest.current.filter((x) => x !== id);
    next.splice(to, 0, id);
    apply(next, afterChange);
    const name = byId.get(id)?.name ?? "Photo";
    setSay(`${name}, now ${to + 1} of ${next.length}.`);
    if (keep) requestAnimationFrame(() => li(id)?.querySelector<HTMLElement>(`[data-${keep}]`)?.focus());
  }

  function columns() {
    const r = rows();
    if (!r.length) return 1;
    const top = r[0].offsetTop;
    const n = r.findIndex((el) => el.offsetTop !== top);
    return n < 0 ? r.length : n;
  }

  function onKey(e: React.KeyboardEvent, id: number) {
    const at = latest.current.indexOf(id);
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (picked?.id === id) {
        setPicked(null);
        setSay(`Dropped ${byId.get(id)?.name ?? "photo"} at ${at + 1} of ${order.length}.`);
      } else {
        setPicked({ id, from: at });
        setSay(`Picked up ${byId.get(id)?.name ?? "photo"}, ${at + 1} of ${order.length}. Use the arrow keys to move it, Space to drop it, Escape to put it back.`);
      }
      return;
    }
    if (picked?.id !== id) return;
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns(), ArrowDown: columns() };
    if (e.key in step) {
      e.preventDefault();
      moveTo(id, at + step[e.key], undefined, "handle");
    } else if (e.key === "Home") {
      e.preventDefault();
      moveTo(id, 0, undefined, "handle");
    } else if (e.key === "End") {
      e.preventDefault();
      moveTo(id, latest.current.length - 1, undefined, "handle");
    } else if (e.key === "Escape") {
      e.preventDefault();
      moveTo(id, picked.from, undefined, "handle");
      setPicked(null);
      setSay(`Put ${byId.get(id)?.name ?? "photo"} back at ${picked.from + 1}.`);
    }
  }

  function li(id: number) {
    return list.current?.querySelector<HTMLElement>(`li[data-id="${id}"]`) ?? null;
  }

  function onPointerDown(e: React.PointerEvent, id: number) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id, startX: e.clientX, startY: e.clientY, moved: false, target: null, side: "before" };
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    const el = li(d.id);
    if (!el) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(d.id);
      document.documentElement.dataset.dragging = "move";
    }
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    if (e.clientY < 72) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 72) window.scrollBy(0, 14);
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n instanceof HTMLElement && n.matches("li[data-id]") && n !== el) as HTMLElement | undefined;
    if (!under) return;
    const rect = under.getBoundingClientRect();
    const side = e.clientX > rect.left + rect.width / 2 ? "after" : "before";
    const target = Number(under.dataset.id);
    if (d.target !== target || d.side !== side) {
      d.target = target;
      d.side = side;
      setDrop({ id: target, side });
    }
  }

  function endDrag(cancel: boolean) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    delete document.documentElement.dataset.dragging;
    const el = li(d.id);
    const reset = () => {
      if (el) el.style.transform = "";
      setDragging(null);
      setDrop(null);
    };
    if (!d.moved || cancel || d.target === null) {
      reset();
      return;
    }
    const without = latest.current.filter((x) => x !== d.id);
    const at = without.indexOf(d.target) + (d.side === "after" ? 1 : 0);
    moveTo(d.id, at, reset);
  }

  return (
    <div>
      <Banner tone="info" title="Arrange photos" className="mb-4">
        Drag a photo by its handle, or use the arrows on each photo. With a keyboard, press Space on a handle to pick it up, move it with the arrow keys and press Space again to drop it. Changes save on their own.
      </Banner>
      {saving === "error" && (
        <Banner
          tone="bad"
          title="Couldn’t save the new order"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={() => void save(latest.current)}>
              Try again
            </Button>
          }
        >
          {saveError}
        </Banner>
      )}
      <p className="sr-only" aria-live="assertive">
        {say}
      </p>
      <ul ref={list} className={MEDIA_GRID} aria-label="Photos in order">
        {order.map((id, n) => {
          const item = byId.get(id);
          if (!item) return null;
          const isPicked = picked?.id === id;
          return (
            <li
              key={id}
              data-id={id}
              className={cn(
                "relative aspect-square overflow-hidden rounded-xs bg-sunken sm:rounded-sm",
                dragging === id && "pointer-events-none z-20 opacity-90 shadow-lg",
                isPicked && "outline-3 -outline-offset-3 outline-link",
              )}
            >
              <Thumb item={item} src={thumbSrc(item)} />
              {drop?.id === id && <span aria-hidden="true" className={cn("absolute inset-y-1 w-[3px] rounded-full bg-link", drop.side === "before" ? "left-0" : "right-0")} />}
              <button
                type="button"
                aria-label={`${item.name}, ${n + 1} of ${order.length}. ${isPicked ? "Picked up" : "Press Space to pick up"}`}
                aria-pressed={isPicked}
                onKeyDown={(e) => onKey(e, id)}
                data-handle
                onPointerDown={(e) => onPointerDown(e, id)}
                onPointerMove={onPointerMove}
                onPointerUp={() => endDrag(false)}
                onPointerCancel={() => endDrag(true)}
                className="hit-area absolute top-1 left-1 inline-flex size-8 cursor-grab touch-none items-center justify-center on-photo rounded-sm active:cursor-grabbing"
              >
                <Icon name="move" size={16} />
              </button>
              <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-1.5 on-photo rounded-full px-1.5 text-caption tnum">
                {n + 1}
              </span>
              <span className="absolute right-1 bottom-1 left-1 flex justify-between">
                <IconButton icon="chev-l" label={`Move ${item.name} earlier`} dense variant="outline" disabled={n === 0} onClick={() => moveTo(id, n - 1, undefined, "earlier")} tooltip={false} data-earlier />
                <IconButton icon="chev-r" label={`Move ${item.name} later`} dense variant="outline" disabled={n === order.length - 1} onClick={() => moveTo(id, n + 1, undefined, "later")} tooltip={false} data-later />
              </span>
            </li>
          );
        })}
      </ul>
      <div
        role="region"
        ref={barRef}
        aria-label="Arranging"
        className="fixed inset-x-3 bottom-[calc(var(--bottombar-space,0px)+12px+var(--safe-bottom))] z-30 flex items-center gap-2 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:-translate-x-1/2"
      >
        <p className="mr-2 shrink-0 font-semibold max-sm:text-small" aria-live="polite">
          {saving === "saving" ? "Saving the order…" : saving === "saved" ? "Order saved" : saving === "error" ? "Not saved yet" : "Arranging"}
        </p>
        <span className="flex-1" />
        <button
          type="button"
          onClick={finish}
          className="hit-area inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper hover:bg-paper/10"
        >
          <Icon name="check" size={16} />
          Done
        </button>
      </div>
    </div>
  );
}
