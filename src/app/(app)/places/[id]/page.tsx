"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ApiError, api, errorText } from "@/client/api";
import { usePageTitle } from "@/client/page-title";
import { Banner, Breadcrumbs, Button, EmptyState, IconButton, InlinePanel, Menu, PageHeader, Skeleton, Spinner, toast, type MenuEntry } from "@/components/ui";
import { PhotoTile, type PhotoItem } from "@/components/photos/PhotoTile";
import { RenamePlace } from "@/components/places/RenamePlace";
import { RemoveLocation } from "@/components/places/RemoveLocation";
import { dayRange, nameNote, photoCount, resetLabel, savePlace, type Place } from "@/components/places/place";

type Cursor = { before: number; bucket: number; key: string };
type Resp = { place: Place; canEdit: boolean; items: PhotoItem[]; next: Cursor | null };

const GRID = "grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6 lg:gap-4";

export default function PlacePage() {
  const { id } = useParams<{ id: string }>();
  const [place, setPlace] = useState<Place | null>(null);
  usePageTitle(place?.name);
  const [canEdit, setCanEdit] = useState(false);
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [next, setNext] = useState<Cursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [stripping, setStripping] = useState(false);
  const stale = useRef(false);

  const load = useCallback(
    async (before?: Cursor) => {
      setLoading(true);
      setError("");
      try {
        const query = before ? `?${new URLSearchParams({ before: String(before.before), bucket: String(before.bucket), after: before.key })}` : "";
        const r = await api<Resp>(`/places/${encodeURIComponent(id)}${query}`);
        setPlace(r.place);
        setCanEdit(r.canEdit);
        setItems((prev) => (before ? [...prev, ...r.items] : r.items));
        setNext(r.next);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 400)) setMissing(true);
        else setError(errorText(err));
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("remove") !== "location") return;
    setStripping(true);
    q.delete("remove");
    history.replaceState(null, "", location.pathname + (q.size ? `?${q}` : ""));
  }, []);

  async function change(c: { name?: string | null; hidden?: boolean }, done: string, undo?: { name?: string | null; hidden?: boolean }) {
    if (!place) return;
    try {
      setPlace(await savePlace(place.id, c));
      if (undo) toast.undo(done, () => void change(undo, "Undone"));
      else toast.ok(done);
    } catch (err) {
      toast.error("Couldn't change this place", { description: errorText(err), action: { label: "Try again", onClick: () => void change(c, done, undo) } });
    }
  }

  const crumbs = [{ label: "Places", href: "/places" }, { label: place?.name ?? "Place" }];

  if (missing) {
    return (
      <div>
        <Breadcrumbs items={crumbs} className="mb-3" />
        <EmptyState
          pose="confused"
          drawKey="place-missing"
          title="This place isn't here any more"
          description="It may have been hidden, the photos taken there may have lost their location, or they were moved, deleted or are no longer shared with you."
          actions={
            <Button size="sm" icon="pin-map" href="/places">
              Back to places
            </Button>
          }
        />
      </div>
    );
  }

  const menu: MenuEntry[] = place
    ? [
        ...(place.renamed ? [{ label: resetLabel(place), icon: "undo" as const, onSelect: () => void change({ name: null }, "Name reset", { name: place.name }) }] : []),
        place.hidden
          ? { label: "Show place again", icon: "eye" as const, onSelect: () => void change({ hidden: false }, `${place.name} is back in Places`) }
          : { label: "Hide place", icon: "eye-off" as const, onSelect: () => void change({ hidden: true }, `${place.name} is hidden from Places`, { hidden: false }) },
        "separator" as const,
        { label: "Remove location from photos", icon: "pin-map" as const, onSelect: () => (setRenaming(false), setStripping(true)) },
      ]
    : [];

  return (
    <div>
      <PageHeader
        breadcrumbs={<Breadcrumbs items={crumbs} />}
        title={place ? place.name : <Skeleton className="h-8 w-48" />}
        description={
          place ? (
            <>
              {[photoCount(place.count), dayRange(place.from, place.to), nameNote(place)].filter(Boolean).join(" · ")}
            </>
          ) : (
            <Skeleton className="mt-1 h-4 w-72" />
          )
        }
        actions={
          place &&
          canEdit && (
            <div className="flex items-center gap-2">
              <Button icon="rename" onClick={() => (setStripping(false), setRenaming(true))} disabled={renaming}>
                Rename
              </Button>
              <Menu trigger={<IconButton icon="more" label="More options" variant="outline" />} items={menu} />
            </div>
          )
        }
      />

      {place?.hidden && (
        <Banner
          tone="neutral"
          icon="eye-off"
          title="Hidden from Places"
          className="mt-5"
          action={
            <Button size="sm" icon="eye" onClick={() => void change({ hidden: false }, `${place.name} is back in Places`)}>
              Show again
            </Button>
          }
        >
          Only you can open it, from the hidden places list.
        </Banner>
      )}

      {stripping && place && canEdit && (
        <RemoveLocation
          place={place}
          onClose={() => {
            setStripping(false);
            if (!stale.current) return;
            stale.current = false;
            setItems([]);
            void load();
          }}
          onDone={() => (stale.current = true)}
        />
      )}

      {renaming && place && (
        <InlinePanel title="Rename place" description="The new name is only shown to you." onClose={() => setRenaming(false)} className="mt-5 max-w-[560px]">
          <RenamePlace
            primary
            place={place}
            onCancel={() => setRenaming(false)}
            onSaved={(p) => {
              setRenaming(false);
              setPlace(p);
              toast.ok(p.renamed ? `Renamed to ${p.name}` : `Back to ${p.name}`);
            }}
          />
        </InlinePanel>
      )}

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load this place"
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

      {loading && !items.length && !error && (
        <div role="status" aria-label="Loading photos" className={`mt-6 ${GRID}`}>
          {Array.from({ length: 18 }, (_, n) => (
            <span key={n} aria-hidden="true" className="block aspect-square rounded-xs bg-sunken" />
          ))}
        </div>
      )}

      {items.length > 0 && (
        <section aria-label={place ? `Photos taken at ${place.name}` : "Photos"} className="mt-6">
          <div className={GRID}>
            {items.map((i) => (
              <PhotoTile key={i.bucketId + i.key} item={i} />
            ))}
          </div>
        </section>
      )}

      {loading && items.length > 0 && (
        <p role="status" className="mt-6 flex items-center justify-center gap-2 text-small text-muted">
          <Spinner size={16} />
          Loading photos…
        </p>
      )}
      {next && !loading && (
        <div className="mt-6 flex justify-center">
          <Button icon="chev-d" onClick={() => void load(next)}>
            Show older
          </Button>
        </div>
      )}
    </div>
  );
}
