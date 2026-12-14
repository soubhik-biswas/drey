"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/client/api";
import { formatDay, formatShortDate } from "@/client/format";
import { Banner, Button, Chip, EmptyState, Field, InlinePanel, Input, Leave, PageHeader, Select, toast } from "@/components/ui";
import { PhotoResultsSkeleton, SEARCH_GRID as GRID } from "./loading";
import { PhotoTile, type PhotoItem } from "@/components/photos/PhotoTile";
import { rememberOpened } from "@/client/opened-list";
import { PhotoSelectBar, usePhotoSelection } from "@/components/photos/PhotoSelection";

type Resp = { items: PhotoItem[]; total: number; next: number | null; cameras: string[] };
type Filters = { q: string; kind: string; from: string; to: string; camera: string; bucket: string; folder: string };

const EMPTY: Filters = { q: "", kind: "", from: "", to: "", camera: "", bucket: "", folder: "" };
const KINDS = [
  { value: "", label: "Photos and videos" },
  { value: "image", label: "Photos" },
  { value: "video", label: "Videos" },
];

function readUrl(): Filters {
  const p = new URLSearchParams(location.search);
  const out = { ...EMPTY };
  for (const k of Object.keys(EMPTY) as (keyof Filters)[]) out[k] = p.get(k) ?? "";
  return out;
}

const dayOf = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

const ALBUM_FROM_SEARCH_MAX = 2000;

function albumNameFor(f: Filters): string {
  const words = f.q ? f.q.charAt(0).toUpperCase() + f.q.slice(1) : "";
  const range = f.from && f.to ? (f.from === f.to ? formatShortDate(dayOf(f.from)) : `${formatShortDate(dayOf(f.from))} to ${formatShortDate(dayOf(f.to))}`) : f.from ? `From ${formatShortDate(dayOf(f.from))}` : f.to ? `Until ${formatShortDate(dayOf(f.to))}` : "";
  const folder = f.folder ? f.folder.replace(/\/+$/, "").split("/").pop() ?? "" : "";
  const name = [words, f.camera, folder, range].filter(Boolean).join(" · ");
  return (name || (f.kind === "video" ? "Videos" : "Photos")).slice(0, 120);
}

export default function PhotoSearchPage() {
  const [f, setF] = useState<Filters | null>(null);
  const [typed, setTyped] = useState("");
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [result, setResult] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const req = useRef(0);
  const router = useRouter();
  const sel = usePhotoSelection();
  const [making, setMaking] = useState(false);
  const [albumName, setAlbumName] = useState("");
  const [makeBusy, setMakeBusy] = useState(false);
  const [makeError, setMakeError] = useState("");

  async function makeAlbum(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    setMakeBusy(true);
    setMakeError("");
    try {
      const r = await api<{ album: { id: number; name: string }; added: number; capped: boolean }>("/albums/from-search", { body: { ...f, bucket, name: albumName } });
      toast.ok(`Made ${r.album.name} with ${r.added.toLocaleString("en-GB")} ${r.added === 1 ? "photo" : "photos and videos"}`, {
        description: r.capped ? `An album made from a search takes the first ${ALBUM_FROM_SEARCH_MAX.toLocaleString("en-GB")}.` : undefined,
      });
      router.push(`/albums/${r.album.id}`);
    } catch (err) {
      setMakeError(errorText(err));
      setMakeBusy(false);
    }
  }

  useEffect(() => {
    const initial = readUrl();
    setF(initial);
    setTyped(initial.q);
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then(
      (r) => setBuckets(r.buckets),
      () => {},
    );
  }, []);

  useEffect(() => {
    if (!f) return;
    const t = setTimeout(() => setF((cur) => (cur && cur.q !== typed.trim() ? { ...cur, q: typed.trim() } : cur)), 250);
    return () => clearTimeout(t);
  }, [typed, f]);

  const onlyBucket = buckets.length === 1 ? String(buckets[0].id) : "";
  const bucket = f?.bucket || (f?.folder ? onlyBucket : "");
  const rangeBad = !!(f?.from && f?.to && f.to < f.from);

  function params(offset = 0) {
    const p = new URLSearchParams();
    if (!f) return p;
    for (const [k, v] of Object.entries({ ...f, bucket })) if (v) p.set(k, v);
    if (offset) p.set("offset", String(offset));
    return p;
  }

  async function load(offset = 0) {
    if (!f || rangeBad) return;
    const id = ++req.current;
    setLoading(true);
    setMore(offset > 0);
    try {
      const r = await api<Resp>(`/photos/search?${params(offset)}`);
      if (id !== req.current) return;
      setError("");
      setResult((prev) => (offset && prev ? { ...r, items: [...prev.items, ...r.items] } : r));
    } catch (err) {
      if (id === req.current) setError(errorText(err));
    } finally {
      if (id === req.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!f) return;
    const p = params();
    p.delete("offset");
    if (!f.bucket && !f.folder) p.delete("bucket");
    history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, onlyBucket, attempt]);

  const set = (patch: Partial<Filters>) => setF((cur) => (cur ? { ...cur, ...patch } : cur));
  const filtered = !!f && Object.values(f).some(Boolean);
  const clear = () => {
    setTyped("");
    setF({ ...EMPTY });
  };

  return (
    <div>
      <PageHeader title="Search photos" description="Find photos and videos by name, the day they were taken, the camera and where they're kept." />

      <div className="mt-5">
        <Input
          variant="search"
          icon="search"
          type="search"
          aria-label="Search by name"
          placeholder="Search by name, like IMG_4471 or haldi"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="max-w-[560px]"
        />
      </div>

      <div role="group" aria-label="Show" className="mt-4 flex flex-wrap items-center gap-2">
        {KINDS.map((k) => (
          <Chip key={k.value} selected={(f?.kind ?? "") === k.value} onClick={() => set({ kind: k.value })}>
            {k.label}
          </Chip>
        ))}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
        <Field label="Taken from" optional>
          <Input type="date" value={f?.from ?? ""} max={f?.to || undefined} onChange={(e) => set({ from: e.target.value })} />
        </Field>
        <Field
          label="Taken until"
          optional
          error={rangeBad ? "This is before the start date." : undefined}
          fix={
            rangeBad ? (
              <Button size="sm" variant="ghost" type="button" onClick={() => f && set({ from: f.to, to: f.from })}>
                Swap the dates
              </Button>
            ) : undefined
          }
        >
          <Input type="date" value={f?.to ?? ""} min={f?.from || undefined} invalid={rangeBad} onChange={(e) => set({ to: e.target.value })} />
        </Field>
        <Field label="Camera" optional hint={result && !result.cameras.length ? "Camera names appear once photos have been read." : undefined}>
          <Select block value={f?.camera ?? ""} onChange={(e) => set({ camera: e.target.value })} disabled={!result?.cameras.length && !f?.camera}>
            <option value="">Any camera</option>
            {f?.camera && !result?.cameras.includes(f.camera) && <option value={f.camera}>{f.camera}</option>}
            {result?.cameras.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4">
          {buckets.length > 1 && (
            <Field label="Storage" optional>
              <Select block value={f?.bucket ?? ""} onChange={(e) => set({ bucket: e.target.value, folder: e.target.value ? (f?.folder ?? "") : "" })}>
                <option value="">All storage</option>
                {buckets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {buckets.length > 0 && (
          <Field label="Folder" optional hint={buckets.length > 1 && !f?.bucket ? "Pick a storage first." : "A folder path, like Wedding/Haldi"}>
            <Input
              icon="folder"
              value={f?.folder ?? ""}
              disabled={buckets.length > 1 && !f?.bucket}
              onChange={(e) => set({ folder: e.target.value })}
              inputClassName="font-mono"
              spellCheck={false}
              autoCapitalize="off"
            />
          </Field>
          )}
        </div>
      </div>

      <div className="mt-5 mb-3 flex min-h-10 flex-wrap items-center gap-3" aria-live="polite">
        <b className="text-body font-semibold text-ink">
          {result ? `${result.total.toLocaleString("en-GB")} ${result.total === 1 ? "match" : "matches"}` : error ? "Search didn’t finish" : rangeBad ? "Fix the dates to search" : "Searching…"}
        </b>
        {f?.from && f?.to && !rangeBad && (
          <span className="text-small text-muted">
            {f.from === f.to ? formatDay(dayOf(f.from)) : `${formatDay(dayOf(f.from))} to ${formatDay(dayOf(f.to))}`}
          </span>
        )}
        <span className="flex-1" />
        {filtered && (
          <Button size="sm" variant="ghost" icon="close" onClick={clear}>
            Clear filters
          </Button>
        )}
        {result && result.total > 0 && (
          <>
            <Button size="sm" icon={sel.selecting ? "close" : "check"} aria-pressed={sel.selecting} onClick={sel.selecting ? sel.stop : sel.start}>
              {sel.selecting ? "Done selecting" : "Select"}
            </Button>
            <Button
              size="sm"
              icon="album"
              aria-expanded={making}
              onClick={() => {
                if (!making && f) setAlbumName(albumNameFor(f));
                setMakeError("");
                setMaking(!making);
              }}
            >
              Make it an album
            </Button>
          </>
        )}
      </div>

      <Leave>
        {making && result && result.total > 0 && (
          <InlinePanel
            title="Make it an album"
            description={`Puts ${result.total > ALBUM_FROM_SEARCH_MAX ? `the first ${ALBUM_FROM_SEARCH_MAX.toLocaleString("en-GB")} of these ${result.total.toLocaleString("en-GB")}` : `these ${result.total.toLocaleString("en-GB")}`} in a new album. Nothing is copied or moved.`}
            icon="album"
            onClose={() => setMaking(false)}
            className="mb-4 max-w-[560px]"
          >
            <form onSubmit={makeAlbum} className="flex flex-col gap-4">
              <Field label="Album name" error={makeError || undefined}>
                <Input value={albumName} onChange={(e) => setAlbumName(e.target.value)} maxLength={120} required autoFocus />
              </Field>
              <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
                <Button type="button" onClick={() => setMaking(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" icon="album" loading={makeBusy}>
                  {makeBusy ? "Making album" : "Make album"}
                </Button>
              </div>
            </form>
          </InlinePanel>
        )}
      </Leave>

      {error && (
        <Banner
          tone="bad"
          title="Couldn't search your photos"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" loading={loading} onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {(!result || (loading && !result.items.length)) && !error && !rangeBad && <PhotoResultsSkeleton label="Searching photos" />}

      {result && !result.items.length && !loading && !error && (
        <EmptyState
          pose="searching"
          drawKey="photo-search"
          title={filtered ? "No photos match" : "No photos or videos yet"}
          description={filtered ? "Try fewer filters or a wider date range." : "Photos and videos you add to any folder show up here."}
          actions={
            filtered ? (
              <Button size="sm" onClick={clear}>
                Clear filters
              </Button>
            ) : (
              <Button size="sm" icon="upload" href="/backup">
                Back up your phone
              </Button>
            )
          }
        />
      )}

      {result && result.items.length > 0 && (
        <div
          aria-busy={(loading && !more) || undefined}
          className={`${GRID} busy-dim`}
          onClickCapture={rememberOpened("photo-search", "photo search", () => result.items, () => result.total)}
        >
          {result.items.map((i) => (
            <PhotoTile key={i.bucketId + i.key} item={i} selecting={sel.selecting} selected={sel.selecting && sel.isPicked(i)} onToggle={sel.toggle} from="photo-search" />
          ))}
        </div>
      )}

      {result?.next != null && !(loading && !more) && (
        <div className="mt-6 flex justify-center">
          <Button icon="chev-d" loading={loading} onClick={() => !loading && load(result.next!)}>
            {loading ? "Loading more photos" : "Show more"}
          </Button>
        </div>
      )}
      <Leave show={sel.selecting}>
        <PhotoSelectBar picked={sel.picked} onStop={sel.stop} />
      </Leave>
    </div>
  );
}
