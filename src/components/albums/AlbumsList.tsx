"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { Banner, Button, EmptyState, Fab, Field, Icon, InlinePanel, Input, PageHeader, Skeleton, cn, toast } from "@/components/ui";
import { Thumb } from "./MediaTile";
import { albumHref, countLabel, type AlbumItem, type AlbumSummary } from "./types";

const GRID = "grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-x-4 lg:grid-cols-4 xl:grid-cols-5 xl:gap-x-5";

function Cell({ item, className }: { item: AlbumItem | undefined; className?: string }) {
  return (
    <span className={cn("block min-h-0 overflow-hidden bg-sunken", className)}>
      {item && <Thumb item={item} src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })} />}
    </span>
  );
}

export function Mosaic({ album, className }: { album: AlbumSummary; className?: string }) {
  const [a, b, c] = album.previews;
  if (!a) {
    return (
      <span className={cn("flex items-center justify-center rounded-md bg-sunken text-muted", className)}>
        <Icon name="album" size={28} />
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

function AlbumCard({ album, fresh }: { album: AlbumSummary; fresh: boolean }) {
  const meta = [countLabel(album), album.sharedLinks ? "shared" : null].filter(Boolean).join(" · ");
  return (
    <li className={fresh ? "motion-safe:animate-rise-in" : undefined}>
      <Link href={albumHref(album.id)} className="group flex flex-col gap-2 rounded-md no-underline">
        <Mosaic album={album} className="aspect-[4/3] w-full transition-opacity duration-(--duration-quick) ease-drey group-hover:opacity-90" />
        <span className="min-w-0">
          <span className="block ellipsis text-body font-medium text-ink">{album.name}</span>
          <span className="block ellipsis text-small text-muted">{meta}</span>
        </span>
      </Link>
    </li>
  );
}

export function AlbumsList() {
  const [albums, setAlbums] = useState<AlbumSummary[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [fresh, setFresh] = useState<number | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const load = () => {
    setError("");
    api<{ albums: AlbumSummary[] }>("/albums").then(
      (r) => setAlbums(r.albums),
      (e) => setError(errorText(e)),
    );
  };

  useEffect(load, []);

  useEffect(() => {
    if (creating) nameRef.current?.focus();
  }, [creating]);

  const open = () => {
    setCreating(true);
    setFormError("");
  };

  async function create(e: React.FormEvent) {
    e.preventDefault();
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

  return (
    <div>
      <PageHeader
        title="Albums"
        description="Photos and videos from any folder, gathered in one place. Adding to an album never copies or moves a file."
        actions={
          <Button variant={creating ? "default" : "primary"} icon="plus" onClick={open} className="max-md:hidden">
            New album
          </Button>
        }
      />

      {creating && (
        <InlinePanel title="New album" onClose={() => setCreating(false)} className="mb-5 max-w-[560px]">
          <form onSubmit={create} className="mt-4 flex flex-col gap-4">
            <Field label="Name" error={formError || undefined}>
              <Input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required placeholder="Goa 2025" />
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

      {error && (
        <Banner
          tone="bad"
          title="Couldn’t load your albums"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!albums && !error && (
        <ul role="status" aria-label="Loading albums" className={GRID}>
          {Array.from({ length: 8 }, (_, n) => (
            <li key={n} aria-hidden="true" className="flex flex-col gap-2">
              <Skeleton className="aspect-[4/3] w-full rounded-md" />
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-20" />
            </li>
          ))}
        </ul>
      )}

      {albums && !albums.length && !creating && (
        <EmptyState
          pose="carrying"
          drawKey="albums"
          title="No albums yet"
          description="Make one for a trip, a wedding or anything else. Then add photos from any folder or from the photo viewer."
          actions={
            <Button size="sm" icon="plus" onClick={open}>
              New album
            </Button>
          }
        />
      )}

      {albums && albums.length > 0 && (
        <ul className={GRID}>
          {albums.map((a) => (
            <AlbumCard key={a.id} album={a} fresh={a.id === fresh} />
          ))}
        </ul>
      )}

      {!creating && <Fab icon="plus" label="New album" onClick={open} />}
    </div>
  );
}
