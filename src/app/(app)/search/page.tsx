"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, errorText } from "@/client/api";
import { useSaidOnce } from "@/client/said-once";
import { KEYS } from "@/client/shortcuts";
import { Banner, Button, EmptyState, Icon, IconButton, Kbd, PageHeader, SkeletonRows, Spinner, useEdgeFade } from "@/components/ui";
import { useShortcutLabel } from "@/components/shell/palette-store";
import { rememberOpened } from "@/client/opened-list";
import { ContentResults, FilterMenu, NameResults, PhotoResults, SectionLabel, hasPhotoTile, type FilterOption, type Hit } from "@/components/search/SearchParts";
import { INSIDE_FILES, resultCount, searchStatus } from "@/components/search/words";
import { useTagMap } from "@/components/tags/TagParts";

const TYPE_OPTIONS: FilterOption[] = [
  { value: "image", label: "Photos", icon: "image" },
  { value: "video", label: "Videos", icon: "video" },
  { value: "audio", label: "Audio", icon: "audio" },
  { value: "pdf", label: "PDFs", icon: "pdf" },
  { value: "text", label: "Text and code", icon: "code" },
  { value: "document", label: "Documents", icon: "doc" },
  { value: "archive", label: "Zip files", icon: "files" },
];

const WHEN_OPTIONS: FilterOption[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "year", label: "This year" },
];

const SHARED_OPTIONS: FilterOption[] = [
  { value: "yes", label: "Shared", icon: "shared" },
  { value: "no", label: "Not shared", icon: "locked" },
];

export default function SearchPage() {
  const shortcut = useShortcutLabel();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [since, setSince] = useState("");
  const [shared, setShared] = useState("");
  const [bucket, setBucket] = useState("");
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const filters = useEdgeFade<HTMLDivElement>({ key: buckets.length });
  const [isOwner, setIsOwner] = useState(false);
  const [contentSearch, setContentSearch] = useState<boolean | null>(null);
  const [result, setResult] = useState<{ hits: Hit[]; stats?: { names?: number; docs?: number; ms?: number } } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [answered, setAnswered] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const tagMap = useTagMap();

  useEffect(() => {
    const initial = new URLSearchParams(location.search).get("q");
    if (initial) setQ(initial);
    setReady(true);
    input.current?.focus();
    api("/state").then(
      (s) => setIsOwner(s.me?.role === "owner"),
      () => setIsOwner(false),
    );
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === KEYS.palette) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!isOwner) return;
    let live = true;
    api<{ settings: { addons: { search: boolean } } }>("/settings").then(
      (r) => {
        if (live) setContentSearch(!!r.settings.addons.search);
      },
      () => {
        if (live) setContentSearch(null);
      },
    );
    return () => {
      live = false;
    };
  }, [isOwner]);

  const wanted = new URLSearchParams({ q, ...(kind ? { kind } : {}), ...(since ? { since } : {}), ...(shared ? { shared } : {}), ...(bucket ? { bucket } : {}) }).toString();

  useEffect(() => {
    if (!q.trim()) return (setResult(null), setLoading(false), setError(""));
    let live = true;
    const t = setTimeout(() => {
      setLoading(true);
      api(`/search?${wanted}`)
        .then(
          (r) => {
            if (!live) return;
            setResult(r);
            setAnswered(wanted);
            setError("");
          },
          (e) => {
            if (live) setError(errorText(e));
          },
        )
        .finally(() => {
          if (live) setLoading(false);
        });
      history.replaceState(null, "", `/search?q=${encodeURIComponent(q)}`);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, wanted, attempt]);

  const nameHits = result?.hits.filter((h) => h.match === "name") ?? [];
  const photos = nameHits.filter(hasPhotoTile);
  const names = nameHits.filter((h) => !hasPhotoTile(h));
  const inside = result?.hits.filter((h) => h.match === "content") ?? [];
  // The viewer walks the results in the order they are shown: pictures, then names, then matches inside files.
  const noteOpened = rememberOpened("search", "Search", () => [...photos, ...names, ...inside].filter((h) => !h.folder).map((h) => ({ ...h, thumb: !!h.thumb })));
  const filtered = !!(kind || since || shared || bucket);
  const clearFilters = () => (setKind(""), setSince(""), setShared(""), setBucket(""));
  const hasQuery = !!q.trim();
  const count = result?.hits.length ?? 0;
  // An answer to an earlier query or filter never stands in as "nothing matches" for the new one.
  const current = answered === wanted;
  const status = useSaidOnce(searchStatus({ q, failed: !!error, searching: loading || !result, count }));

  return (
    <div className="flex w-full min-w-0 flex-col">
      <PageHeader title="Search" />

      <div
        className={
          "mb-3 flex h-12 items-center gap-3 rounded-[12px] border border-line-strong bg-surface px-4 text-muted transition-[border-color] duration-(--duration-quick) ease-drey focus-within:border-focus focus-within:text-ink focus-within:focus-ring"
        }
      >
        <Icon name="search" size={18} />
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search names, folders and words inside files"
          aria-label="Search"
          className="h-full min-h-0 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-body-lg text-ink outline-none placeholder:text-muted focus-visible:shadow-none [&::-webkit-search-cancel-button]:appearance-none"
        />
        {loading && <Spinner size={16} />}
        {q ? (
          <IconButton
            icon="close"
            label="Clear search"
            dense
            tooltip={false}
            onClick={() => {
              setQ("");
              input.current?.focus();
            }}
          />
        ) : (
          !loading && <Kbd className="pointer-coarse:hidden">{shortcut}</Kbd>
        )}
      </div>

      <div ref={filters.ref} style={filters.style} role="group" aria-label="Filters" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
        {buckets.length > 1 && (
          <FilterMenu
            name="Storage"
            icon="drive"
            value={bucket}
            allLabel="All storage"
            options={buckets.map((b) => ({ value: String(b.id), label: b.name }))}
            onChange={setBucket}
          />
        )}
        <FilterMenu name="Type" icon="files" value={kind} allLabel="Any type" options={TYPE_OPTIONS} onChange={setKind} />
        <FilterMenu name="When" icon="calendar" value={since} allLabel="Any time" options={WHEN_OPTIONS} onChange={setSince} />
        {isOwner && <FilterMenu name="Shared" icon="share" value={shared} allLabel="Shared or not" options={SHARED_OPTIONS} onChange={setShared} />}
        {filtered && (
          <Button size="sm" variant="ghost" type="button" onClick={clearFilters} className="shrink-0">
            Clear filters
          </Button>
        )}
      </div>

      {error && (
        <Banner
          tone="bad"
          title="Search didn’t finish"
          className="mb-5"
          action={
            <Button size="sm" type="button" icon="refresh" loading={loading} onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {ready && !hasQuery && (
        <EmptyState
          pose="searching"
          drawKey="search"
          title="What are you looking for?"
          description="Type a file name, a folder, or words from inside your documents."
        />
      )}

      {hasQuery && !error && (!result || (!result.hits.length && !current)) && <SkeletonRows rows={6} label="Searching" />}

      {hasQuery && result && !result.hits.length && current && (
        <EmptyState
          pose="confused"
          drawKey="search-none"
          title={<>Nothing matches “{q}”</>}
          description={filtered ? "Try fewer words, or clear the filters to search everything." : "Try fewer words, or check the spelling."}
          actions={
            filtered ? (
              <Button size="sm" type="button" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}

      {hasQuery && result && result.hits.length > 0 && (
        <div aria-busy={loading || !current || undefined} className="busy-dim" onClickCapture={noteOpened}>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <b className="flex-1 text-body-lg font-semibold text-ink tnum">
              {resultCount(count)}
            </b>
            {typeof result.stats?.names === "number" && typeof result.stats.docs === "number" && (
              <span className="text-small text-muted tnum">
                Searched {result.stats.names.toLocaleString("en-GB")} names and {result.stats.docs.toLocaleString("en-GB")} indexed documents
                {typeof result.stats.ms === "number" ? ` in ${result.stats.ms} ms` : ""}
              </span>
            )}
          </div>

          {photos.length > 0 && (
            <section className="mb-6 motion-safe:animate-rise-in">
              <SectionLabel count={photos.length}>Photos and videos</SectionLabel>
              <PhotoResults hits={photos} tags={tagMap} />
            </section>
          )}

          {names.length > 0 && (
            <section className="mb-6 motion-safe:animate-rise-in">
              <SectionLabel count={names.length}>Names and paths</SectionLabel>
              <NameResults hits={names} q={q} tags={tagMap} />
            </section>
          )}

          {inside.length > 0 && (
            <section className="mb-6 motion-safe:animate-rise-in">
              <SectionLabel count={inside.length}>Inside files</SectionLabel>
              <ContentResults hits={inside} tags={tagMap} />
            </section>
          )}
        </div>
      )}

      {result && isOwner && contentSearch === false && (
        <p className="mt-2 flex items-start gap-2 text-small text-muted">
          <Icon name="info" size={16} className="mt-px shrink-0" />
          <span>
            To search inside files, <Link href={INSIDE_FILES.href}>{INSIDE_FILES.label}</Link>.
          </span>
        </p>
      )}

      <p role="status" className="sr-only">
        {status}
      </p>
    </div>
  );
}
