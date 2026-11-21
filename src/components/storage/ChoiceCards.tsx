"use client";

import { useId } from "react";
import { cn } from "@/components/ui";

export type Choice<T extends string> = { value: T; title: string; note: React.ReactNode; aside?: React.ReactNode; icon?: React.ReactNode; disabled?: boolean };

export function ChoiceCards<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: Choice<T>[] }) {
  const name = useId();
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line bg-surface p-4 transition-[background-color,border-color,box-shadow] duration-(--duration-quick) ease-drey hover:border-line-strong has-[:checked]:border-link has-[:checked]:bg-selected has-[:checked]:shadow-[inset_0_0_0_1px_var(--link)] has-[:focus-visible]:focus-ring",
            o.disabled && "cursor-not-allowed opacity-60",
          )}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            disabled={o.disabled}
            onChange={() => onChange(o.value)}
            className="size-[18px] shrink-0 accent-(--action) focus-visible:shadow-none"
          />
          {o.icon}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-semibold text-ink">{o.title}</span>
            <span className="text-small text-muted">{o.note}</span>
          </span>
          {o.aside && <span className="shrink-0 text-right font-semibold text-ink tnum">{o.aside}</span>}
        </label>
      ))}
    </fieldset>
  );
}
