"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Icon, Input, LoadingRegion, Skeleton, Spinner, WaitMark, cn } from "@/components/ui";

export type TagInfo = { id: number; bucketId: number; bucketName: string; name: string; colour: string; count: number };

export const TAG_SWATCH: Record<string, string> = {
  action: "bg-action",
  ok: "bg-ok",
  brass: "bg-brass",
  vault: "bg-vault",
  archive: "bg-archive",
  freeze: "bg-freeze",
  warn: "bg-warn",
  bad: "bg-bad",
};

export const TAG_COLOUR_NAME: Record<string, string> = {
  action: "Navy",
  ok: "Green",
  brass: "Brass",
  vault: "Violet",
  archive: "Brown",
  freeze: "Blue",
  warn: "Amber",
  bad: "Red",
};

// Tag chips are extra detail on a result, so a failed load just leaves them out.
export function useTagMap(): Map<number, TagInfo> {
  const [tags, setTags] = useState<TagInfo[]>([]);
  useEffect(() => {
    let live = true;
    api<{ tags: TagInfo[] }>("/tags").then(
      (r) => live && setTags(r.tags),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
}

export function TagDot({ colour, className }: { colour: string; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", TAG_SWATCH[colour] ?? "bg-muted", className)} />;
}

export function TagChip({ tag, onRemove, busy, className }: { tag: Pick<TagInfo, "name" | "colour">; onRemove?: () => void; busy?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 max-w-40 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface pr-2 pl-2 text-caption font-medium text-ink", onRemove && "pr-0.5", className)}>
      <TagDot colour={tag.colour} className="size-2" />
      <span className="min-w-0 ellipsis">{tag.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          aria-busy={busy || undefined}
          aria-label={`Remove tag ${tag.name}`}
          className="hit-area inline-flex size-5 items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-sunken hover:text-ink"
        >
          {busy ? <WaitMark size={12} /> : <Icon name="close" size={12} />}
        </button>
      )}
    </span>
  );
}

export function TagChips({ ids, tags, max = 2, className }: { ids: number[] | undefined; tags: Map<number, TagInfo>; max?: number; className?: string }) {
  const list = (ids ?? []).map((id) => tags.get(id)).filter((t): t is TagInfo => !!t);
  if (!list.length) return null;
  const shown = list.slice(0, max);
  const rest = list.length - shown.length;
  return (
    <span className={cn("flex min-w-0 items-center gap-1", className)}>
      <span className="sr-only">Tags: {list.map((t) => t.name).join(", ")}</span>
      <span aria-hidden="true" className="flex min-w-0 items-center gap-1">
        {shown.map((t) => (
          <TagChip key={t.id} tag={t} />
        ))}
        {rest > 0 && <span className="text-caption font-medium text-muted">+{rest}</span>}
      </span>
    </span>
  );
}

export function TagDots({ ids, tags, className }: { ids: number[] | undefined; tags: Map<number, TagInfo>; className?: string }) {
  const list = (ids ?? []).map((id) => tags.get(id)).filter((t): t is TagInfo => !!t);
  if (!list.length) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1", className)} title={list.map((t) => t.name).join(", ")}>
      <span className="sr-only">Tags: {list.map((t) => t.name).join(", ")}</span>
      {list.slice(0, 4).map((t) => (
        <TagDot key={t.id} colour={t.colour} className="size-2" />
      ))}
    </span>
  );
}

export function TagPicker({
  bucketId,
  fileKey,
  tags,
  selected,
  canCreate,
  onSelectedChange,
  onCreated,
  onClose,
}: {
  bucketId: number;
  fileKey: string;
  tags: TagInfo[];
  selected: number[];
  canCreate: boolean;
  onSelectedChange: (ids: number[]) => void;
  onCreated: (tag: TagInfo) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<number | "new" | null>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    input.current?.focus();
  }, []);

  const needle = q.trim().replace(/\s+/g, " ");
  const shown = useMemo(() => tags.filter((t) => t.name.toLowerCase().includes(needle.toLowerCase())), [tags, needle]);
  const exact = tags.some((t) => t.name.toLowerCase() === needle.toLowerCase());

  const toggle = async (tag: TagInfo) => {
    const on = selected.includes(tag.id);
    setBusy(tag.id);
    setError(null);
    try {
      const r = await api<{ tags: number[] }>("/tags/file", { body: { bucket: bucketId, key: fileKey, [on ? "remove" : "add"]: [tag.id] } });
      onSelectedChange(r.tags);
    } catch (err) {
      setError({ message: errorText(err), retry: () => toggle(tag) });
    } finally {
      setBusy(null);
    }
  };

  const create = async () => {
    if (!needle) return;
    setBusy("new");
    setError(null);
    try {
      const { tag } = await api<{ tag: TagInfo }>("/tags", { body: { bucket: bucketId, name: needle } });
      onCreated(tag);
      const r = await api<{ tags: number[] }>("/tags/file", { body: { bucket: bucketId, key: fileKey, add: [tag.id] } });
      onSelectedChange(r.tags);
      setQ("");
    } catch (err) {
      setError({ message: errorText(err), retry: create });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-2 rounded-md border border-line bg-paper p-2 motion-safe:animate-rise-in">
      <Input
        ref={input}
        icon="tag"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={canCreate ? "Find or add a tag" : "Find a tag"}
        aria-label={canCreate ? "Find or add a tag" : "Find a tag"}
        aria-controls={listId}
        maxLength={40}
        onKeyDown={(e) => {
          if (e.key === "Escape") (e.preventDefault(), onClose());
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown.length === 1 && exact) void toggle(shown[0]);
            else if (canCreate && needle && !exact) void create();
          }
        }}
      />
      <ul id={listId} aria-label="Tags" className="mt-1.5 max-h-56 overflow-y-auto overscroll-contain">
        {shown.map((t) => {
          const on = selected.includes(t.id);
          return (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={on}
                aria-busy={busy === t.id || undefined}
                disabled={busy !== null}
                onClick={() => toggle(t)}
                className="flex min-h-9 w-full items-center gap-2.5 rounded-sm border-0 bg-transparent px-2 text-left text-body text-ink hover:bg-sunken disabled:opacity-60 pointer-coarse:min-h-11"
              >
                <TagDot colour={t.colour} />
                <span className="min-w-0 flex-1 ellipsis">{t.name}</span>
                {busy === t.id ? <Spinner size={14} label="Saving" /> : on && <Icon name="check" size={16} className="text-link" />}
              </button>
            </li>
          );
        })}
        {canCreate && needle && !exact && (
          <li>
            <button
              type="button"
              aria-busy={busy === "new" || undefined}
              disabled={busy !== null}
              onClick={create}
              className="flex min-h-9 w-full items-center gap-2.5 rounded-sm border-0 bg-transparent px-2 text-left text-body font-medium text-link hover:bg-sunken disabled:opacity-60 pointer-coarse:min-h-11"
            >
              {busy === "new" ? <Spinner size={14} label="Adding tag" /> : <Icon name="plus" size={16} />}
              <span className="min-w-0 flex-1 ellipsis">Add “{needle}”</span>
            </button>
          </li>
        )}
      </ul>
      {!shown.length && !(canCreate && needle) && (
        <p className="px-2 py-2 text-small text-muted">{tags.length ? "No tag with that name." : canCreate ? "No tags yet. Type a name to add the first one." : "No tags in this storage yet."}</p>
      )}
      {error && (
        <Banner
          tone="bad"
          className="mt-2"
          action={
            <Button type="button" size="sm" onClick={error.retry}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Banner>
      )}
      <div className="mt-1.5 flex justify-end">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

export function FileTags({
  bucketId,
  fileKey,
  canModify,
  autoOpen,
  onChanged,
}: {
  bucketId: number;
  fileKey: string;
  canModify: boolean;
  autoOpen?: boolean;
  onChanged?: () => void;
}) {
  const [tags, setTags] = useState<TagInfo[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [open, setOpen] = useState(!!autoOpen && canModify);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setError("");
    Promise.all([
      api<{ tags: TagInfo[]; canCreate: boolean }>(`/tags?bucket=${bucketId}`),
      api<{ tags: number[] }>(`/tags/file?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`),
    ]).then(
      ([all, mine]) => {
        if (!live) return;
        setTags(all.tags);
        setCanCreate(all.canCreate);
        setSelected(mine.tags);
      },
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [bucketId, fileKey, attempt]);

  useEffect(() => {
    if (autoOpen && canModify) setOpen(true);
  }, [autoOpen, canModify, fileKey]);

  const byId = new Map((tags ?? []).map((t) => [t.id, t]));
  const mine = selected.map((id) => byId.get(id)).filter((t): t is TagInfo => !!t);

  const change = (ids: number[]) => {
    setSelected(ids);
    onChanged?.();
  };

  const remove = async (tag: TagInfo) => {
    setRemoving(tag.id);
    try {
      const r = await api<{ tags: number[] }>("/tags/file", { body: { bucket: bucketId, key: fileKey, remove: [tag.id] } });
      change(r.tags);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <section aria-label="Tags" className="border-t border-line py-2.5">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-caption font-normal text-muted">Tags</h3>
        {canModify && tags && !open && (
          <Button type="button" size="sm" variant="ghost" icon="tag" onClick={() => setOpen(true)}>
            {mine.length ? "Edit tags" : "Add tags"}
          </Button>
        )}
      </div>
      {error ? (
        <Banner
          tone="bad"
          className="mt-1.5"
          action={
            <Button type="button" size="sm" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      ) : !tags ? (
        <LoadingRegion label="Loading tags" className="mt-1.5 flex gap-1.5">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-14 rounded-full" />
        </LoadingRegion>
      ) : mine.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {mine.map((t) => (
            <TagChip key={t.id} tag={t} busy={removing === t.id} onRemove={canModify ? () => remove(t) : undefined} />
          ))}
        </div>
      ) : (
        !open && <p className="mt-0.5 text-body text-muted">No tags yet.</p>
      )}
      {open && tags && (
        <TagPicker
          bucketId={bucketId}
          fileKey={fileKey}
          tags={tags}
          selected={selected}
          canCreate={canCreate}
          onSelectedChange={change}
          onCreated={(t) => setTags((all) => [...(all ?? []), t].sort((a, b) => a.name.localeCompare(b.name)))}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}
