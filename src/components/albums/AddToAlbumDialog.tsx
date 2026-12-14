"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, apiUrl, errorText } from "@/client/api";
import { plural } from "@/client/format";
import { Badge, Banner, Button, Dialog, DialogClose, Field, Icon, Input, LoadingRegion, Skeleton, SkeletonLines, WaitMark, toast } from "@/components/ui";
import { Thumb } from "./MediaTile";
import { albumHref, albumNameProblem, countLabel, type AlbumSummary } from "./types";

export type AlbumRef = { bucket: number; key: string };

export function AddToAlbumDialog({
  open,
  onOpenChange,
  items,
  what,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: AlbumRef[];
  what: string;
  onAdded?: () => void;
}) {
  const router = useRouter();
  const [albums, setAlbums] = useState<AlbumSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | "new" | null>(null);
  const [error, setError] = useState("");
  const single = items.length === 1 ? items[0] : null;

  const load = () => {
    setLoadError("");
    const q = single ? `?${new URLSearchParams({ bucket: String(single.bucket), key: single.key })}` : "";
    api<{ albums: AlbumSummary[] }>(`/albums${q}`).then(
      (r) => setAlbums(r.albums),
      (e) => setLoadError(errorText(e)),
    );
  };

  useEffect(() => {
    if (!open) return;
    setAlbums(null);
    setName("");
    setNameError("");
    setError("");
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const done = (album: { id: number; name: string }, added: number, skipped: number) => {
    onOpenChange(false);
    onAdded?.();
    const text = added ? `Added ${plural(added, "file")} to ${album.name}` : `Already in ${album.name}`;
    toast.ok(text, {
      description: skipped && added ? `${skipped.toLocaleString("en-GB")} were already there or aren’t photos or videos.` : undefined,
      action: { label: "Open album", onClick: () => router.push(albumHref(album.id)) },
    });
  };

  async function addTo(a: AlbumSummary) {
    setBusy(a.id);
    setError("");
    try {
      const r = await api<{ added: number; skipped: number }>(`/albums/${a.id}/items`, { body: { items } });
      done(a, r.added, r.skipped);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const problem = albumNameProblem(name);
    if (problem) {
      setNameError(problem);
      nameRef.current?.focus();
      return;
    }
    setBusy("new");
    setError("");
    try {
      const r = await api<{ album: AlbumSummary; added: number; skipped: number }>("/albums", { body: { name, items } });
      done(r.album, r.added, r.skipped);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add to album"
      description={`${what}. Albums point at your files, so nothing is copied or moved.`}
      footer={<DialogClose>Cancel</DialogClose>}
    >
      <form onSubmit={create} noValidate>
        <Field label="New album" error={nameError || undefined}>
          <div className="flex gap-2 max-sm:flex-col max-sm:items-stretch">
            <Input ref={nameRef} value={name} onChange={(e) => (setName(e.target.value), setNameError(""))} placeholder="Wedding highlights" maxLength={120} required className="flex-1" />
            <Button type="submit" variant="primary" icon="plus" loading={busy === "new"} disabled={busy !== null && busy !== "new"}>
              Make and add
            </Button>
          </div>
        </Field>
      </form>

      {error && (
        <Banner tone="bad" title="That didn’t work" className="mt-4" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}

      <div className="mt-5">
        <p className="mb-2 text-label tracking-[0.06em] text-muted uppercase">Your albums</p>
        {loadError ? (
          <Banner
            tone="bad"
            title="Couldn’t load your albums"
            action={
              <Button size="sm" icon="refresh" onClick={load}>
                Try again
              </Button>
            }
          >
            {loadError}
          </Banner>
        ) : !albums ? (
          <LoadingRegion label="Loading albums" className="flex flex-col gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex min-h-14 items-center gap-3 px-2 py-1.5">
                <Skeleton className="size-11 shrink-0 rounded-sm" />
                <SkeletonLines lines={2} offset={i} className="flex-1" />
              </div>
            ))}
          </LoadingRegion>
        ) : !albums.length ? (
          <p className="rounded-md bg-sunken px-4 py-3 text-small text-muted">No albums yet. Name one above to start it with {items.length === 1 ? "this file" : "these files"}.</p>
        ) : (
          <ul className="flex max-h-[min(360px,45dvh)] flex-col gap-1 overflow-y-auto">
            {albums.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => addTo(a)}
                  disabled={busy !== null || a.contains}
                  aria-busy={busy === a.id || undefined}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-sunken disabled:hover:bg-transparent"
                >
                  <span className="size-11 shrink-0 overflow-hidden rounded-sm bg-sunken">
                    {a.cover ? (
                      <Thumb item={a.cover} src={apiUrl("/thumb", { bucket: a.cover.bucketId, key: a.cover.key })} />
                    ) : (
                      <span className="flex size-full items-center justify-center text-muted">
                        <Icon name="album" size={18} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block ellipsis font-semibold text-ink">{a.name}</span>
                    <span className="block text-small text-muted">{countLabel(a)}</span>
                  </span>
                  {a.contains ? (
                    <Badge tone="ok" icon="check">
                      Added
                    </Badge>
                  ) : busy === a.id ? (
                    <WaitMark size={16} className="text-muted" />
                  ) : (
                    <Icon name="plus" size={16} className="text-muted" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
