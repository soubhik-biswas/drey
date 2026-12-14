"use client";

import { useId } from "react";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { cn } from "./cn";

export type SwitchProps = {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  name?: string;
  id?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  labelPosition?: "start" | "end";
  className?: string;
  "aria-label"?: string;
};

export function Switch({ label, description, labelPosition = "start", className, onCheckedChange, busy, id, ...props }: SwitchProps) {
  const auto = useId();
  const switchId = id ?? `s${auto}`;
  const descId = description ? `${switchId}-desc` : undefined;
  const control = (
    <BaseSwitch.Root
      {...props}
      id={switchId}
      aria-describedby={descId}
      // A switch that is saving stays focusable and keeps its place; it only ignores a second flip.
      readOnly={busy}
      aria-busy={busy || undefined}
      onCheckedChange={(checked) => onCheckedChange?.(checked)}
      className={cn(
        "hit-area relative inline-flex h-[22px] w-9 shrink-0 items-center rounded-full bg-control p-[3px] transition-colors duration-(--duration-quick) ease-drey focus-visible:focus-ring data-[checked]:bg-action data-[disabled]:opacity-45",
        !label && className,
      )}
    >
      <BaseSwitch.Thumb className="size-4 rounded-full bg-surface shadow-xs transition-[translate,background-color] duration-(--duration-quick) ease-drey data-[checked]:translate-x-3.5 data-[checked]:bg-on-action" />
    </BaseSwitch.Root>
  );
  if (!label) return control;
  const text = (
    <span className="flex min-w-0 flex-1 flex-col">
      <label htmlFor={switchId} data-toggle="" data-disabled={props.disabled ? "" : undefined} data-busy={busy ? "" : undefined} className="font-semibold text-ink">
        {label}
      </label>
      {description && (
        <span id={descId} className="text-small text-muted">
          {description}
        </span>
      )}
    </span>
  );
  return (
    <div className={cn("flex items-center gap-4 pointer-coarse:min-h-11", props.disabled && "opacity-60", className)}>
      {labelPosition === "start" ? (
        <>
          {text}
          {control}
        </>
      ) : (
        <>
          {control}
          {text}
        </>
      )}
    </div>
  );
}
