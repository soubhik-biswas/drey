"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { PhotoTile } from "@/components/photos/PhotoTile";
import { MemoryCover, dayAndMonth, memoryNote, memoryTitle, type MemoriesResp } from "@/components/photos/Memories";

const GRID = "grid grid-cols-3 gap-0.5 sm:grid-cols-5 sm:gap-1 md:grid-cols-6 xl:grid-cols-8";

export default function MemoriesPage() {
  const [data, setData] = useState<MemoriesResp | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const photosRef = useRef<HTMLElement>(null);

  async function load() {
    setError("");
    try {
      const r = await api<MemoriesResp>("/memories");
      setData(r);
      const fromHash = Number(location.hash.replace("#y", ""));
      setOpen(r.groups.some((g) => g.year === fromHash) ? fromHash : (r.groups[0]?.year ?? null));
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
    photosRef.current?.scrollIntoView({ block: "start" });
  }

  const group = data?.groups.find((g) => g.year === open) ?? null;

  return (
    <div>
      <PageHeader title="Memories" description={data ? `Photos and videos taken on ${dayAndMonth(data.date)} in earlier years.` : "Photos and videos taken on this day in earlier years."} />

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load your memories"
          className="mt-5"
          action={
            <Button size="sm" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!data && !error && (
        <div role="status" aria-label="Loading memories" className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <div key={n} className="overflow-hidden rounded-lg border border-line bg-surface">
              <Skeleton className="h-[200px] w-full rounded-none" />
              <div className="p-4">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="mt-2 h-3 w-56" />
              </div>
            </div>
          ))}
        </div>
      )}

      {data && !data.groups.length && (
        <EmptyState
          pose="thinking"
          drawKey="memories"
          className="mt-5"
          title="No memories today"
          description={`When you have photos taken on ${dayAndMonth(data.date)} in an earlier year, they show up here. Photos use the date the camera saved, or the last change when there isn't one.`}
          actions={
            <Button size="sm" icon="photos" href="/photos">
              Open Photos
            </Button>
          }
        />
      )}

      {data && data.groups.length > 0 && (
        <>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.groups.map((g) => {
              const on = g.year === open;
              return (
                <li key={g.year} id={`y${g.year}`} className="motion-safe:animate-rise-in">
                  <button
                    type="button"
                    onClick={() => pick(g.year)}
                    aria-pressed={on}
                    aria-controls="memory-photos"
                    className={
                      "block w-full overflow-hidden rounded-lg border bg-surface text-left transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken " +
                      (on ? "border-link" : "border-line")
                    }
                  >
                    <MemoryCover group={g} className="block h-[200px] w-full max-sm:h-[160px]" />
                    <span className="block p-4">
                      <span className="block text-h3 text-ink">{memoryTitle(g)}</span>
                      <span className="mt-1 block text-small text-muted">{memoryNote(data.date, g)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {group && (
            <section ref={photosRef} id="memory-photos" tabIndex={-1} aria-labelledby="memory-photos-title" className="mt-8 scroll-mt-[calc(var(--topbar-height)+16px)] outline-none">
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="memory-photos-title" className="text-h2 text-ink">
                  {memoryTitle(group)}
                </h2>
                <span className="text-body text-muted">{memoryNote(data.date, group)}</span>
              </div>
              <div className={GRID}>
                {group.items.map((i) => (
                  <PhotoTile key={i.bucketId + i.key} item={i} />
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
    </div>
  );
}
