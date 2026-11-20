"use client";

import { useEffect, useRef } from "react";
import { tickIn } from "@/client/motion";
import { cn } from "./cn";

export type ProgressTone = "action" | "ok" | "bad" | "muted";

const bar: Record<ProgressTone, string> = { action: "bg-action", ok: "bg-ok", bad: "bg-bad", muted: "bg-muted" };
const stroke: Record<ProgressTone, string> = { action: "text-action", ok: "text-ok", bad: "text-bad", muted: "text-muted" };

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function Progress({ value, tone = "action", label, className }: { value: number | null; tone?: ProgressTone; label: string; className?: string }) {
  const v = value == null ? null : clamp(value);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v ?? undefined}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-sunken", className)}
    >
      {v == null ? (
        <div className={cn("ml-[30%] h-full w-[30%] rounded-full", bar[tone])} />
      ) : (
        <div
          className={cn("h-full w-full origin-left rounded-full transition-[scale] duration-(--duration-base) ease-drey", bar[tone])}
          style={{ scale: `${v / 100} 1` }}
        />
      )}
    </div>
  );
}

export function ProgressRing({
  value,
  size = 20,
  strokeWidth = 2.4,
  tone = "action",
  done,
  label,
  className,
}: {
  value: number | null;
  size?: number;
  strokeWidth?: number;
  tone?: ProgressTone;
  done?: boolean;
  label: string;
  className?: string;
}) {
  const tick = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (done && tick.current) tickIn(tick.current);
  }, [done]);
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 25 : clamp(value);
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={done ? 100 : value == null ? undefined : v}
      className={cn("inline-flex shrink-0", done ? "text-ok" : stroke[tone], className)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {done ? (
          <>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
            <path
              ref={tick}
              d={`M${size * 0.3} ${size * 0.52} L${size * 0.44} ${size * 0.66} L${size * 0.71} ${size * 0.37}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : (
          <>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="stroke-sunken" strokeWidth={strokeWidth} />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - v / 100)}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              className="transition-[stroke-dashoffset] duration-(--duration-base) ease-drey"
            />
          </>
        )}
      </svg>
    </span>
  );
}
