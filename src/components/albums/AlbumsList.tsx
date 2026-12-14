"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { Banner, Button, EmptyState, Fab, Field, Icon, IconButton, InlinePanel, Input, Leave, LoadingRegion, Menu, PageHeader, PageHeaderSkeleton, SectionTitle, TileGridSkeleton, cn, toast, useWideScreen, type MenuEntry } from "@/components/ui";
import { Thumb } from "./MediaTile";
import { albumHref, albumNameProblem, countLabel, type AlbumItem, type AlbumSummary } from "./types";

const COLUMNS = "grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-x-4 lg:grid-cols-4 xl:grid-cols-5 xl:gap-x-5";
const GRID = `grid ${COLUMNS}`;

function AlbumGridSkeleton({ label }: { label: string | null }) {
  return <TileGridSkeleton label={label} count={8} grid={COLUMNS} caption={2} />;
}

export function AlbumsListSkeleton() {
  return (
    <LoadingRegion label="Loading albums">
      <PageHeaderSkeleton description actions={["h-10 w-32 max-md:hidden", "size-10"]} />
      <AlbumGridSkeleton label={null} />
    </LoadingRegion>
  );
}
const SORT_KEY = "drey-albums-sort";

type Sort = "updated" | "name" | "newest" | "oldest" | "count";
const SORTS: { value: Sort; label: string }[] = [
  { value: "updated", label: "Recently changed" },
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest photos first" },
  { value: "oldest", label: "Oldest photos first" },
  { value: "count", label: "Most photos" },
];

function sorted(list: AlbumSummary[], sort: Sort) {
  const byName = (a: AlbumSummary, b: AlbumSummary) => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base", numeric: true });
  const out = [...list];
  if (sort === "name") out.sort(byName);
  else if (sort === "newest") out.sort((a, b) => (b.to ?? -Infinity) - (a.to ?? -Infinity) || byName(a, b));
  else if (sort === "oldest") out.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity) || byName(a, b));
  else if (sort === "count") out.sort((a, b) => b.count - a.count || byName(a, b));
  else out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

function readSort(): Sort {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return SORTS.some((s) => s.value === v) ? (v as Sort) : "updated";
  } catch {
    return "updated";
  }
}

function Cell({ item, className }: { item: AlbumItem | undefined; className?: string }) {
  return (
    <span className={cn("block min-h-0 overflow-hidden bg-sunken", className)}>
      {item && <Thumb item={item} src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })} />}
    </span>
  );
}

export function Mosaic({ album, className, thumb }: { album: AlbumSummary; className?: string; thumb?: (i: AlbumItem) => string }) {
  const [a, b, c] = album.previews;
  if (!a) {
    return (
      <span className={cn("flex items-center justify-center rounded-md bg-sunken text-muted", className)}>
        <Icon name="album" size={28} />
      </span>
    );
  }
  if (thumb) {
    return (
      <span className={cn("grid grid-cols-[2fr_1fr] grid-rows-2 gap-[3px] overflow-hidden rounded-md", className)}>
        {[a, b, c].map((i, n) => (
          <span key={n} className={cn("block min-h-0 overflow-hidden bg-sunken", n === 0 && "row-span-2")}>
            {i && <Thumb item={i} src={thumb(i)} />}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className={cn("grid grid-cols-[2fr_1fr] grid-rows-2 gap-[3px] overflow-hidden rounded-md", className)}>
      <Cell item={a} className="row-span-2" />
      <Cell item={b} />
      <Cell item={c} />
    </span>
  );
}

const memberThumb = (albumId: number) => (i: AlbumItem) => `/api/v1/albums/${albumId}/items/${i.id}/thumb`;

function AlbumCard({ album, fresh, menu, shared }: { album: AlbumSummary; fresh: boolean; menu?: MenuEntry[]; shared?: boolean }) {
  const meta = shared
    ? [countLabel(album), album.sharedBy ? `shared by ${album.sharedBy}` : null].filter(Boolean).join(" · ")
    : [countLabel(album), album.sharedLinks || album.sharedPeople ? "shared" : null].filter(Boolean).join(" · ");
  return (
    <li className={cn("group relative", fresh && "motion-safe:animate-rise-in")}>
      <Link href={albumHref(album.id)} className="flex flex-col gap-2 rounded-md no-underline">
        <Mosaic album={album} thumb={shared ? memberThumb(album.id) : undefined} className="aspect-[4/3] w-full transition-opacity duration-(--duration-quick) ease-drey group-hover:opacity-90" />
        <span className="min-w-0">
          <span className="block ellipsis text-body font-medium text-ink">{album.name}</span>
          <span className="block ellipsis text-small text-muted">{meta}</span>
        </span>
      </Link>
      {menu && (
        <div className="absolute top-2 right-2 opacity-0 transition-opacity duration-(--duration-instant) ease-drey group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100">
          <Menu trigger={<IconButton icon="more" label={`Options for ${album.name}`} dense variant="glass" />} items={menu} align="end" />
        </div>
      )}
    </li>
  );
}

export function AlbumsList() {
  const [albums, setAlbums] = useState<AlbumSummary[] | null>(null);
  const [shared, setShared] = useState<AlbumSummary[]>([]);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [fresh, setFresh] = useState<number | null>(null);
  const [sort, setSortState] = useState<Sort>("updated");
  const [showHidden, setShowHidden] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // A failed load keeps its banner up while the next try runs.
  const load = () => {
    setRetrying(true);
    api<{ albums: AlbumSummary[]; shared?: AlbumSummary[] }>("/albums")
      .then(
        (r) => {
          setError("");
          setAlbums(r.albums);
          setShared(r.shared ?? []);
        },
        (e) => setError(errorText(e)),
      )
      .finally(() => setRetrying(false));
  };

  useEffect(() => {
    setSortState(readSort());
    if (new URLSearchParams(location.search).get("new") === "1") {
      setCreating(true);
      history.replaceState(null, "", location.pathname);
    }
    load();
  }, []);

  useEffect(() => {
    if (creating) nameRef.current?.focus();
  }, [creating]);

  const setSort = (s: Sort) => {
    setSortState(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {}
  };

  const visible = useMemo(() => sorted((albums ?? []).filter((a) => !a.hidden), sort), [albums, sort]);
  const hidden = useMemo(() => sorted((albums ?? []).filter((a) => a.hidden), sort), [albums, sort]);
  const sharedSorted = useMemo(() => sorted(shared, sort), [shared, sort]);

  const open = () => {
    setCreating(true);
    setFormError("");
  };

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const problem = albumNameProblem(name);
    if (problem) {
      setFormError(problem);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const r = await api<{ album: AlbumSummary }>("/albums", { body: { name } });
      setAlbums((list) => [r.album, ...(list ?? [])]);
      setFresh(r.album.id);
      setCreating(false);
      setName("");
      toast.ok(`Made ${r.album.name}`, { description: "Add photos from any folder or from the photo viewer." });
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function setHidden(a: AlbumSummary, hide: boolean, undo = true) {
    setAlbums((list) => list?.map((x) => (x.id === a.id ? { ...x, hidden: hide } : x)) ?? list);
    try {
      await api(`/albums/${a.id}`, { method: "PATCH", body: { hidden: hide } });
      if (!undo) return;
      if (hide) toast.undo(`Hid ${a.name}`, () => void setHidden(a, false, false));
      else toast.ok(`${a.name} is back in Albums`);
    } catch (e) {
      setAlbums((list) => list?.map((x) => (x.id === a.id ? { ...x, hidden: !hide } : x)) ?? list);
      toast.error(hide ? "Couldn’t hide the album" : "Couldn’t show the album", { description: errorText(e), action: { label: "Try again", onClick: () => void setHidden(a, hide, undo) } });
    }
  }

  const pageMenu: MenuEntry[] = [
    { heading: "Sort by" },
    ...SORTS.map((s) => ({ label: s.label, checked: sort === s.value, onSelect: () => setSort(s.value) })),
    "separator",
    { label: hidden.length ? `Show hidden albums (${hidden.length.toLocaleString("en-GB")})` : "Show hidden albums", checked: showHidden, onSelect: () => setShowHidden(!showHidden), disabled: !hidden.length && !showHidden },
  ];

  const cardMenu = (a: AlbumSummary): MenuEntry[] =>
    a.hidden ? [{ label: "Show in Albums", icon: "eye", onSelect: () => void setHidden(a, false) }] : [{ label: "Hide album", icon: "eye-off", onSelect: () => void setHidden(a, true) }];

  const nothing = albums && !visible.length && !shared.length && !creating;
  const wide = useWideScreen();

  return (
    <div>
      <PageHeader
        title="Albums"
        description="Photos and videos from any folder, gathered in one place. Adding to an album never copies or moves a file."
        actions={
          <>
            {wide !== false && (
              <Button variant={creating ? "default" : "primary"} icon="plus" onClick={open} className="max-md:hidden">
                New album
              </Button>
            )}
            <Menu trigger={<IconButton icon="more" label="More options" variant="outline" />} items={pageMenu} align="end" />
          </>
        }
      />

      <Leave>
        {creating && (
          <InlinePanel title="New album" onClose={() => setCreating(false)} className="mb-5 max-w-[560px]">
            <form onSubmit={create} noValidate className="mt-4 flex flex-col gap-4">
              <Field label="Name" error={formError || undefined}>
                <Input ref={nameRef} value={name} onChange={(e) => (setName(e.target.value), setFormError(""))} maxLength={120} required placeholder="Goa 2025" />
              </Field>
              <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
                <Button type="button" onClick={() => setCreating(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={busy}>
                  {busy ? "Making" : "Make album"}
                </Button>
              </div>
            </form>
          </InlinePanel>
        )}
      </Leave>

      {error && (
        <Banner
          tone="bad"
          title="Couldn’t load your albums"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" loading={retrying} onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!albums && !error && <AlbumGridSkeleton label="Loading albums" />}

      {nothing && (
        <EmptyState
          pose="carrying"
          drawKey="albums"
          title={hidden.length ? "All your albums are hidden" : "No albums yet"}
          description={
            hidden.length
              ? "Hidden albums stay safe. Show them again from More options, or make a new one."
              : "Make one for a trip, a wedding or anything else. Then add photos from any folder or from the photo viewer."
          }
          actions={
            hidden.length && !showHidden ? (
              <Button size="sm" icon="eye" onClick={() => setShowHidden(true)}>
                Show hidden albums
              </Button>
            ) : (
              <Button size="sm" icon="plus" onClick={open}>
                New album
              </Button>
            )
          }
        />
      )}

      {visible.length > 0 && (
        <ul className={GRID} aria-label="Your albums">
          {visible.map((a) => (
            <AlbumCard key={a.id} album={a} fresh={a.id === fresh} menu={cardMenu(a)} />
          ))}
        </ul>
      )}

      {sharedSorted.length > 0 && (
        <section aria-labelledby="albums-shared" className="mt-10">
          <SectionTitle>
            <span id="albums-shared">Shared with you</span>
          </SectionTitle>
          <ul className={cn(GRID, "mt-3")}>
            {sharedSorted.map((a) => (
              <AlbumCard key={a.id} album={a} fresh={false} shared />
            ))}
          </ul>
        </section>
      )}

      {showHidden && hidden.length > 0 && (
        <section aria-labelledby="albums-hidden" className="mt-10">
          <div className="flex items-center gap-3">
            <SectionTitle>
              <span id="albums-hidden">Hidden</span>
            </SectionTitle>
            <span className="text-small text-muted">Only here. Their photos still show everywhere else.</span>
          </div>
          <ul className={cn(GRID, "mt-3")}>
            {hidden.map((a) => (
              <AlbumCard key={a.id} album={a} fresh={false} menu={cardMenu(a)} />
            ))}
          </ul>
        </section>
      )}

      {!creating && wide !== true && <Fab icon="plus" label="New album" onClick={open} />}
    </div>
  );
}
