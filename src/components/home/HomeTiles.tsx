"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { useCurrency } from "@/client/currency";
import { fileHref, folderHref, formatBytes, formatDateTime, formatRelative, formatWhen } from "@/client/format";
import { Banner, Button, Card, FileIcon, Icon, Meter, Progress, Skeleton, cn, fileKind, toast, type MeterSegment } from "@/components/ui";
import { plural } from "@/components/library/util";
import { MemoryCover, dayAndMonth, memoryNote, memoryTitle, type MemoriesResp, type MemoryGroup } from "@/components/photos/Memories";
import { itemHref, placeLabel, type StarredItem } from "@/components/starred/StarredItems";
import { START_INFO, TILE_INFO, type Opened, type StartStep, type StorageGlance, type Suggestion, type TileId } from "./types";
import { softImage } from "@/client/soft-image";

const tileClass = "flex min-w-0 flex-col";

function useLoad<T>(path: string, initial?: T) {
  const [data, setData] = useState<T | null>(initial ?? null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api<T>(path).then(setData, (e) => setError(errorText(e)));
  }, [path]);
  useEffect(() => {
    if (initial === undefined) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  return { data, error, retry: load };
}

function TileTitle({ id, action }: { id: TileId; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline gap-3">
      <h2 id={`tile-${id}`} className="min-w-0 flex-1 text-h3 text-ink">
        {TILE_INFO[id].label}
      </h2>
      {action}
    </div>
  );
}

function TileError({ text, message, retry }: { text: string; message: string; retry: () => void }) {
  return (
    <Banner
      tone="bad"
      action={
        <Button type="button" size="sm" icon="refresh" onClick={retry}>
          Try again
        </Button>
      }
    >
      {text} {message}
    </Banner>
  );
}

function RowsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-sm" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3.5 w-36 max-w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="text-body text-muted">{children}</p>;
}


function Thumb({ bucketId, fileKey, name, thumb }: { bucketId: number; fileKey: string; name: string; thumb: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!thumb || failed) return <FileIcon kind={fileKind(name)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={softImage}
      src={apiUrl("/thumb", { bucket: bucketId, key: fileKey })}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="size-11 shrink-0 rounded-sm bg-sunken object-cover"
    />
  );
}

export function ContinueTile({ initial }: { initial?: Opened[] }) {
  const { data, error, retry } = useLoad<{ files: Opened[] }>("/opens?limit=3", initial && { files: initial });
  return (
    <Card as="section" padding="md" aria-labelledby="tile-continue" className={tileClass}>
      <TileTitle id="continue" />
      {error ? (
        <TileError text="Couldn’t load what you opened lately." message={error} retry={retry} />
      ) : !data ? (
        <RowsSkeleton label="Loading recent files" />
      ) : !data.files.length ? (
        <Quiet>Files you open show up here, so you can pick up where you left off.</Quiet>
      ) : (
        <ul className="-my-1 grid grid-cols-1">
          {data.files.map((f) => {
            const where = f.folder.replace(/\/$/, "").split("/").filter(Boolean).pop() ?? f.bucketName;
            return (
              <li key={`${f.bucketId}:${f.key}`}>
                <Link
                  href={fileHref(f.bucketName, f.key)}
                  title={f.key}
                  className="-mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-1.5 text-ink no-underline hover:bg-sunken"
                >
                  <Thumb bucketId={f.bucketId} fileKey={f.key} name={f.name} thumb={f.thumb} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold ellipsis">{f.name}</span>
                    <span className="block text-small text-muted ellipsis" title={formatDateTime(f.openedAt)}>
                      Opened {formatRelative(f.openedAt)} · {where}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const PINNED_SHOWN = 3;

function pinnedSub(i: StarredItem) {
  if (i.type === "folder") {
    const bits = [plural(i.items ?? 0, "item")];
    if (i.shared > 0) bits.push(`shared with ${i.shared.toLocaleString("en-GB")}`);
    return bits.join(" · ");
  }
  return `${formatBytes(i.size)} · ${placeLabel(i)}`;
}

export function PinnedTile({ quiet }: { quiet?: boolean }) {
  const { data, error, retry } = useLoad<{ items: StarredItem[] }>("/stars");
  const items = data?.items.slice(0, PINNED_SHOWN) ?? [];
  if (quiet && !items.length) return null;
  return (
    <Card as="section" padding="md" aria-labelledby="tile-pinned" className={tileClass}>
      <TileTitle
        id="pinned"
        action={
          data && data.items.length > 0 ? (
            <Link href="/starred" className="hit-area shrink-0 text-small font-semibold">
              All starred{data.items.length > PINNED_SHOWN ? ` (${data.items.length.toLocaleString("en-GB")})` : ""}
            </Link>
          ) : undefined
        }
      />
      {error ? (
        <TileError text="Couldn’t load your starred items." message={error} retry={retry} />
      ) : !data ? (
        <RowsSkeleton label="Loading starred items" />
      ) : !items.length ? (
        <Quiet>Star a file or folder and it’s pinned here. Press S on anything in your library, or use its star.</Quiet>
      ) : (
        <ul className="grid gap-3">
          {items.map((i) => (
            <li key={`${i.bucket.id}:${i.key}`}>
              <Link
                href={itemHref(i)}
                title={i.key}
                className="relative flex min-h-14 items-center gap-3 rounded-lg border border-line bg-paper px-3.5 py-3 text-ink no-underline transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken"
              >
                <span aria-hidden="true" className="absolute -top-2 left-6 h-3.5 w-14 -rotate-2 rounded-xs bg-brass/35" />
                <FileIcon kind={i.type === "folder" ? "folder" : fileKind(i.name)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold ellipsis">{i.name}</span>
                  <span className="block text-small text-muted ellipsis">{pinnedSub(i)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Collage({ group }: { group: MemoryGroup }) {
  const covers = group.items.filter((i) => i.thumb).slice(0, 3);
  const one = (n: number, className: string) => {
    const item = covers[n];
    if (!item) return <span className={cn("block bg-sunken", className)} />;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img ref={softImage} src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })} alt="" loading="lazy" decoding="async" className={cn("size-full object-cover", className)} />
    );
  };
  if (covers.length < 2) return <MemoryCover group={group} className="h-40 w-full rounded-md lg:h-44" />;
  return (
    <span aria-hidden="true" className="grid h-40 grid-cols-[2fr_1fr] grid-rows-2 gap-1.5 overflow-hidden lg:h-44">
      {one(0, "row-span-2 rounded-md")}
      {one(1, "rounded-md")}
      {one(2, "rounded-md")}
    </span>
  );
}

export function MemoryTile({ quiet }: { quiet?: boolean }) {
  const { data, error, retry } = useLoad<MemoriesResp>("/memories?perYear=6");
  const group = data?.groups[0];
  if (quiet && !group) return null;
  return (
    <Card as="section" padding="md" aria-labelledby="tile-memory" className={cn(tileClass, "lg:row-span-2")}>
      <TileTitle
        id="memory"
        action={
          data && data.groups.length > 1 ? (
            <Link href="/memories" className="hit-area shrink-0 text-small font-semibold">
              All memories
            </Link>
          ) : undefined
        }
      />
      {error ? (
        <TileError text="Couldn’t load your memories." message={error} retry={retry} />
      ) : !data ? (
        <div role="status" aria-label="Loading memories" className="grid gap-2">
          <Skeleton className="h-40 w-full rounded-md lg:h-44" />
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-32" />
        </div>
      ) : data.off ? (
        <div className="grid gap-3">
          <Quiet>Memories are off for you. Turn them back on from the Memories page, or hide this tile.</Quiet>
          <div>
            <Button size="sm" icon="sparkle" href="/memories">
              Open Memories
            </Button>
          </div>
        </div>
      ) : !group ? (
        <div className="grid gap-3">
          <Quiet>No photos from {dayAndMonth(data.date)} in earlier years. Photos taken on this day show up here each year.</Quiet>
          <div>
            <Button size="sm" icon="photos" href="/photos">
              Open Photos
            </Button>
          </div>
        </div>
      ) : (
        <Link href={`/memories#y${group.year}`} className="group -m-1.5 block rounded-md p-1.5 text-ink no-underline hover:bg-sunken">
          <Collage group={group} />
          <span className="mt-2.5 block font-hand text-[20px] leading-[1.2] font-bold text-ink">{memoryTitle(group)}</span>
          <span className="block text-small text-muted">{memoryNote(data.date, group)}</span>
        </Link>
      )}
    </Card>
  );
}

function endsText(ms: number) {
  return formatWhen(ms, { style: "sentence" });
}

function suggestionBody(s: Suggestion): { text: React.ReactNode; action: { label: string; href: string; icon: "share" | "folder-open" | "file" | "broom" } } {
  if (s.kind === "duplicates")
    return {
      text: (
        <>
          You have {plural(s.extraCopies, "extra copy", "extra copies")} of the same files, using <b className="font-semibold">{formatBytes(s.wasted)}</b>. Review them in Clean up to
          free the space.
        </>
      ),
      action: { label: "Review copies", href: "/cleanup", icon: "broom" },
    };
  if (s.kind === "share-ending") {
    const who = s.shareKind === "link" ? "Your link to" : `${s.who ?? "Someone"}’s access to`;
    return {
      text: (
        <>
          {who} “{s.targetName}” ends <b className="font-semibold">{endsText(s.endsAt)}</b>. Extend it in Sharing if it should keep working.
        </>
      ),
      action: { label: "Review in Sharing", href: "/shares?tab=ending", icon: "share" },
    };
  }
  const href = s.targetType === "file" ? fileHref(s.bucketName, s.target) : folderHref(s.bucketName, s.target);
  return {
    text: (
      <>
        Your access to “{s.targetName}” ends <b className="font-semibold">{endsText(s.endsAt)}</b>. Save anything you need, or ask the owner for more time.
      </>
    ),
    action: { label: `Open ${s.targetName}`, href, icon: s.targetType === "file" ? "file" : "folder-open" },
  };
}

export function SuggestionTile({ suggestion, onChange }: { suggestion: Suggestion | null; onChange: (s: Suggestion | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const later = async () => {
    if (!suggestion) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ suggestion: Suggestion | null }>("/home/suggestion/dismiss", { body: { id: suggestion.id } });
      onChange(r.suggestion);
      toast("Put off for now");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const body = suggestion ? suggestionBody(suggestion) : null;
  return (
    <Card as="section" padding="md" aria-labelledby="tile-suggestion" className={tileClass}>
      <TileTitle id="suggestion" />
      {!suggestion || !body ? (
        <Quiet>Nothing needs you right now. Things like links that end soon show up here.</Quiet>
      ) : (
        <div key={suggestion.id} className="relative rounded-md bg-sticky px-4 pt-4 pb-3.5 text-sticky-ink motion-safe:animate-rise-in">
          <span aria-hidden="true" className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 rotate-1 rounded-xs bg-paper/70" />
          <p className="text-body-lg">{body.text}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" icon={body.action.icon} href={body.action.href}>
              {body.action.label}
            </Button>
            <Button type="button" size="sm" variant="ghost" loading={busy} onClick={later}>
              Not now
            </Button>
          </div>
        </div>
      )}
      {error && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button type="button" size="sm" onClick={later}>
              Try again
            </Button>
          }
        >
          Couldn’t put that off. {error}
        </Banner>
      )}
    </Card>
  );
}

export function StorageTile({ storage }: { storage: StorageGlance | null }) {
  const { perMonth } = useCurrency();
  const segments: MeterSegment[] = [];
  if (storage) {
    const add = (value: number, tone: MeterSegment["tone"], label: string) => value > 0 && segments.push({ value, tone, label, display: formatBytes(value) });
    add(storage.ready, "action", "Ready to open");
    add(storage.archive, "archive", "Archive");
    add(storage.freeze, "freeze", "Deep freeze");
    add(storage.other, "muted", "Other");
  }
  return (
    <Card as="section" padding="md" aria-labelledby="tile-storage" className={tileClass}>
      <TileTitle
        id="storage"
        action={
          <Link href="/cost" className="hit-area shrink-0 text-small font-semibold">
            Cost
          </Link>
        }
      />
      {!storage || storage.bytes === 0 ? (
        <Quiet>Nothing stored yet. Upload files and you’ll see how much space they take here.</Quiet>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <b className="text-[28px] leading-9 font-semibold tracking-[-0.02em] text-ink tnum">{formatBytes(storage.bytes)}</b>
            <span className="text-small text-muted">{perMonth(storage.usd)}</span>
          </p>
          {segments.length > 1 && (
            <>
              <Meter className="mt-3" label="Storage" segments={segments} legend={false} animateKey="home" />
              <ul className="mt-3 grid gap-2 text-small">
                {segments.map((s) => (
                  <li key={s.label} className="flex items-center gap-2">
                    <span aria-hidden="true" className={cn("size-2.5 rounded-full", { action: "bg-action", archive: "bg-archive", freeze: "bg-freeze", muted: "bg-muted" }[s.tone as string])} />
                    <span className="flex-1 text-ink">{s.label}</span>
                    <b className="font-semibold text-ink tnum">{s.display}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
          {storage.storages > 1 && <p className="mt-2 text-caption text-muted">Across {storage.storages} storage connections</p>}
        </>
      )}
    </Card>
  );
}

export function StartTile({ steps, onHide }: { steps: StartStep[]; onHide: () => void }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card as="section" padding="md" aria-labelledby="tile-start" className={cn(tileClass, "lg:row-span-2")}>
      <div className="mb-2 flex items-baseline gap-3">
        <h2 id="tile-start" className="min-w-0 flex-1 text-h3 text-ink">
          Getting started
        </h2>
        <span className="shrink-0 text-small text-muted tnum">
          {done} of {steps.length} done
        </span>
      </div>
      <Progress value={(done / steps.length) * 100} label="Getting started" className="mb-2" />
      <ul className="grid">
        {steps.map((s) => {
          const info = START_INFO[s.id];
          const mark = (
            <span
              aria-hidden="true"
              className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", s.done ? "bg-ok-tint text-ok" : "bg-sunken text-ink")}
            >
              <Icon name={s.done ? "check" : info.icon} size={18} />
            </span>
          );
          return (
            <li key={s.id} className="border-t border-line first:border-t-0">
              {s.done ? (
                <p className="flex min-h-14 items-center gap-3 py-2 text-muted">
                  {mark}
                  <span className="min-w-0 flex-1">
                    {info.label}
                    <span className="sr-only">, done</span>
                  </span>
                </p>
              ) : (
                <Link href={info.href} className="group -mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-2 text-ink no-underline hover:bg-sunken">
                  {mark}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{info.label}</span>
                    <span className="block text-small text-muted">{info.why}</span>
                  </span>
                  <Icon name="chev-r" size={16} className="shrink-0 text-muted" />
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-2">
        <Button type="button" variant="ghost" size="sm" className="-ml-2.5" onClick={onHide}>
          Hide this list
        </Button>
      </div>
    </Card>
  );
}

export function TileIcon({ id }: { id: TileId }) {
  return <Icon name={TILE_INFO[id].icon} size={18} className="text-muted" />;
}
