"use client";

import { useEffect, useRef, useState } from "react";
import { duration, gsap, reducedMotion } from "@/client/motion";
import { cn } from "@/components/ui";

const LENGTH = 6;

export function CodeInput({
  value,
  onChange,
  onComplete,
  shake = 0,
  invalid,
  disabled,
  autoFocus,
  label = "6-digit code",
  describedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  shake?: number;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  describedBy?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const before = useRef(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const grew = value.length > before.current.length;
    before.current = value;
    if (!grew || reducedMotion()) return;
    const box = row.current?.children[value.length - 1];
    if (!box) return;
    const t = gsap.fromTo(box, { scale: 0.86 }, { scale: 1, duration: duration.instant, ease: "drey" });
    return () => void t.kill();
  }, [value]);

  useEffect(() => {
    if (!shake || !row.current || reducedMotion()) return;
    const t = gsap.fromTo(row.current, { x: 0 }, { keyframes: { x: [-6, 6, -4, 3, 0] }, duration: duration.instant, ease: "none" });
    return () => void t.kill();
  }, [shake]);

  const active = Math.min(value.length, LENGTH - 1);
  return (
    <div className="relative mx-auto w-full max-w-[352px]">
      <div ref={row} aria-hidden="true" className="flex gap-2">
        {Array.from({ length: LENGTH }, (_, i) => (
          <span
            key={i}
            className={cn(
              "flex h-14 min-w-0 flex-1 items-center justify-center rounded-[12px] border-[1.6px] bg-surface text-[26px] font-semibold text-ink tnum sm:h-[60px]",
              invalid ? "border-bad" : "border-line-strong",
              focused && i === active && !invalid && "border-focus shadow-[0_0_0_3px_var(--selected)]",
              disabled && "opacity-60",
            )}
          >
            {value[i] ?? ""}
          </span>
        ))}
      </div>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={LENGTH}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, LENGTH);
          onChange(next);
          if (next.length === LENGTH && next !== value) onComplete?.(next);
        }}
        className="absolute inset-0 h-full w-full cursor-text rounded-[12px] border-0 bg-transparent text-[16px] text-transparent caret-transparent opacity-0 outline-none focus-visible:shadow-none"
      />
    </div>
  );
}
