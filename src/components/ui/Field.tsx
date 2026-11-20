"use client";

import { createContext, useContext, useId } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

type FieldState = { id: string; describedBy?: string; invalid: boolean };

const FieldContext = createContext<FieldState | null>(null);

export function useField() {
  return useContext(FieldContext);
}

export type FieldProps = {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  fix?: React.ReactNode;
  optional?: boolean;
  htmlFor?: string;
  labelHidden?: boolean;
  className?: string;
  children: React.ReactNode;
};

export function Field({ label, hint, error, fix, optional, htmlFor, labelHidden, className, children }: FieldProps) {
  const auto = useId();
  const id = htmlFor ?? `f${auto}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <label htmlFor={id} className={cn("mb-1.5 text-small font-semibold text-ink", labelHidden && "sr-only")}>
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
      </label>
      <FieldContext value={{ id, describedBy, invalid: !!error }}>{children}</FieldContext>
      {hint && (
        <p id={hintId} className="mt-1.5 text-small text-muted">
          {hint}
        </p>
      )}
      <div aria-live="polite">
        {error && (
          <div id={errorId} className="mt-1.5 flex flex-wrap items-start gap-x-2 gap-y-1 text-small text-bad">
            <Icon name="error" size={16} className="mt-px" />
            <span className="min-w-0 flex-1">{error}</span>
            {fix && <span className="shrink-0">{fix}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

function useControlProps(id: string | undefined, invalid: boolean | undefined, describedBy: string | undefined) {
  const field = useField();
  return {
    id: id ?? field?.id,
    "aria-invalid": invalid ?? field?.invalid ? true : undefined,
    "aria-describedby": [describedBy, field?.describedBy].filter(Boolean).join(" ") || undefined,
  };
}

const control =
  "border-line-strong bg-surface text-body text-ink transition-[border-color,box-shadow] duration-(--duration-quick) ease-drey hover:border-muted disabled:cursor-not-allowed disabled:bg-sunken disabled:opacity-50";

export type InputProps = Omit<React.ComponentPropsWithRef<"input">, "size"> & {
  icon?: IconName;
  end?: React.ReactNode;
  invalid?: boolean;
  variant?: "default" | "search";
  inputClassName?: string;
};

export function Input({ icon, end, invalid, variant = "default", className, inputClassName, id, "aria-describedby": describedBy, ...props }: InputProps) {
  const a11y = useControlProps(id, invalid, describedBy);
  const bad = !!a11y["aria-invalid"];
  return (
    <div
      className={cn(
        "flex h-10 w-full min-w-0 items-center gap-2 border px-3 focus-within:focus-ring",
        variant === "search"
          ? "rounded-[12px] border-transparent bg-sunken text-muted transition-[border-color,background-color] duration-(--duration-quick) ease-drey hover:border-line-strong focus-within:bg-surface focus-within:text-ink"
          : cn("rounded-md", control),
        bad && "border-bad hover:border-bad",
        props.disabled && "cursor-not-allowed bg-sunken opacity-50",
        className,
      )}
    >
      {icon && <Icon name={icon} size={16} className={variant === "search" ? "" : "text-muted"} />}
      <input
        {...props}
        {...a11y}
        className={cn(
          "h-full min-h-0 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-body text-ink outline-none placeholder:text-muted focus-visible:shadow-none disabled:cursor-not-allowed",
          inputClassName,
        )}
      />
      {end}
    </div>
  );
}

export type TextareaProps = React.ComponentPropsWithRef<"textarea"> & { invalid?: boolean };

export function Textarea({ invalid, className, id, "aria-describedby": describedBy, ...props }: TextareaProps) {
  const a11y = useControlProps(id, invalid, describedBy);
  return (
    <textarea
      {...props}
      {...a11y}
      className={cn(
        "min-h-24 w-full rounded-md border px-3 py-2.5 focus-visible:focus-ring",
        control,
        a11y["aria-invalid"] && "border-bad hover:border-bad",
        className,
      )}
    />
  );
}

export type SelectProps = Omit<React.ComponentPropsWithRef<"select">, "size"> & {
  invalid?: boolean;
  block?: boolean;
  size?: "sm" | "default";
  selectClassName?: string;
};

export function Select({ invalid, block, size = "default", className, selectClassName, id, "aria-describedby": describedBy, children, ...props }: SelectProps) {
  const a11y = useControlProps(id, invalid, describedBy);
  return (
    <span className={cn("relative min-w-0", block ? "flex w-full" : "inline-flex", className)}>
      <select
        {...props}
        {...a11y}
        className={cn(
          "w-full min-w-0 appearance-none border pl-3 pr-9 focus-visible:focus-ring",
          size === "sm" ? "h-8 min-h-0 rounded-[8px] text-small" : "h-10 rounded-md",
          control,
          a11y["aria-invalid"] && "border-bad hover:border-bad",
          selectClassName,
        )}
      >
        {children}
      </select>
      <Icon name="chev-d" size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted" />
    </span>
  );
}
