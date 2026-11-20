"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { monthLabel } from "@/client/format";
import { Banner, Button, Chip, EmptyState, PageHeader, Select, Skeleton, Spinner } from "@/components/ui";
import { PhotoTile, type PhotoItem } from "@/components/photos/PhotoTile";

type Item = PhotoItem;
type Resp = { items: Item[]; next: number | null; counts: { all: number; image: number; video: number }; years: number[] };

const GRID = "grid grid-cols-4 gap-0.5 sm:grid-cols-6 sm:gap-1 md:grid-cols-8 xl:grid-cols-10";

export default function PhotosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<Omit<Resp, "items" | "next"> | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const [bucket, setBucket] = useState("");
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState<number | null>(null);

  useEffect(() => {
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
  }, []);

  async function load(before?: number, replace = !before) {
    setLoading(true);
    try {
      const q = new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(kind ? { kind } : {}), ...(bucket ? { bucket } : {}) });
      const r = await api<Resp>(`/photos?${q}`);
      setItems((prev) => (replace ? r.items : [...prev, ...r.items]));
      setNext(r.next);
      setMeta({ counts: r.counts, years: r.years });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setYear(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, bucket]);

  function jump(y: number) {
    setYear(y);
    void load(new Date(y + 1, 0, 1).getTime(), true);
  }

  const groups = new Map<string, Item[]>();
  for (const i of items) {
    const m = monthLabel(i.at);
    groups.set(m, [...(groups.get(m) ?? []), i]);
  }

  const count = (n: number | undefined) => (n === undefined ? "…" : n.toLocaleString());
  const kinds = [
    { value: "", label: "All", n: meta?.counts.all },
    { value: "image", label: "Photos", n: meta?.counts.image },
    { value: "video", label: "Videos", n: meta?.counts.video },
  ];
  const years = meta && meta.years.length > 1 ? meta.years : [];
  const currentYear = year ?? years[0];
  const filtered = Boolean(kind || bucket);

  return (
    <div className="relative">
      <PageHeader
        title="Photos"
        description="Photos and videos from all your storage, by date taken (or last change when the file has no date). It's a view: each file stays in its own folder."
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
          <Select size="sm" aria-label="From" value={bucket} onChange={(e) => setBucket(e.target.value)}>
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

      <p className="mb-2 text-small text-muted">Grey squares are thumbnails still being made.</p>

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
          <div role="status" aria-label="Loading photos">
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

        {[...groups].map(([month, list], n) => (
          <section key={month} aria-label={month} className={n ? "mt-5" : "mt-1.5"}>
            <h2 className="mb-2 text-h3 text-ink">
              {month} <span className="text-body font-normal text-muted">· {list.length.toLocaleString()}</span>
            </h2>
            <div className={GRID}>
              {list.map((i) => (
                <PhotoTile key={i.bucketId + i.key} item={i} />
              ))}
            </div>
          </section>
        ))}

        {loading && items.length > 0 && (
          <p role="status" className="mt-6 flex items-center justify-center gap-2 text-small text-muted">
            <Spinner size={16} />
            Loading photos…
          </p>
        )}
        {next && !loading && (
          <div className="mt-6 flex justify-center">
            <Button icon="chev-d" onClick={() => load(next)}>
              Show older
            </Button>
          </div>
        )}
      </div>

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
