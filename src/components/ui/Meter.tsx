"use client";

import { useEffect, useRef } from "react";
import { meterFill, oncePerDay } from "@/client/motion";
import { cn } from "./cn";

export type MeterTone = "action" | "archive" | "freeze" | "vault" | "locked" | "ok" | "warn" | "bad" | "muted";

const fill: Record<MeterTone, string> = {
  action: "bg-action",
  archive: "bg-archive",
  freeze: "bg-freeze",
  vault: "bg-vault",
  locked: "bg-locked",
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-bad",
  muted: "bg-muted",
};

export type MeterSegment = { value: number; tone: MeterTone; label: string; display?: string };

export type MeterProps = {
  segments: MeterSegment[];
  max?: number;
  label: string;
  legend?: boolean;
  animateKey?: string;
  className?: string;
};

export function Meter({ segments, max, label, legend = true, animateKey, className }: MeterProps) {
  const bar = useRef<HTMLDivElement>(null);
  const total = max ?? segments.reduce((s, x) => s + x.value, 0);
  useEffect(() => {
    if (!animateKey || !bar.current || !oncePerDay(`meter:${animateKey}`)) return;
    meterFill(bar.current.children);
  }, [animateKey]);
  const summary = `${label}: ${segments.map((s) => `${s.label} ${s.display ?? s.value}`).join(", ")}`;
  return (
    <div className={cn("min-w-0", className)}>
      <div ref={bar} role="img" aria-label={summary} className="flex h-2 overflow-hidden rounded-full bg-sunken">
        {segments.map((s) => (
          <i
            key={s.label}
            className={cn("block h-full", fill[s.tone])}
            style={{ width: `${total > 0 ? Math.min(100, (s.value / total) * 100) : 0}%` }}
          />
        ))}
      </div>
      {legend && (
        <ul className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 text-caption font-normal text-muted" aria-hidden="true">
          {segments.map((s) => (
            <li key={s.label} className="inline-flex items-center gap-1">
              <span className={cn("size-2 rounded-full", fill[s.tone])} />
              {s.label}
              {s.display && <span className="tnum text-ink">{s.display}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
