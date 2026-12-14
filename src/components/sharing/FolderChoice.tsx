"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { plural } from "@/components/library/util";
import { Banner, Button, FileIcon, Icon, LoadingRegion, RadioGroup, Skeleton } from "@/components/ui";
import { choose, folderName, keepOld, nextIndex, readablePath, shareEverything, startChange, stepsOf, type FolderPick } from "./folder-choice";

type Row = { key: string; name: string; items: number };
type Loaded = { folders: Row[]; stale: boolean };

function Chooser({
  bucketId,
  storageName,
  start,
  takeFocus,
  onChoose,
  onCancel,
}: {
  bucketId: number;
  storageName: string;
  start: string;
  takeFocus: boolean;
  onChoose: (prefix: string) => void;
  onCancel?: () => void;
}) {
  const [at, setAt] = useState(start);
  const [seen, setSeen] = useState<Record<string, Loaded>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const settle = useRef<"" | "moved" | "retried">(takeFocus ? "moved" : "");
  const here = seen[at];

  const load = useCallback(
    (prefix: string, refresh = false) => {
      setError("");
      setBusy(true);
      api<{ folders: Row[]; error: string | null }>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}${refresh ? "&refresh=1" : ""}`)
        .then(
          (r) => setSeen((s) => ({ ...s, [prefix]: { folders: r.folders, stale: !!r.error } })),
          (e) => setError(errorText(e)),
        )
        .finally(() => setBusy(false));
    },
    [bucketId],
  );
  useEffect(() => {
    if (!here) load(at);
  }, [at, here, load]);

  // Focus follows what replaced the thing that was pressed: the new list, the button that chooses, or Try again.
  useEffect(() => {
    if (!settle.current || busy) return;
    if (error) {
      settle.current = "";
      retry.current?.focus();
      return;
    }
    if (!here) return;
    const lost = !box.current?.contains(document.activeElement);
    if (settle.current === "moved" || lost) (list.current?.querySelector<HTMLElement>("button") ?? pick.current)?.focus();
    settle.current = "";
  }, [here, at, error, busy]);

  const go = (prefix: string) => {
    settle.current = "moved";
    setError("");
    setAt(prefix);
  };
  const again = () => {
    settle.current = "retried";
    load(at, true);
  };

  const steps = stepsOf(at);
  return (
    <div ref={box} className="rounded-lg border border-line bg-surface">
      <nav aria-label="Where you are" className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-line px-2 py-1.5 text-small">
        <button type="button" onClick={() => go("")} aria-current={at === "" ? "location" : undefined} className="hit-area rounded-sm px-1.5 py-1 font-medium text-ink hover:bg-sunken aria-[current]:font-semibold">
          {storageName}
        </button>
        {steps.map((s) => (
          <span key={s.prefix} className="flex min-w-0 items-center gap-1">
            <Icon name="chev-r" size={14} className="text-muted" />
            <button
              type="button"
              onClick={() => go(s.prefix)}
              aria-current={s.prefix === at ? "location" : undefined}
              className="hit-area flex min-w-0 max-w-[24ch] rounded-sm px-1.5 py-1 font-medium text-ink hover:bg-sunken aria-[current]:font-semibold"
            >
              <span className="min-w-0 ellipsis">{s.name}</span>
            </button>
          </span>
        ))}
      </nav>
      <div className="max-h-64 overflow-y-auto p-2">
        {error ? (
          <Banner
            tone="bad"
            action={
              <Button ref={retry} type="button" size="sm" icon="refresh" onClick={again}>
                Try again
              </Button>
            }
          >
            Couldn’t load the folders here. {error}
          </Banner>
        ) : !here ? (
          <LoadingRegion label="Loading folders" className="grid gap-1.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full rounded-md" />
            ))}
          </LoadingRegion>
        ) : here.folders.length ? (
          <ul
            ref={list}
            aria-label={at ? `Folders in ${folderName(at, storageName)}` : `Folders in ${storageName}`}
            className="grid gap-0.5"
            onKeyDown={(e) => {
              const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
              const to = nextIndex(e.key, buttons.indexOf(document.activeElement as HTMLElement), buttons.length);
              if (to === null) return;
              e.preventDefault();
              buttons[to]?.focus();
            }}
          >
            {here.folders.map((f) => (
              <li key={f.key}>
                <button type="button" onClick={() => go(f.key)} className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1 text-left text-ink hover:bg-sunken">
                  <FileIcon kind="folder" size="sm" />
                  <span className="min-w-0 flex-1 font-medium ellipsis">{f.name}</span>
                  <span className="shrink-0 text-small text-muted">{plural(f.items, "item")}</span>
                  <Icon name="chev-r" size={16} className="text-muted" />
                </button>
              </li>
            ))}
          </ul>
        ) : at ? (
          <p className="px-2 py-3 text-small text-muted">No folders inside this one. You can still choose it.</p>
        ) : (
          <p className="px-2 py-3 text-small text-muted">
            No folders yet. Make one in the <Link href="/library">Library</Link>, or share everything instead.
          </p>
        )}
        {here?.stale && !error && (
          <p className="mt-2 flex flex-wrap items-center gap-2 px-2 text-small text-muted">
            <span className="min-w-0 flex-1">Your storage couldn’t be checked just now, so this list may be out of date.</span>
            <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={again}>
              Try again
            </Button>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-3 py-2.5 max-sm:flex-col-reverse max-sm:items-stretch">
        <p className="min-w-0 flex-1 text-small text-muted">{at ? "Nothing is chosen yet. Open a folder to go deeper, or choose this one." : "Nothing is chosen yet. Open a folder, then choose it."}</p>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Keep the one I had
          </Button>
        )}
        <Button ref={pick} type="button" size="sm" icon="check" disabled={!at} onClick={() => onChoose(at)}>
          {at ? `Choose “${folderName(at, storageName)}”` : "Choose this folder"}
        </Button>
      </div>
    </div>
  );
}

export function FolderChoice({
  bucketId,
  storageName,
  value,
  onChange,
  error,
}: {
  bucketId: number | null;
  storageName: string;
  value: string | null;
  onChange: (prefix: string | null) => void;
  error?: string;
}) {
  const [picking, setPicking] = useState(false);
  const [kept, setKept] = useState(value ?? "");
  const change = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const mode = value === "" ? "all" : "folder";
  const choosing = mode === "folder" && (picking || !value);
  const set = (next: FolderPick) => {
    setPicking(next.picking);
    setKept(next.kept);
    onChange(next.value);
  };
  const now: FolderPick = { value, kept, picking };

  // Choosing or backing out closes the list, so focus goes to the button that reopens it.
  useEffect(() => {
    if (!settled.current || picking) return;
    settled.current = false;
    change.current?.focus({ preventScroll: true });
  }, [value, picking]);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <RadioGroup
        label="What to share"
        value={mode}
        disabled={!bucketId}
        onValueChange={(v) => set(v === "all" ? shareEverything(now) : keepOld(now))}
        options={[
          { value: "all", label: storageName ? `Everything in ${storageName}` : "Everything" },
          { value: "folder", label: "One folder", description: "Choose it from your folders." },
        ]}
      />
      {mode === "folder" && value && !choosing && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2.5">
          <FileIcon kind="folder" size="sm" />
          <span className="min-w-0 flex-1 font-medium text-ink [overflow-wrap:anywhere]">{readablePath(value)}</span>
          <Button ref={change} type="button" size="sm" onClick={() => set(startChange(now))}>
            Change
          </Button>
        </div>
      )}
      {choosing && bucketId && (
        <Chooser
          key={bucketId}
          bucketId={bucketId}
          storageName={storageName}
          start={value ?? kept}
          takeFocus={picking}
          onChoose={(prefix) => {
            settled.current = true;
            set(choose(prefix));
          }}
          onCancel={
            picking && kept
              ? () => {
                  settled.current = true;
                  set(keepOld(now));
                }
              : undefined
          }
        />
      )}
      <div aria-live="polite">
        {error && (
          <p className="flex items-start gap-2 text-small text-bad">
            <Icon name="error" size={16} className="mt-px" />
            <span className="min-w-0 flex-1">{error}</span>
          </p>
        )}
      </div>
      <p className="text-small text-muted">To share one file, open it and press Share.</p>
    </div>
  );
}
