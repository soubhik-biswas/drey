"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon, cn } from "@/components/ui";
import { blurSaves, renameProblem, stemEnd } from "./handling";

export type Renaming = {
  key: string;
  busy: boolean;
  error: string;
  onSubmit: (name: string, leaving: boolean) => void;
  onCancel: (leaving: boolean) => void;
};

const SETTLE = 300;

export function RenameField({ name, folder, taken, renaming, className }: { name: string; folder: boolean; taken?: ReadonlySet<string>; renaming: Renaming; className?: string }) {
  const [value, setValue] = useState(name);
  const [problem, setProblem] = useState("");
  const [edited, setEdited] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const armed = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tried = useRef<string | null>(null);
  const errorId = useId();
  const { busy } = renaming;
  const error = problem || (edited ? "" : renaming.error);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const take = () => {
      el.focus();
      el.setSelectionRange(0, stemEnd(name, folder));
    };
    take();
    // A menu that is closing hands focus back to its button; take it again once that is over.
    settle.current = setTimeout(() => {
      armed.current = true;
      if (document.activeElement !== el) take();
    }, SETTLE);
    return () => clearTimeout(settle.current);
  }, [name, folder]);

  useEffect(() => {
    if (busy || !renaming.error) return;
    armed.current = true;
    input.current?.focus();
  }, [busy, renaming.error]);

  // The on-screen keyboard opens after focus and can cover the field.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = input.current;
    if (!vv || !el) return;
    const centre = () => {
      if (document.activeElement === el) el.scrollIntoView({ block: "center" });
    };
    vv.addEventListener("resize", centre);
    return () => vv.removeEventListener("resize", centre);
  }, []);

  // Some browsers blur a field as it is taken away; that blur must not save a second time.
  const disarm = () => {
    clearTimeout(settle.current);
    armed.current = false;
  };

  const cancel = (leaving: boolean) => {
    disarm();
    renaming.onCancel(leaving);
  };

  const save = (leaving: boolean) => {
    if (busy) return;
    const next = value.trim();
    // Leaving a second time with the name that was just refused gives up on it.
    if (next === name || (leaving && tried.current === next)) return cancel(leaving);
    tried.current = next;
    const found = renameProblem(next, taken);
    if (found) {
      setProblem(found);
      if (leaving) setTimeout(() => input.current?.focus(), 0);
      return;
    }
    setProblem("");
    setEdited(false);
    disarm();
    renaming.onSubmit(next, leaving);
  };

  return (
    <span className={cn("block min-w-0", className)}>
      <span className={cn("flex h-7 items-center gap-1.5 rounded-sm border bg-surface px-1.5 focus-within:focus-ring pointer-coarse:h-11", error ? "border-bad" : "border-link")}>
        <input
          ref={input}
          value={value}
          readOnly={busy}
          aria-busy={busy || undefined}
          aria-label={`New name for ${name}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          onChange={(e) => {
            setValue(e.target.value);
            setProblem("");
            setEdited(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save(false);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              cancel(false);
            }
          }}
          onBlur={() => {
            if (blurSaves(armed.current, document.hasFocus())) save(true);
          }}
          className="h-full w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-small font-medium text-ink outline-none focus-visible:shadow-none"
        />
        {busy && <Icon name="loading" size={14} className="shrink-0 text-muted motion-safe:animate-spin" />}
      </span>
      {error && (
        <span id={errorId} role="alert" className="mt-1 block text-caption text-bad [overflow-wrap:anywhere]">
          {error}
        </span>
      )}
    </span>
  );
}
