"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Icon, cn } from "@/components/ui";
import { reducedMotion } from "@/client/motion";
import { createSortScene, type SceneTile, type SortScene } from "@/client/organise/sort-scene";
import type { Plan } from "@/lib/organise/types";
import { plural, stageCards } from "./labels";

type Props = { tiles: SceneTile[]; plan: Plan; scanning: boolean; folderName: string; facts: number };

export function SortStage({ tiles, plan, scanning, folderName, facts }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pile = useRef<HTMLDivElement>(null);
  const drops = useRef<(HTMLDivElement | null)[]>([]);
  const counts = useRef<(HTMLSpanElement | null)[]>([]);
  const scene = useRef<SortScene | null>(null);
  const [state, setState] = useState<"pile" | "playing" | "sorted">("pile");
  const { cards, cardOf } = useMemo(() => stageCards(plan), [plan]);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const lastBump = useRef<number[]>([]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const rel = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const o = c.getBoundingClientRect();
      return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
    };
    const s = createSortScene(c, {
      pile: () => rel(pile.current) ?? { x: 0, y: 0, w: 300, h: 300 },
      card: (i) => rel(drops.current[i] ?? null),
      reduced: reducedMotion,
      onLand: (i, n, of) => {
        const el = counts.current[i];
        const card = cardsRef.current[i];
        if (!el || !card) return;
        el.textContent = Math.round((n / of) * card.count).toLocaleString("en-GB");
        const t = performance.now();
        if (!reducedMotion() && t - (lastBump.current[i] ?? 0) > 90) {
          lastBump.current[i] = t;
          el.animate([{ scale: 1 }, { scale: 1.14 }, { scale: 1 }], { duration: 160, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      },
      onDone: () => setState("sorted"),
    });
    scene.current = s;
    const ro = new ResizeObserver(() => s.resize());
    if (box.current) ro.observe(box.current);
    return () => {
      ro.disconnect();
      s.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.clear();
    s.load(tiles, Math.min(1400, 300 + tiles.length * 3));
    setState("pile");
  }, [tiles]);

  useEffect(() => {
    if (state === "pile") return;
    scene.current?.reset();
    setState("pile");
    // Only a changed plan sends the tiles back to the pile, so state is left out on purpose.
  }, [plan]);

  const showFinal = state !== "playing";
  useEffect(() => {
    if (!showFinal) return;
    cards.forEach((c, i) => {
      const el = counts.current[i];
      if (el) el.textContent = c.count.toLocaleString("en-GB");
    });
  }, [cards, showFinal, facts]);

  const play = () => {
    const s = scene.current;
    if (!s) return;
    if (state !== "pile") s.reset();
    cards.forEach((_, i) => {
      const el = counts.current[i];
      if (el) el.textContent = "0";
    });
    setState("playing");
    setTimeout(() => s.sort((id) => cardOf.get(id) ?? null), state === "pile" ? 0 : 950);
  };

  const moving = plan.ops.filter((o) => o.to && o.kind !== "rename").length;
  const staying = plan.unmatched + plan.alreadyInPlace + plan.blocked.length + plan.ops.length - moving;

  return (
    <section aria-labelledby="stage-title" className="relative">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="stage-title" className="text-h3">
          Preview
          <span className="ml-2 text-body font-normal text-muted">Nothing has moved yet</span>
        </h2>
        <div className="flex items-center gap-2">
          {state === "playing" ? (
            <Button size="sm" variant="ghost" icon="redo" onClick={() => scene.current?.skip()}>
              Skip
            </Button>
          ) : (
            <Button size="sm" icon={state === "sorted" ? "refresh" : "play"} onClick={play} disabled={scanning || !tiles.length || !moving}>
              {state === "sorted" ? "Play again" : "Play the sort"}
            </Button>
          )}
        </div>
      </div>
      <div ref={box} className="relative grid gap-4 rounded-xl border border-line bg-sunken/50 p-3 sm:p-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,1.5fr)]">
        <div ref={pile} className="relative grid aspect-square max-h-[420px] w-full place-items-center self-center justify-self-center lg:max-h-none">
          {!tiles.length && !scanning && <p className="max-w-[24ch] text-center text-body text-muted">No files directly in {folderName}. Turn on Include subfolders to look deeper.</p>}
          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-surface/90 px-2.5 py-0.5 text-caption text-muted shadow-xs">
            {plural(staying, "file stays", "files stay")} put
          </span>
        </div>
        <ul className="grid content-start gap-2.5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Folders files will go into">
          {cards.map((c, i) => (
            <li key={c.key} className={cn("min-w-0 rounded-lg border border-line bg-surface p-2.5 shadow-xs", c.more && "border-dashed")}>
              <div className="flex min-w-0 items-center gap-1.5">
                <Icon name={c.more ? "folder-plus" : "folder"} size={16} className="shrink-0 text-brass" />
                <span className="min-w-0 flex-1 truncate text-small font-semibold" title={c.dir.join(" / ") || c.label}>
                  {c.label}
                </span>
              </div>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-muted">
                <span ref={(el) => void (counts.current[i] = el)} className="font-semibold text-link tabular-nums">
                  {c.count.toLocaleString("en-GB")}
                </span>
                <span className="min-w-0 flex-1 truncate">{c.more ? "in smaller folders" : c.dir.length > 1 ? c.dir.slice(0, -1).join(" / ") : `in ${folderName}`}</span>
                {c.isNew && !c.more && (
                  <Badge tone="ok" className="h-[18px] shrink-0 px-1.5 text-[10px]">
                    New
                  </Badge>
                )}
              </p>
              <div ref={(el) => void (drops.current[i] = el)} className="mt-2 h-[80px] rounded-md bg-sunken/70" />
            </li>
          ))}
          {!cards.length && !scanning && (
            <li className="rounded-lg border border-dashed border-line-strong p-4 text-body text-muted sm:col-span-2 xl:col-span-3">
              {plan.ops.length ? "These rules rename, tag or flag files where they are, so no folders are needed." : "No file matches these rules yet. Pick a recipe or describe what you want."}
            </li>
          )}
        </ul>
        <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />
      </div>
      <p className="sr-only" aria-live="polite">
        {state === "sorted" ? `Preview finished. ${cards.map((c) => `${c.label}: ${c.count}`).join(", ")}.` : ""}
      </p>
    </section>
  );
}
