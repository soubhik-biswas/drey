"use client";

import { useEffect, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { formatDateTime, WALL_CLOCK } from "@/client/format";
import { Banner, Button, Dialog, DialogClose, EmptyState, Icon, LoadingRegion, Spinner, cn } from "@/components/ui";
import { Thumb } from "./MediaTile";

type Photo = { key: string; name: string; kind: "image" | "video"; at: number; thumb: boolean; bucketId: number; bucketName: string; size: number; archived: boolean };

const id = (p: { bucketId: number; key: string }) => `${p.bucketId}\0${p.key}`;

export function AddPhotosDialog({
  open,
  onOpenChange,
  albumId,
  albumName,
  existing,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  albumId: number;
  albumName: string;
  existing: Set<string>;
  onAdded: (added: number) => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState<Map<string, Photo>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(before?: number) {
    setLoading(true);
    setLoadError("");
    try {
      const r = await api<{ items: Photo[]; next: number | null }>(`/photos${before ? `?before=${before}` : ""}`);
      setPhotos((prev) => (before ? [...(prev ?? []), ...r.items] : r.items));
      setNext(r.next);
    } catch (e) {
      setLoadError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    setPicked(new Map());
    setError("");
    setPhotos(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (p: Photo) => {
    const m = new Map(picked);
    if (m.has(id(p))) m.delete(id(p));
    else m.set(id(p), p);
    setPicked(m);
  };

  async function add() {
    setBusy(true);
    setError("");
    try {
      const items = [...picked.values()].map((p) => ({ bucket: p.bucketId, key: p.key }));
      const r = await api<{ added: number }>(`/albums/${albumId}/items`, { body: { items } });
      onOpenChange(false);
      onAdded(r.added);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const n = picked.size;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="picker"
      title={`Add to ${albumName}`}
      description="Pick photos and videos from all your storage. They stay in their folders."
      footer={
        <>
          <DialogClose>Cancel</DialogClose>
          <Button variant="primary" icon="plus" disabled={!n} loading={busy} onClick={add}>
            {n ? `Add ${n.toLocaleString("en-GB")}` : "Add"}
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="bad" title="Couldn’t add them" className="mb-3" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}
      {loadError && (
        <Banner
          tone="bad"
          title="Couldn’t load your photos"
          className="mb-3"
          action={
            <Button size="sm" icon="refresh" onClick={() => load(photos?.length ? (next ?? undefined) : undefined)}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}
      {!photos && !loadError && (
        <LoadingRegion label="Loading photos" className="flex items-center justify-center gap-2 py-10 text-small text-muted">
          <Spinner size={16} />
          <span aria-hidden="true">Loading photos</span>
        </LoadingRegion>
      )}
      {photos && !photos.length && (
        <EmptyState pose="searching" size="compact" drawKey="album-picker" title="No photos or videos yet" description="Photos and videos you add to any folder show up here." />
      )}
      {photos && photos.length > 0 && (
        <div className="max-h-[min(520px,55dvh)] overflow-y-auto">
          <ul className="grid grid-cols-3 gap-1 sm:grid-cols-5">
            {photos.map((p) => {
              const inAlbum = existing.has(id(p));
              const on = picked.has(id(p));
              return (
                <li key={id(p)} className="relative aspect-square overflow-hidden rounded-xs bg-sunken">
                  <button
                    type="button"
                    disabled={inAlbum}
                    aria-pressed={on}
                    aria-label={`${p.name}, ${formatDateTime(p.at, WALL_CLOCK)}${inAlbum ? ", already in this album" : ""}`}
                    onClick={() => toggle(p)}
                    className={cn("block size-full disabled:opacity-50", on && "outline-3 -outline-offset-3 outline-link")}
                  >
                    <Thumb item={{ ...p, id: 0 }} src={apiUrl("/thumb", { bucket: p.bucketId, key: p.key })} />
                  </button>
                  {(on || inAlbum) && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute top-1.5 left-1.5 inline-flex size-6 items-center justify-center rounded-full border-2 border-paper",
                        on ? "bg-link text-paper" : "bg-ink/60 text-paper",
                      )}
                    >
                      <Icon name="check" size={14} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {next && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" icon="chev-d" loading={loading} onClick={() => load(next)}>
                Show older
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
