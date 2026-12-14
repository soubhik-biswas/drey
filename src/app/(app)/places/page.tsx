"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Chip, EmptyState, PageHeader, Skeleton, StatusDot, cn } from "@/components/ui";
import { PLACES_GRID as GRID, PlaceGridSkeleton } from "./loading";
import { PlaceCard } from "@/components/places/PlaceCard";
import { photoCount, type Place } from "@/components/places/place";

type Resp = { places: Place[]; hidden: number; located: number; reading: number; photos: number; canEdit: boolean };

export default function PlacesPage() {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const latest = useRef<Resp | null>(null);
  useEffect(() => {
    latest.current = data;
  }, [data]);

  // A failed load keeps its banner up while the next try runs.
  const load = useCallback(async (hidden: boolean) => {
    setLoading(true);
    try {
      setData(await api<Resp>(`/places${hidden ? "?hidden=1" : ""}`));
      setError("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(showHidden);
  }, [load, showHidden]);

  function changed(p: Place | null, id: number) {
    const was = latest.current?.places.find((x) => x.id === id);
    if (!p || !was) return void load(showHidden);
    setData((d) =>
      d && {
        ...d,
        places: p.hidden && !showHidden ? d.places.filter((x) => x.id !== id) : d.places.map((x) => (x.id === id ? p : x)),
        hidden: d.hidden + (p.hidden === was.hidden ? 0 : p.hidden ? 1 : -1),
      },
    );
  }

  const places = data?.places ?? [];
  const owner = !!data?.canEdit;

  return (
    <div>
      <PageHeader
        title="Places"
        description={
          !data ? (
            !error && (
              <span className="flex h-[22px] items-center">
                <Skeleton className="h-3.5 w-96 max-w-full" />
              </span>
            )
          ) : owner ? (
            "From the location saved in each photo. Names you give places are only shown to you."
          ) : (
            "From the location saved in each photo shared with you."
          )
        }
      />

      {data && (data.reading > 0 || data.hidden > 0 || showHidden) && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          {data.reading > 0 && (
            <StatusDot tone="busy" label={`Reading locations from ${photoCount(data.reading)}. New places appear as they're found.`} />
          )}
          <span className="flex-1" />
          {owner && (data.hidden > 0 || showHidden) && (
            <Chip selected={showHidden} icon="eye-off" onClick={() => setShowHidden((v) => !v)}>
              Show hidden places
              <span className="text-muted tnum">{data.hidden.toLocaleString("en-GB")}</span>
            </Chip>
          )}
        </div>
      )}

      {error && (
        <Banner
          tone="bad"
          title="Couldn't load your places"
          className="mt-5"
          action={
            <Button size="sm" icon="refresh" loading={loading} onClick={() => void load(showHidden)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {loading && !places.length && !error && <PlaceGridSkeleton label="Loading places" className="mt-6" />}

      {data && !places.length && !loading && !error && (
        <EmptyState
          pose="searching"
          drawKey="places"
          className="mt-6"
          title={showHidden ? "No hidden places" : data.hidden ? "Every place is hidden" : "No places yet"}
          description={
            showHidden
              ? "Places you hide show up here so you can bring them back."
              : data.hidden
                ? "You've hidden all your places. Show hidden places to bring one back."
                : data.reading > 0
                  ? "Drey is still reading the location saved in your photos. Places appear here as they're found."
                  : data.photos > 0
                    ? "None of these photos have a saved location. Photos from most phones carry one when location is turned on for the camera; many cameras don’t save one."
                    : "Photos with a saved location show up here, grouped by where they were taken. Photos from most phones carry one when location is turned on for the camera."
          }
          actions={
            showHidden ? (
              <Button size="sm" onClick={() => setShowHidden(false)}>
                Back to places
              </Button>
            ) : data.hidden ? (
              <Button size="sm" icon="eye" onClick={() => setShowHidden(true)}>
                Show hidden places
              </Button>
            ) : (
              <Button size="sm" icon="photos" href="/photos">
                Go to photos
              </Button>
            )
          }
        />
      )}

      {places.length > 0 && (
        <>
          <p className="mt-5 mb-3 text-small text-muted">
            {places.length.toLocaleString("en-GB")} {places.length === 1 ? "place" : "places"} · {photoCount(data!.located)} with a location
          </p>
          <ul aria-label="Places" className={cn(GRID, "busy-dim")} aria-busy={loading || undefined}>
            {places.map((p) => (
              <PlaceCard key={p.id} place={p} canEdit={owner} onChange={changed} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
