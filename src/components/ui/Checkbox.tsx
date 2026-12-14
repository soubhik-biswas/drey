"use client";

import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { cn } from "./cn";

export type CheckboxProps = {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  indeterminate?: boolean;
  disabled?: boolean;
  busy?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
  id?: string;
  invalid?: boolean;
  onPhoto?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
  "aria-label"?: string;
};

export function Checkbox({ label, description, className, invalid, onPhoto, onCheckedChange, indeterminate, busy, ...props }: CheckboxProps) {
  const box = (
    <BaseCheckbox.Root
      {...props}
      indeterminate={indeterminate}
      readOnly={busy}
      aria-busy={busy || undefined}
      onCheckedChange={(checked) => onCheckedChange?.(checked)}
      aria-invalid={invalid || undefined}
      className={cn(
        "hit-area inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-[1.6px] text-on-action transition-[background-color,border-color] duration-(--duration-instant) ease-drey focus-visible:focus-ring data-[checked]:border-action data-[checked]:bg-action data-[disabled]:opacity-45 data-[indeterminate]:border-action data-[indeterminate]:bg-action",
        onPhoto ? "border-on-glass bg-glass shadow-[0_0_0_1px_var(--glass-edge)]" : "bg-surface",
        invalid ? "border-bad" : !onPhoto && "border-control hover:border-muted",
        label ? "mt-px" : className,
      )}
    >
      <BaseCheckbox.Indicator className="flex">
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d={indeterminate ? "M6 12h12" : "M20 6 9 17l-5-5"}
            pathLength={1}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-tick [stroke-dasharray:1]"
          />
        </svg>
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
  if (!label) return box;
  return (
    <label
      className={cn(
        "inline-flex items-start gap-2.5 text-body text-ink pointer-coarse:min-h-11 pointer-coarse:items-center",
        invalid && "text-bad",
        props.disabled && "opacity-60",
        className,
      )}
    >
      {box}
      <span className="flex min-w-0 flex-col">
        <span>{label}</span>
        {description && <span className="text-small text-muted">{description}</span>}
      </span>
    </label>
  );
}
