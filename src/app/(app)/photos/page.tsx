"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatStorageRead, monthLabel, timeLeft, WALL_CLOCK } from "@/client/format";
import { Banner, Button, Chip, EmptyState, Leave, PageHeader, Select, Spinner, useEdgeFade } from "@/components/ui";
import { PHOTO_GRID as GRID, PhotoGridSkeleton } from "./loading";
import { PhotoTile, type PhotoItem } from "@/components/photos/PhotoTile";
import { rememberOpened } from "@/client/opened-list";
import { TagDot, useTagMap } from "@/components/tags/TagParts";
import { PhotoSelectBar, usePhotoSelection } from "@/components/photos/PhotoSelection";

type Item = PhotoItem;
type Previews = { waiting: number; total: number };
type Resp = {
  items: Item[];
  next: number | null;
  counts: { all: number; image: number; video: number };
  years: number[];
  tagCounts?: { id: number; count: number }[];
  sorting: { count: number; items: Item[] };
  previews: Previews;
  checkedAt: number | null;
  checking: boolean;
  canCheck: boolean;
};
type Progress = { sorting: number; previews: Previews; checkedAt: number | null; checking: boolean };

const POLL_MS = 8000;

export default function PhotosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<Pick<Resp, "counts" | "years"> | null>(null);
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
  const [sorting, setSorting] = useState<Resp["sorting"]>({ count: 0, items: [] });
  const [previews, setPreviews] = useState<Previews>({ waiting: 0, total: 0 });
  const [left, setLeft] = useState<string | null>(null);
  const [stale, setStale] = useState<"" | "moved" | "new">("");
  const [checked, setChecked] = useState<{ at: number | null; checking: boolean; can: boolean }>({ at: null, checking: false, can: false });
  const sortStart = useRef<{ n: number; at: number } | null>(null);
  const req = useRef(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const focusFrom = useRef<number | null>(null);
  const sel = usePhotoSelection();

  useEffect(() => {
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
  }, []);

  const filters = { ...(kind ? { kind } : {}), ...(bucket ? { bucket } : {}), ...(tag ? { tag } : {}) };

  async function load(before?: number, replace = !before, quiet = false) {
    const id = ++req.current;
    // An error stays up while a new try runs, so Try again doesn't flash a placeholder.
    if (!quiet) {
      setLoading(true);
      setMore(!replace);
    }
    if (!replace) setStatus("Loading older photos");
    try {
      const q = new URLSearchParams({ sorted: "1", ...(before ? { before: String(before) } : {}), ...filters });
      const r = await api<Resp>(`/photos?${q}`);
      if (id !== req.current) return;
      setError("");
      if (!before) {
        setSorting(r.sorting);
        setStale("");
        if (!r.sorting.count) sortStart.current = null;
        else sortStart.current ??= { n: r.sorting.count, at: Date.now() };
        if (!r.sorting.count) setLeft(null);
      }
      setPreviews(r.previews);
      setChecked({ at: r.checkedAt, checking: r.checking, can: r.canCheck });
      const keepFocus = !replace && !r.next && document.activeElement === moreRef.current;
      focusFrom.current = keepFocus && r.items.length ? items.length : null;
      setItems((prev) => (replace ? r.items : [...prev, ...r.items]));
      setNext(r.next);
      setMeta({ counts: r.counts, years: r.years });
      setTagCounts(r.tagCounts ?? []);
      setStatus(replace ? "" : r.next ? `Showing ${(items.length + r.items.length).toLocaleString("en-GB")} photos and videos` : "All photos and videos loaded");
    } catch (err) {
      if (id !== req.current || quiet) return;
      setError(errorText(err));
      setStatus("");
    } finally {
      if (id === req.current) setLoading(false);
    }
  }

  const working = sorting.count > 0 || previews.waiting > 0 || checked.checking;

  async function checkNow() {
    setChecked((c) => ({ ...c, checking: true }));
    const ids = bucket ? [Number(bucket)] : buckets.map((b) => b.id);
    await Promise.all(ids.map((id) => api(`/buckets/${id}/scan`, { body: {} }).catch(() => null)));
  }
  const firstPageOnly = items.length <= 300;

  useEffect(() => {
    if (!working || loading) return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const p = await api<Progress>(`/photos/progress?${new URLSearchParams(filters)}`);
        const grew = p.previews.total !== previews.total;
        const changed = grew || p.sorting !== sorting.count || p.previews.waiting !== previews.waiting;
        if (sortStart.current) setLeft(timeLeft(sortStart.current, { n: p.sorting, at: Date.now() }));
        setChecked((c) => ({ ...c, at: p.checkedAt, checking: p.checking }));
        if (!changed) return;
        if (firstPageOnly) void load(undefined, true, true);
        else {
          setSorting((s) => ({ ...s, count: p.sorting }));
          setPreviews(p.previews);
          setStale(grew ? "new" : "moved");
        }
      } catch {}
    }, POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working, loading, sorting.count, previews.waiting, previews.total, firstPageOnly, kind, bucket, tag]);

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
    // Pages can overlap by a few hours at their edges, so months are merged and ordered here.
    const months = new Map<number, { id: string; label: string; list: Item[] }>();
    for (const i of items) {
      const t = new Date(i.at);
      const month = t.getUTCFullYear() * 12 + t.getUTCMonth();
      let g = months.get(month);
      if (!g) months.set(month, (g = { id: String(month), label: monthLabel(i.at, WALL_CLOCK), list: [] }));
      g.list.push(i);
    }
    const out = [...months].sort((a, b) => b[0] - a[0]).map(([, g]) => g);
    for (const g of out) g.list.sort((a, b) => b.at - a.at);
    return out;
  }, [items]);
  const missingThumbs = useMemo(() => items.some((i) => !i.thumb), [items]);
  const noteOpened = rememberOpened(
    "photos",
    "Photos",
    () => [...sorting.items, ...groups.flatMap((g) => g.list)],
    () => (next === null && sorting.count === sorting.items.length ? undefined : null),
  );

  const count = (n: number | undefined) => (n === undefined ? "…" : n.toLocaleString("en-GB"));
  const kinds = [
    { value: "", label: "All", n: meta?.counts.all },
    { value: "image", label: "Photos", n: meta?.counts.image },
    { value: "video", label: "Videos", n: meta?.counts.video },
  ];
  const years = meta && meta.years.length > 1 ? meta.years : [];
  const currentYear = year ?? years[0];
  const filtered = Boolean(kind || bucket || tag);
  const tagChips = tagCounts.map((c) => ({ ...c, tag: tagMap.get(c.id) })).filter((c) => c.tag);
  const tagRow = useEdgeFade<HTMLDivElement>({ key: tagChips.length });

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
        <div ref={tagRow.ref} style={tagRow.style} role="group" aria-label="Tags" className="-mx-1 mb-3 flex items-center gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
          <span className="shrink-0 text-label tracking-[0.06em] text-muted uppercase">Tags</span>
          {tagChips.map((c) => {
            const on = tag === String(c.id);
            return (
              <Chip key={c.id} selected={on} onClick={() => setTag(on ? "" : String(c.id))} className="shrink-0">
                <TagDot colour={c.tag!.colour} />
                <span className="max-w-40 ellipsis">{c.tag!.name}</span>
                <span className="text-muted tnum">{c.count.toLocaleString("en-GB")}</span>
              </Chip>
            );
          })}
        </div>
      )}

      {!error && meta && (
        <p className="mb-2 flex min-h-8 flex-wrap items-center gap-x-1 text-small text-muted">
          <span>{checked.checking ? "Reading your whole storage for new files" : checked.at ? formatStorageRead(checked.at) : "Storage not read yet"}</span>
          {checked.can && !checked.checking && (
            <Button size="sm" variant="ghost" icon="refresh" onClick={() => void checkNow()}>
              Check now
            </Button>
          )}
        </p>
      )}

      {!error && previews.waiting > 0 ? (
        <p className="mb-4 text-small text-muted">
          Making previews: <span className="tnum">{(previews.total - previews.waiting).toLocaleString("en-GB")}</span> of <span className="tnum">{previews.total.toLocaleString("en-GB")}</span> done. Tiles fill in by
          themselves.
        </p>
      ) : (
        missingThumbs && !error && <p className="mb-4 text-small text-muted">Tiles with an icon can’t be previewed here. Open one to see the file.</p>
      )}

      {stale && (
        <Banner
          tone="info"
          title={stale === "new" ? "New files found" : "Photos have moved to their dates"}
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={() => (setYear(null), void load())}>
              Refresh
            </Button>
          }
        >
          {stale === "new" ? "Refresh to see them." : "Refresh to see them in place."}
        </Banner>
      )}

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load your photos"
          className="mb-4"
          action={
            <Button
              size="sm"
              icon="refresh"
              loading={loading}
              onClick={() => {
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
        {loading && !items.length && !sorting.count && !error && <PhotoGridSkeleton label="Loading photos" />}

        {!loading && !items.length && !sorting.count && !error && (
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

        {sorting.count > 0 && (
          <section aria-label="Being sorted" className="mt-1.5 mb-5">
            <h2 className="text-h3 text-ink">
              Being sorted<span className="text-body font-normal text-muted"> · {sorting.count.toLocaleString("en-GB")}</span>
            </h2>
            <p className="mt-1 mb-2 text-small text-muted">
              Drey is reading when each of these was taken. They move to their month by themselves{left ? `. ${left}.` : "."}
            </p>
            <div className={GRID} onClickCapture={noteOpened}>
              {sorting.items.map((i) => (
                <PhotoTile key={i.bucketId + i.key} item={i} tags={tagMap} selecting={sel.selecting} selected={sel.selecting && sel.isPicked(i)} onToggle={sel.toggle} undated from="photos" />
              ))}
            </div>
            {sorting.count > sorting.items.length && (
              <p className="mt-2 text-small text-muted">and {(sorting.count - sorting.items.length).toLocaleString("en-GB")} more</p>
            )}
          </section>
        )}

        <div ref={gridRef} aria-busy={(loading && !more && items.length > 0) || undefined} className="busy-dim" onClickCapture={noteOpened}>
          {groups.map((g, n) => {
            const partial = n === groups.length - 1 && next !== null;
            return (
              <section key={g.id} aria-label={g.label} className={n ? "mt-5" : "mt-1.5"}>
                <div className="mb-2 flex items-center gap-3">
                  <h2 className="text-h3 text-ink">
                    {g.label}
                    {!partial && <span className="text-body font-normal text-muted"> · {g.list.length.toLocaleString("en-GB")}</span>}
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
                    <PhotoTile key={i.bucketId + i.key} item={i} tags={tagMap} selecting={sel.selecting} selected={sel.selecting && sel.isPicked(i)} onToggle={sel.toggle} from="photos" />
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
              {loading && more && <Spinner size={16} />}
              {loading && more ? "Loading older photos" : "Show older"}
            </Button>
          </div>
        )}
      </div>

      <Leave show={sel.selecting}>
        <PhotoSelectBar picked={sel.picked} onStop={sel.stop} />
      </Leave>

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
