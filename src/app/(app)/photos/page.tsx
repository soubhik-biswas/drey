"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { monthLabel, WALL_CLOCK } from "@/client/format";
import { Banner, Button, Chip, EmptyState, Icon, PageHeader, Select, Skeleton } from "@/components/ui";
import { PhotoTile, type PhotoItem } from "@/components/photos/PhotoTile";
import { TagDot, useTagMap } from "@/components/tags/TagParts";
import { PhotoSelectBar, usePhotoSelection } from "@/components/photos/PhotoSelection";

type Item = PhotoItem;
type Resp = { items: Item[]; next: number | null; counts: { all: number; image: number; video: number }; years: number[]; tagCounts?: { id: number; count: number }[] };

const GRID = "grid grid-cols-4 gap-0.5 sm:grid-cols-6 sm:gap-1 md:grid-cols-8 xl:grid-cols-10";

export default function PhotosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<Omit<Resp, "items" | "next"> | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const [bucket, setBucket] = useState("");
  const [tag, setTag] = useState("");
  const [tagCounts, setTagCounts] = useState<{ id: number; count: number }[]>([]);
  const tagMap = useTagMap();
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [more, setMore] = useState(false);
  const req = useRef(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const focusFrom = useRef<number | null>(null);
  const sel = usePhotoSelection();

  useEffect(() => {
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
  }, []);

  async function load(before?: number, replace = !before) {
    const id = ++req.current;
    setLoading(true);
    setError("");
    setMore(!replace);
    if (!replace) setStatus("Loading older photos");
    try {
      const q = new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(kind ? { kind } : {}), ...(bucket ? { bucket } : {}), ...(tag ? { tag } : {}) });
      const r = await api<Resp>(`/photos?${q}`);
      if (id !== req.current) return;
      const keepFocus = !replace && !r.next && document.activeElement === moreRef.current;
      focusFrom.current = keepFocus && r.items.length ? items.length : null;
      setItems((prev) => (replace ? r.items : [...prev, ...r.items]));
      setNext(r.next);
      setMeta({ counts: r.counts, years: r.years });
      setTagCounts(r.tagCounts ?? []);
      setStatus(replace ? "" : r.next ? `Showing ${(items.length + r.items.length).toLocaleString()} photos and videos` : "All photos and videos loaded");
    } catch (err) {
      if (id !== req.current) return;
      setError(errorText(err));
      setStatus("");
    } finally {
      if (id === req.current) setLoading(false);
    }
  }

  useEffect(() => {
    const from = focusFrom.current;
    if (from === null) return;
    focusFrom.current = null;
    gridRef.current?.querySelectorAll<HTMLElement>("a")[from]?.focus();
  }, [items]);

  useEffect(() => {
    setYear(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, bucket, tag]);

  function jump(y: number) {
    setYear(y);
    void load(Date.UTC(y + 1, 0, 1), true);
  }

  const groups = useMemo(() => {
    const out: { id: string; label: string; list: Item[] }[] = [];
    for (const i of items) {
      const t = new Date(i.at);
      const id = `${t.getUTCFullYear()}-${t.getUTCMonth()}`;
      let g = out[out.length - 1];
      if (!g || g.id !== id) out.push((g = { id, label: monthLabel(i.at, WALL_CLOCK), list: [] }));
      g.list.push(i);
    }
    return out;
  }, [items]);
  const missingThumbs = useMemo(() => items.some((i) => !i.thumb), [items]);

  const count = (n: number | undefined) => (n === undefined ? "…" : n.toLocaleString());
  const kinds = [
    { value: "", label: "All", n: meta?.counts.all },
    { value: "image", label: "Photos", n: meta?.counts.image },
    { value: "video", label: "Videos", n: meta?.counts.video },
  ];
  const years = meta && meta.years.length > 1 ? meta.years : [];
  const currentYear = year ?? years[0];
  const filtered = Boolean(kind || bucket || tag);
  const tagChips = tagCounts.map((c) => ({ ...c, tag: tagMap.get(c.id) })).filter((c) => c.tag);

  return (
    <div className="relative">
      <PageHeader
        title="Photos"
        description="Photos and videos from all your storage, by date taken (or last change when the file has no date). It's a view: each file stays in its own folder."
        actions={
          <>
            {items.length > 0 && (
              <Button icon={sel.selecting ? "close" : "check"} aria-pressed={sel.selecting} onClick={sel.selecting ? sel.stop : sel.start}>
                {sel.selecting ? "Done selecting" : "Select"}
              </Button>
            )}
            <Button icon="sparkle" href="/memories">
              Memories
            </Button>
            <Button icon="search" href="/photos/search">
              Search photos
            </Button>
          </>
        }
      />

      <div className="mt-5 mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Show" className="flex flex-wrap items-center gap-2">
          {kinds.map((k) => (
            <Chip key={k.value} selected={kind === k.value} onClick={() => setKind(k.value)}>
              {k.label}
              <span className="text-muted tnum" aria-hidden={k.n === undefined}>
                {count(k.n)}
              </span>
            </Chip>
          ))}
        </div>
        <span className="flex-1" />
        {buckets.length > 1 && (
          <Select
            size="sm"
            aria-label="From"
            value={bucket}
            onChange={(e) => {
              const next = e.target.value;
              const picked = tag ? tagMap.get(Number(tag)) : undefined;
              // A tag lives in one storage, so it can't stay picked when another storage is chosen.
              if (next && picked && String(picked.bucketId) !== next) setTag("");
              setBucket(next);
            }}
          >
            <option value="">All storage</option>
            {buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
        {years.length > 0 && (
          <Select
            size="sm"
            aria-label="Jump to year"
            className="lg:hidden"
            value={currentYear !== undefined ? String(currentYear) : ""}
            onChange={(e) => jump(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        )}
      </div>

      {tagChips.length > 0 && (
        <div role="group" aria-label="Tags" className="-mx-1 mb-3 flex items-center gap-2 overflow-x-auto px-1 py-1 md:flex-wrap md:overflow-visible">
          <span className="shrink-0 text-label tracking-[0.06em] text-muted uppercase">Tags</span>
          {tagChips.map((c) => {
            const on = tag === String(c.id);
            return (
              <Chip key={c.id} selected={on} onClick={() => setTag(on ? "" : String(c.id))} className="shrink-0">
                <TagDot colour={c.tag!.colour} />
                <span className="max-w-40 ellipsis">{c.tag!.name}</span>
                <span className="text-muted tnum">{c.count.toLocaleString()}</span>
              </Chip>
            );
          })}
        </div>
      )}

      {missingThumbs && !error && <p className="mb-4 text-small text-muted">Tiles with an icon don’t have a thumbnail. Open one to see the file.</p>}

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load your photos"
          className="mb-4"
          action={
            <Button
              size="sm"
              icon="refresh"
              onClick={() => {
                setError("");
                setYear(null);
                void load();
              }}
            >
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      <div className={years.length ? "lg:pr-16" : undefined}>
        {loading && !items.length && !error && (
          <div role="status">
            <span className="sr-only">Loading photos</span>
            <Skeleton className="mt-1.5 mb-2 h-5 w-40" />
            <div className={GRID}>
              {Array.from({ length: 30 }, (_, n) => (
                <span key={n} aria-hidden="true" className="block aspect-square rounded-xs bg-sunken" />
              ))}
            </div>
          </div>
        )}

        {!loading && !items.length && !error && (
          <EmptyState
            pose="searching"
            drawKey="photos"
            className="mt-4"
            title={filtered ? "Nothing matches" : "No photos or videos yet"}
            description={
              filtered
                ? "Nothing here fits these filters. Show everything to see all your photos and videos."
                : "Photos and videos you add to any folder show up here, sorted by the day they were taken."
            }
            actions={
              filtered ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setKind("");
                    setBucket("");
                    setTag("");
                  }}
                >
                  Show everything
                </Button>
              ) : (
                <Button size="sm" icon="upload" href="/backup">
                  Back up your phone
                </Button>
              )
            }
          />
        )}

        <div ref={gridRef}>
          {groups.map((g, n) => {
            const partial = n === groups.length - 1 && next !== null;
            return (
              <section key={g.id} aria-label={g.label} className={n ? "mt-5" : "mt-1.5"}>
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="text-h3 text-ink">
                    {g.label}
                    {!partial && <span className="text-body font-normal text-muted"> · {g.list.length.toLocaleString()}</span>}
                  </h2>
                  {sel.selecting && (
                    <Button size="sm" variant="ghost" onClick={() => sel.pickAll(g.list, !g.list.every(sel.isPicked))}>
                      {g.list.every(sel.isPicked) ? "Clear" : "Select all"}
                      <span className="sr-only"> in {g.label}</span>
                    </Button>
                  )}
                </div>
                <div className={GRID}>
                  {g.list.map((i) => (
                    <PhotoTile key={i.bucketId + i.key} item={i} tags={tagMap} selecting={sel.selecting} selected={sel.selecting && sel.isPicked(i)} onToggle={sel.toggle} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <p role="status" className="sr-only">
          {status}
        </p>
        {next !== null && items.length > 0 && (
          <div className="mt-6 flex justify-center">
            <Button
              ref={moreRef}
              type="button"
              icon={loading && more ? undefined : "chev-d"}
              aria-disabled={loading || undefined}
              aria-busy={(loading && more) || undefined}
              onClick={() => !loading && load(next)}
            >
              {loading && more && <Icon name="loading" size={16} className="motion-safe:animate-spin" />}
              {loading && more ? "Loading older photos" : "Show older"}
            </Button>
          </div>
        )}
      </div>

      {sel.selecting && <PhotoSelectBar picked={sel.picked} onStop={sel.stop} />}

      {years.length > 0 && (
        <nav aria-label="Jump to year" className="absolute top-0 right-0 bottom-0 hidden lg:block">
          <ul className="sticky top-[calc(var(--topbar-height)+24px)] mt-[112px] flex flex-col items-end gap-1">
            {years.map((y) => {
              const on = y === currentYear;
              return (
                <li key={y}>
                  <button
                    type="button"
                    onClick={() => jump(y)}
                    aria-current={on ? "true" : undefined}
                    className={
                      "hit-area rounded-sm px-2 py-1 text-label tnum transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken hover:text-ink " +
                      (on ? "text-ink" : "text-muted")
                    }
                  >
                    {y}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
