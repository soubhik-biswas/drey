"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { plural } from "@/client/format";
import { Banner, Button, Dialog, DialogClose, Icon, Input, LoadingRegion, Skeleton, Spinner, cn } from "@/components/ui";
import { TagDot, type TagInfo } from "@/components/tags/TagParts";
import { eachFew, tagSpread } from "./selection-actions";

type Loaded = { tags: TagInfo[]; files: Record<string, number[]>; canCreate: boolean };

const AT_ONCE = 4;
const WAITING_TAGS = ["w-24", "w-36", "w-20", "w-28"];

export function TagSelectionDialog({
  open,
  onOpenChange,
  bucketId,
  prefix,
  keys,
  folders,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bucketId: number;
  prefix: string;
  keys: string[];
  folders: number;
  onChanged: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<{ id: number | "new"; done: number; of: number } | null>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoaded(null);
    setLoadError("");
    setError(null);
    setQ("");
    api<Loaded>(`/tags/folder?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`).then(
      (r) => live && setLoaded(r),
      (e) => live && setLoadError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [open, bucketId, prefix, attempt]);

  const needle = q.trim().replace(/\s+/g, " ");
  const tags = loaded?.tags;
  const shown = useMemo(() => (tags ?? []).filter((t) => t.name.toLowerCase().includes(needle.toLowerCase())), [tags, needle]);
  const exact = (tags ?? []).some((t) => t.name.toLowerCase() === needle.toLowerCase());

  const apply = async (id: number, change: "add" | "remove", targets: string[]) => {
    let failed = 0;
    let reason = "";
    setBusy((b) => b && { ...b, of: targets.length });
    await eachFew(targets, AT_ONCE, async (key) => {
      try {
        const r = await api<{ tags: number[] }>("/tags/file", { body: { bucket: bucketId, key, [change]: [id] } });
        setLoaded((l) => l && { ...l, files: { ...l.files, [key]: r.tags } });
      } catch (err) {
        failed++;
        reason = errorText(err);
      }
      setBusy((b) => b && { ...b, done: b.done + 1 });
    });
    onChanged();
    if (failed) throw new Error(`${failed.toLocaleString("en-GB")} of ${plural(targets.length, "file")} could not be changed. ${reason}`);
  };

  const toggle = async (tag: TagInfo) => {
    if (!loaded) return;
    const off = tagSpread(tag.id, keys, loaded.files) === "all";
    const targets = keys.filter((key) => !!loaded.files[key]?.includes(tag.id) === off);
    setBusy({ id: tag.id, done: 0, of: 0 });
    setError(null);
    try {
      await apply(tag.id, off ? "remove" : "add", targets);
    } catch (err) {
      setError({ message: errorText(err), retry: () => void toggle(tag) });
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!needle || !loaded) return;
    setBusy({ id: "new", done: 0, of: 0 });
    setError(null);
    try {
      const { tag } = await api<{ tag: TagInfo }>("/tags", { body: { bucket: bucketId, name: needle } });
      setLoaded((l) => l && { ...l, tags: [...l.tags, tag].sort((a, b) => a.name.localeCompare(b.name)) });
      setQ("");
      await apply(tag.id, "add", keys);
    } catch (err) {
      setError({ message: errorText(err), retry: () => void create() });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (busy ? undefined : onOpenChange(o))}
      title={`Tag ${plural(keys.length, "file")}`}
      description={`Press a tag to put it on every selected file. Press it again to take it off all of them.${folders ? " Folders are left out." : ""}`}
      initialFocus={input}
      footer={<DialogClose>Done</DialogClose>}
    >
      {loadError ? (
        <Banner
          tone="bad"
          action={
            <Button type="button" size="sm" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !loaded ? (
        <LoadingRegion label="Loading tags">
          <Skeleton className="h-10 w-full rounded-md" />
          <div className="mt-1.5">
            {WAITING_TAGS.map((width) => (
              <div key={width} className="flex min-h-9 items-center gap-2.5 px-2 pointer-coarse:min-h-11">
                <Skeleton className="size-2.5 shrink-0 rounded-full" />
                <Skeleton className={cn("h-3", width)} />
              </div>
            ))}
          </div>
        </LoadingRegion>
      ) : (
        <>
          <Input
            ref={input}
            icon="tag"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={loaded.canCreate ? "Find or add a tag" : "Find a tag"}
            aria-label={loaded.canCreate ? "Find or add a tag" : "Find a tag"}
            aria-controls={listId}
            maxLength={40}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || busy) return;
              e.preventDefault();
              if (shown.length === 1 && exact) void toggle(shown[0]);
              else if (loaded.canCreate && needle && !exact) void create();
            }}
          />
          <ul id={listId} aria-label="Tags" className="mt-1.5 max-h-64 overflow-y-auto overscroll-contain">
            {shown.map((t) => {
              const spread = tagSpread(t.id, keys, loaded.files);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-pressed={spread === "all" ? true : spread === "some" ? "mixed" : false}
                    disabled={busy !== null}
                    aria-busy={busy?.id === t.id || undefined}
                    onClick={() => void toggle(t)}
                    className="flex min-h-9 w-full items-center gap-2.5 rounded-sm border-0 bg-transparent px-2 text-left text-body text-ink hover:bg-sunken disabled:opacity-60 pointer-coarse:min-h-11"
                  >
                    <TagDot colour={t.colour} />
                    <span className="min-w-0 flex-1 ellipsis">{t.name}</span>
                    {busy?.id === t.id ? (
                      <Spinner size={14} label="Saving" />
                    ) : spread === "all" ? (
                      <Icon name="check" size={16} className="text-link" />
                    ) : (
                      spread === "some" && <span className="text-caption text-muted">On some</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {!shown.length && !(loaded.canCreate && needle) && <p className="mt-2 text-small text-muted">{needle ? "No tag matches that." : "No tags yet."}</p>}
          {loaded.canCreate && needle && !exact && (
            <Button type="button" size="sm" variant="ghost" icon="plus" className="mt-1.5" loading={busy?.id === "new"} disabled={busy !== null} onClick={() => void create()}>
              Add “{needle}” to {plural(keys.length, "file")}
            </Button>
          )}
          <p role="status" className="mt-2 min-h-5 text-small text-muted">
            {busy && busy.of > 1 ? `Saving ${busy.done.toLocaleString("en-GB")} of ${busy.of.toLocaleString("en-GB")}` : ""}
          </p>
          {error && (
            <Banner
              tone="bad"
              className="mt-1"
              action={
                <Button type="button" size="sm" onClick={error.retry}>
                  Try again
                </Button>
              }
            >
              {error.message}
            </Banner>
          )}
        </>
      )}
    </Dialog>
  );
}
