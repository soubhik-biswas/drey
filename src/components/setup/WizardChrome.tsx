"use client";

import { useState } from "react";
import { Button, cn, Icon, IconButton, Input, Lockup, Progress, type InputProps } from "@/components/ui";

const mark = "inline-flex size-[26px] shrink-0 items-center justify-center rounded-[50%_46%_52%_48%] border-2 font-hand text-[14px] leading-none font-bold";

function StepMark({ n, state }: { n: number; state: "done" | "current" | "todo" }) {
  if (state === "done")
    return (
      <span aria-hidden="true" className={cn(mark, "border-ink bg-ink text-paper")}>
        <Icon name="check" size={14} className="motion-safe:animate-fade-in" />
      </span>
    );
  return (
    <span aria-hidden="true" className={cn(mark, state === "current" ? "border-ink text-ink" : "border-line-strong text-muted")}>
      {n}
    </span>
  );
}

export function SetupTopBar({ steps, current }: { steps: string[]; current: number }) {
  return (
    <header className="border-line md:border-b">
      <div className="hidden h-[72px] items-center gap-4 px-8 md:flex">
        <Lockup height={28} />
        <span className="flex-1" />
        <nav aria-label="Setup progress">
          <ol className="flex items-center gap-2">
            {steps.map((s, i) => {
              const state = i < current ? "done" : i === current ? "current" : "todo";
              return (
                <li key={s} aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden="true" className="h-[1.5px] w-6 bg-line-strong" />}
                  <span className={cn("flex items-center gap-2 text-small", state === "current" ? "font-semibold text-ink" : state === "done" ? "font-medium text-ink" : "font-medium text-muted")}>
                    <StepMark n={i + 1} state={state} />
                    <span className={state === "current" ? undefined : "max-lg:sr-only"}>
                      {s}
                      {state === "done" && <span className="sr-only"> (done)</span>}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
      <div className="md:hidden">
        <div className="flex items-center gap-2 px-4 py-3.5">
          <Lockup height={22} />
          <span className="flex-1" />
          <span className="text-small text-muted">
            Step {current + 1} of {steps.length}
            <span className="sr-only"> · {steps[current]}</span>
          </span>
        </div>
        <div className="px-4">
          <Progress value={((current + 1) / steps.length) * 100} label="Setup progress" />
        </div>
      </div>
    </header>
  );
}

export function StepHeading({ title, description }: { title: React.ReactNode; description?: React.ReactNode }) {
  return (
    <div>
      <h1 tabIndex={-1} className="text-h1 tracking-[-0.02em] text-ink outline-none">
        {title}
      </h1>
      {description && <p className="mt-1.5 text-[15px] leading-[22px] text-muted">{description}</p>}
    </div>
  );
}

// On phones the page variant pins its actions to the bottom, in the thumb zone; the last child is the main action.
export function ActionBar({
  children,
  pinned,
  align = "end",
  onBack,
  className,
}: {
  children: React.ReactNode;
  pinned?: boolean;
  align?: "start" | "end";
  onBack?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mt-7 flex flex-wrap items-center gap-2 border-t border-line pt-5",
        align === "end" ? "justify-end" : "justify-start",
        pinned &&
          "max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:mt-0 max-md:bg-paper max-md:pt-4 max-md:pr-[calc(16px+var(--safe-right))] max-md:pb-[calc(16px+var(--safe-bottom))] max-md:pl-[calc(16px+var(--safe-left))] max-md:[&>*:last-child]:flex-1",
        className,
      )}
    >
      {onBack && (
        <>
          <Button type="button" variant="ghost" size={pinned ? "lg" : "default"} icon="arrow-l" onClick={onBack}>
            Back
          </Button>
          <span aria-hidden="true" className="flex-1 max-md:hidden" />
        </>
      )}
      {children}
    </div>
  );
}

export function PasswordInput(props: Omit<InputProps, "type" | "end">) {
  const [shown, setShown] = useState(false);
  return (
    <Input
      {...props}
      type={shown ? "text" : "password"}
      end={<IconButton dense variant="ghost" tooltip={false} icon={shown ? "eye-off" : "eye"} label={shown ? "Hide" : "Show"} aria-pressed={shown} onClick={() => setShown((s) => !s)} className="mr-1" />}
    />
  );
}
