"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, EmptyState, IconButton, Menu, PageHeader, Skeleton, cn, toast } from "@/components/ui";
import { MemoryCardsSkeleton } from "./loading";
import { PhotoTile } from "@/components/photos/PhotoTile";
import { rememberOpened } from "@/client/opened-list";
import { MemoryCover, dayAndMonth, memoryNote, memoryTitle, type MemoriesResp, type MemoryGroup } from "@/components/photos/Memories";
import { MemorySlideshow, growFrom } from "@/components/photos/MemorySlideshow";
import { jumpTo } from "@/client/hash";

const GRID = "grid grid-cols-3 gap-0.5 sm:grid-cols-5 sm:gap-1 md:grid-cols-6 xl:grid-cols-8";

export default function MemoriesPage() {
  const [data, setData] = useState<MemoriesResp | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [playing, setPlaying] = useState<MemoryGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const photosRef = useRef<HTMLElement>(null);
  const covers = useRef(new Map<number, HTMLElement>());

  async function load() {
    try {
      const r = await api<MemoriesResp>("/memories");
      setError("");
      setData(r);
      const fromHash = Number(location.hash.replace("#y", ""));
      setOpen((cur) => (r.groups.some((g) => g.year === cur) ? cur : r.groups.some((g) => g.year === fromHash) ? fromHash : (r.groups[0]?.year ?? null)));
    } catch (err) {
      setError(errorText(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function pick(year: number) {
    setOpen(year);
    history.replaceState(null, "", `#y${year}`);
    requestAnimationFrame(() => photosRef.current?.focus({ preventScroll: true }));
    jumpTo(photosRef.current);
  }

  function play(g: MemoryGroup) {
    setOpen(g.year);
    growFrom(covers.current.get(g.year) ?? null, () => setPlaying(g));
  }

  async function hide(g: MemoryGroup, hidden: boolean) {
    if (!data) return;
    try {
      await api("/memories/hide", { body: { date: data.date, year: g.year, hidden } });
      await load();
      if (hidden) toast.undo(`${memoryTitle(g)} is hidden`, () => void hide(g, false));
      else toast.ok(`${memoryTitle(g)} is back`);
    } catch (err) {
      toast.error(hidden ? "Couldn't hide this memory" : "Couldn't bring this memory back", { description: errorText(err), action: { label: "Try again", onClick: () => void hide(g, hidden) } });
    }
  }

  async function showHidden() {
    if (!data?.hiddenYears?.length) return;
    setBusy(true);
    try {
      for (const year of data.hiddenYears) await api("/memories/hide", { body: { date: data.date, year, hidden: false } });
      await load();
      toast.ok("Hidden memories are back");
    } catch (err) {
      toast.error("Couldn't bring them back", { description: errorText(err), action: { label: "Try again", onClick: () => void showHidden() } });
    } finally {
      setBusy(false);
    }
  }

  async function turn(on: boolean) {
    setBusy(true);
    try {
      await api("/memories/settings", { method: "PATCH", body: { on } });
      await load();
      if (on) toast.ok("Memories are on");
      else toast.undo("Memories are off", () => void turn(true));
    } catch (err) {
      toast.error(on ? "Couldn't turn memories on" : "Couldn't turn memories off", { description: errorText(err), action: { label: "Try again", onClick: () => void turn(on) } });
    } finally {
      setBusy(false);
    }
  }

  const group = data?.groups.find((g) => g.year === open) ?? null;
  const day = data ? dayAndMonth(data.date) : "this day";

  return (
    <div>
      <PageHeader
        title="Memories"
        description={
          !data ? (
            !error && (
              <span className="flex h-[22px] items-center">
                <Skeleton className="h-3.5 w-80 max-w-full" />
              </span>
            )
          ) : data.off ? (
            "Memories are off for you."
          ) : (
            `Photos and videos taken on ${day} in earlier years.`
          )
        }
        actions={
          data && !data.off && data.groups.length > 0 && group ? (
            <Button variant="primary" icon="play" onClick={() => play(group)} aria-label={`Play memory, ${memoryTitle(group)}`}>
              Play memory
            </Button>
          ) : undefined
        }
      />

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load your memories"
          className="mt-5"
          action={
            <Button size="sm" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void load().finally(() => setRetrying(false)))}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!data && !error && <MemoryCardsSkeleton label="Loading memories" />}

      {data?.off && (
        <EmptyState
          pose="sleeping"
          drawKey="memories-off"
          className="mt-5"
          title="Memories are off"
          description="Drey won't gather photos from this day in earlier years for you, here or on the Photos page. Your photos stay just where they are."
          actions={
            <Button size="sm" variant="primary" icon="sparkle" loading={busy} onClick={() => void turn(true)}>
              Turn memories on
            </Button>
          }
        />
      )}

      {data && !data.off && !data.groups.length && (
        <EmptyState
          pose="thinking"
          drawKey="memories"
          className="mt-5"
          title={data.hidden ? "You hid today's memories" : "No memories today"}
          description={
            data.hidden
              ? "They stay hidden whenever this day comes round. Bring them back any time."
              : `When you have photos taken on ${day} in an earlier year, they show up here. Photos use the date the camera saved, or the last change when there isn't one.`
          }
          actions={
            data.hidden ? (
              <Button size="sm" icon="eye" loading={busy} onClick={() => void showHidden()}>
                Show hidden memories
              </Button>
            ) : (
              <Button size="sm" icon="photos" href="/photos">
                Open Photos
              </Button>
            )
          }
        />
      )}

      {data && !data.off && data.groups.length > 0 && (
        <>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.groups.map((g) => {
              const on = g.year === open;
              const title = memoryTitle(g);
              return (
                <li
                  key={g.year}
                  id={`y${g.year}`}
                  className={cn(
                    "relative overflow-hidden rounded-lg border bg-surface transition-colors duration-(--duration-quick) ease-drey motion-safe:animate-rise-in",
                    on ? "border-link" : "border-line",
                  )}
                >
                  <button type="button" onClick={() => pick(g.year)} aria-pressed={on} aria-controls="memory-photos" className="block w-full text-left hover:bg-sunken">
                    <span
                      className="block"
                      ref={(el) => {
                        if (el) covers.current.set(g.year, el);
                        else covers.current.delete(g.year);
                      }}
                    >
                      <MemoryCover group={g} className="block h-[240px] w-full max-sm:h-[200px]" />
                    </span>
                    <span className="block p-4 pr-14">
                      <span className="block font-hand text-[24px] leading-[1.15] font-bold text-ink">{title}</span>
                      <span className="mt-1 block text-small text-muted">{memoryNote(data.date, g)}</span>
                    </span>
                  </button>
                  <Button size="sm" icon="play" onClick={() => play(g)} className="absolute top-[192px] left-3 max-sm:top-[152px] shadow-sm" aria-label={`Play ${title}`}>
                    Play
                  </Button>
                  <div className="absolute right-2 bottom-3">
                    <Menu
                      align="end"
                      trigger={<IconButton icon="more" label={`More options for ${title}`} variant="ghost" />}
                      items={[
                        { label: "Hide this memory", icon: "eye-off", onSelect: () => hide(g, true), waits: true },
                        { label: "Turn off memories", icon: "pause", onSelect: () => turn(false), waits: true },
                      ]}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="mt-4 text-small text-muted">
            Memories are made on your server from the dates saved in your photos. Hide any memory, or hide a place in <Link href="/places">Places</Link> to keep its photos out.
            {data.hidden ? (
              <>
                {" "}
                {data.hidden === 1 ? "1 memory from today is hidden." : `${data.hidden.toLocaleString("en-GB")} memories from today are hidden.`}{" "}
                <button type="button" className="hit-area font-semibold text-link underline underline-offset-3 disabled:opacity-60" disabled={busy} aria-busy={busy || undefined} onClick={() => void showHidden()}>
                  Show {data.hidden === 1 ? "it" : "them"} again
                </button>
              </>
            ) : null}
          </p>

          {group && (
            <section ref={photosRef} id="memory-photos" tabIndex={-1} aria-labelledby="memory-photos-title" className="mt-8 scroll-mt-[calc(var(--topbar-height)+16px)] outline-none">
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="memory-photos-title" className="text-h2 text-ink">
                  {memoryTitle(group)}
                </h2>
                <span className="text-body text-muted">{memoryNote(data.date, group)}</span>
              </div>
              <div className={GRID} onClickCapture={rememberOpened("memories", "Memories", () => group.items, () => (group.count > group.items.length ? null : undefined))}>
                {group.items.map((i) => (
                  <PhotoTile key={i.bucketId + i.key} item={i} from="memories" />
                ))}
              </div>
              {group.count > group.items.length && (
                <p className="mt-3 text-small text-muted">
                  Showing {group.items.length.toLocaleString("en-GB")} of {group.count.toLocaleString("en-GB")}.{" "}
                  <Link href={`/photos/search?from=${group.year}${data.date.slice(4)}&to=${group.year}${data.date.slice(4)}`}>See them all in photo search</Link>
                </p>
              )}
            </section>
          )}
        </>
      )}

      {playing && data && <MemorySlideshow title={memoryTitle(playing)} items={playing.items} onClose={() => setPlaying(null)} />}
    </div>
  );
}
