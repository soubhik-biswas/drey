"use client";

import { useEffect, useRef, useState } from "react";
import { Banner, Button, Card, Icon } from "@/components/ui";
import { formatBytes } from "@/client/format";
import { recordReel, reelType } from "@/client/organise/reel";
import type { SceneTile } from "@/client/organise/sort-scene";
import type { RunSummary } from "@/lib/organise/runner";
import type { Plan } from "@/lib/organise/types";
import { flag } from "@/lib/flags";
import { plural, stageCards, verbFor } from "./labels";

type Props = {
  mode: "applied" | "undone";
  summary: RunSummary;
  plan: Plan | null;
  tiles: SceneTile[];
  folderName: string;
  canFinish: boolean;
  onUndo: () => void;
  onFinish: () => void;
  onAgain: () => void;
  onOther: () => void;
};

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg bg-paper p-3">
      <p className="text-h2 tabular-nums">{value}</p>
      <p className="text-small text-muted">{label}</p>
    </div>
  );
}

function Problems({ title, items }: { title: string; items: { name: string; reason: string }[] }) {
  if (!items.length) return null;
  return (
    <details className="rounded-lg border border-line bg-paper p-3">
      <summary className="cursor-pointer text-body font-semibold">{title}</summary>
      <ul className="mt-2 max-h-56 space-y-1 overflow-auto text-small">
        {items.slice(0, 500).map((f, i) => (
          <li key={i}>
            <span className="font-medium">{f.name}</span>
            <span className="text-muted">: {f.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ResultPanel({ mode, summary, plan, tiles, folderName, canFinish, onUndo, onFinish, onAgain, onOther }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [reel, setReel] = useState<{ state: "idle" } | { state: "recording"; p: number } | { state: "ready"; url: string; ext: string } | { state: "failed" }>({ state: "idle" });
  const canReel = flag("organise.reel") && mode === "applied" && !!plan && plan.folders.length > 0 && typeof window !== "undefined" && !!reelType();

  useEffect(() => heading.current?.focus(), [mode]);
  useEffect(() => () => void (reel.state === "ready" && URL.revokeObjectURL(reel.url)), [reel]);

  const { done } = verbFor(plan?.ops ?? []);
  const secs = summary.ms / 1000;
  const minutes = Math.max(1, Math.round(secs / 60));
  const took = secs < 1 ? "under a second" : secs < 60 ? `${secs.toFixed(1)} seconds` : plural(minutes, "minute");
  const tookShort = secs < 1 ? "< 1 s" : secs < 60 ? `${secs.toFixed(1)} s` : `${minutes} min`;
  const bytes = plan?.ops.reduce((a, o) => a + o.size, 0) ?? 0;

  const makeReel = async () => {
    if (!plan) return;
    const { cards, cardOf } = stageCards(plan);
    const shown = cards.slice(0, 5);
    if (cards.length > 5) shown.push({ key: "rest", dir: [], label: "Other folders", count: cards.slice(5).reduce((a, c) => a + c.count, 0), isNew: false });
    setReel({ state: "recording", p: 0 });
    try {
      const r = await recordReel(
        {
          title: `Sorting ${folderName}`,
          tiles,
          cards: shown.map((c) => ({ label: c.label, count: c.count })),
          cardOf: (id) => {
            const i = cardOf.get(id);
            return i === undefined ? null : Math.min(i, shown.length - 1);
          },
          stats: [plural(summary.done, "file"), plural(plan.folders.length, "folder"), took],
          dark: document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches),
        },
        (p) => setReel({ state: "recording", p }),
      );
      setReel({ state: "ready", url: URL.createObjectURL(r.blob), ext: r.ext });
    } catch {
      setReel({ state: "failed" });
    }
  };

  return (
    <Card padding="lg" className="mb-6 space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${summary.stopped ? "bg-warn-tint text-warn" : "bg-ok-tint text-ok"}`}>
          <Icon name={summary.stopped ? "pause" : mode === "applied" ? "check" : "undo"} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="text-h2 outline-none">
            {summary.stopped
              ? "Stopped part way"
              : mode === "applied"
                ? `${plural(summary.done, "file")} ${done} in ${took}`
                : "Everything is back where it was"}
          </h2>
          <p className="text-body text-muted">
            {summary.stopped
              ? `${summary.stopped} ${plural(summary.done, "file")} done so far. Nothing is half-moved: you can finish or put everything back.`
              : mode === "applied"
                ? `In ${folderName}. Nothing was deleted or replaced.`
                : summary.foldersRemoved
                  ? `${plural(summary.done, "file")} put back, and ${plural(summary.foldersRemoved, "empty folder")} that organising made ${summary.foldersRemoved === 1 ? "is" : "are"} gone.`
                  : `${plural(summary.done, "file")} put back.`}
          </p>
        </div>
      </div>
      {mode === "applied" && !summary.stopped && plan && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat value={summary.done.toLocaleString("en-GB")} label={`files ${done}`} />
          <Stat value={plan.folders.length.toLocaleString("en-GB")} label={plan.folders.length === 1 ? "folder" : "folders"} />
          <Stat value={tookShort} label="time taken" />
          <Stat value={formatBytes(bytes)} label="tidied" />
        </div>
      )}
      <Problems title={`${plural(summary.failed.length, "file")} couldn't be done and stayed where ${summary.failed.length === 1 ? "it was" : "they were"}`} items={summary.failed} />
      <Problems title={`${plural(summary.skipped.length, "file")} skipped`} items={summary.skipped} />
      {reel.state === "failed" && <Banner tone="bad" title="The reel couldn't be recorded">Your files are fine. Try again, or try Chrome.</Banner>}
      <div className="flex flex-wrap gap-2">
        {summary.stopped && canFinish && (
          <Button variant="primary" icon="play" onClick={onFinish}>
            {mode === "applied" ? "Finish it" : "Finish putting back"}
          </Button>
        )}
        {mode === "applied" && (
          <Button icon="undo" onClick={onUndo}>
            Put everything back
          </Button>
        )}
        {canReel && reel.state !== "ready" && (
          <Button icon="video" onClick={makeReel} loading={reel.state === "recording"} disabled={reel.state === "recording"}>
            {reel.state === "recording" ? `Recording ${Math.round(reel.p * 100)}%` : "Make a 9:16 reel"}
          </Button>
        )}
        {reel.state === "ready" && (
          <Button icon="download" href={reel.url} download={`Drey sort - ${folderName}.${reel.ext}`} external>
            Download the reel
          </Button>
        )}
        {!summary.stopped && (
          <Button variant="primary" icon="refresh" onClick={onAgain}>
            Look at the folder again
          </Button>
        )}
        <Button variant="ghost" icon="folder-open" onClick={onOther}>
          Choose another folder
        </Button>
      </div>
    </Card>
  );
}
