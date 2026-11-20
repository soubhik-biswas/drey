"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { Radio } from "@base-ui/react/radio";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type RadioOption<T extends string = string> = {
  value: T;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
};

export type RadioGroupProps<T extends string = string> = {
  options: RadioOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  name?: string;
  disabled?: boolean;
  label?: React.ReactNode;
  "aria-label"?: string;
  orientation?: "vertical" | "horizontal";
  variant?: "list" | "cards";
  className?: string;
};

const dot =
  "hit-area mt-px inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.6px] border-control bg-surface transition-[border-color] duration-(--duration-instant) ease-drey hover:border-muted focus-visible:focus-ring data-[checked]:border-action data-[disabled]:opacity-45";

export function RadioGroup<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  name,
  disabled,
  label,
  orientation = "vertical",
  variant = "list",
  className,
  ...aria
}: RadioGroupProps<T>) {
  const labelId = useId();
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      {label && (
        <span id={labelId} className="mb-2 text-small font-semibold text-ink">
          {label}
        </span>
      )}
      <BaseRadioGroup
        value={value}
        defaultValue={defaultValue}
        onValueChange={(v) => onValueChange?.(v as T)}
        name={name}
        disabled={disabled}
        aria-labelledby={label ? labelId : undefined}
        aria-label={aria["aria-label"]}
        className={cn(
          "flex",
          orientation === "horizontal" ? "flex-row flex-wrap gap-x-6 gap-y-2" : "flex-col",
          variant === "cards" ? "gap-3 sm:flex-row sm:flex-wrap" : orientation === "vertical" && "gap-2",
        )}
      >
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex items-start gap-2.5 text-body text-ink",
              variant === "cards"
                ? "min-w-0 flex-1 cursor-pointer rounded-lg border border-line bg-surface p-3.5 transition-[background-color,border-color,box-shadow] duration-(--duration-quick) ease-drey hover:border-line-strong has-[[data-checked]]:border-link has-[[data-checked]]:bg-selected has-[[data-checked]]:shadow-[inset_0_0_0_1px_var(--link)] sm:basis-56"
                : "pointer-coarse:min-h-11 pointer-coarse:items-center",
              o.disabled && "opacity-60",
            )}
          >
            <Radio.Root value={o.value} disabled={o.disabled} className={dot}>
              <Radio.Indicator className="size-2 rounded-full bg-action" />
            </Radio.Root>
            <span className="flex min-w-0 flex-col">
              <span className={variant === "cards" ? "font-semibold" : undefined}>{o.label}</span>
              {o.description && <span className="text-small text-muted">{o.description}</span>}
            </span>
          </label>
        ))}
      </BaseRadioGroup>
    </div>
  );
}

export type SegmentedOption<T extends string = string> = { value: T; label: React.ReactNode; icon?: IconName; disabled?: boolean };

export type SegmentedProps<T extends string = string> = {
  options: SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  "aria-label": string;
  iconOnly?: boolean;
  className?: string;
};

export function Segmented<T extends string = string>({ options, value, onValueChange, iconOnly, className, ...aria }: SegmentedProps<T>) {
  const ref = useRef<HTMLSpanElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const el = root.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`);
      setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [value, options.length]);
  return (
    <span ref={ref} className={cn("relative inline-flex max-w-full rounded-md bg-sunken p-[3px]", className)}>
      {thumb && (
        <span
          aria-hidden="true"
          className="absolute top-[3px] bottom-[3px] left-0 rounded-[8px] border border-control bg-surface shadow-xs transition-[translate,width] duration-(--duration-base) ease-drey"
          style={{ width: thumb.w, translate: `${thumb.x}px 0` }}
        />
      )}
      <BaseRadioGroup value={value} onValueChange={(v) => onValueChange(v as T)} aria-label={aria["aria-label"]} className="flex min-w-0 gap-0.5">
        {options.map((o) => (
          <Radio.Root
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            data-value={o.value}
            aria-label={iconOnly && typeof o.label === "string" ? o.label : undefined}
            className={cn(
              "hit-area relative z-[1] inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-[8px] px-3 font-medium text-muted transition-colors duration-(--duration-quick) ease-drey hover:text-ink focus-visible:focus-ring data-[checked]:text-ink data-[disabled]:opacity-45",
              iconOnly && "w-9 px-0",
            )}
          >
            {o.icon && <Icon name={o.icon} size={16} />}
            {iconOnly ? null : <span className="ellipsis">{o.label}</span>}
          </Radio.Root>
        ))}
      </BaseRadioGroup>
    </span>
  );
}
