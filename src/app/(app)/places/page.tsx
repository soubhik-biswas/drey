"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Chip, EmptyState, PageHeader, Skeleton, StatusDot } from "@/components/ui";
import { PlaceCard } from "@/components/places/PlaceCard";
import { photoCount, type Place } from "@/components/places/place";

type Resp = { places: Place[]; hidden: number; located: number; reading: number; photos: number; canEdit: boolean };

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 max-sm:gap-3";

export default function PlacesPage() {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const latest = useRef<Resp | null>(null);
  useEffect(() => {
    latest.current = data;
  }, [data]);

  const load = useCallback(async (hidden: boolean) => {
    setLoading(true);
    setError("");
    try {
      setData(await api<Resp>(`/places${hidden ? "?hidden=1" : ""}`));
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
          owner
            ? "From the location saved in each photo. Names you give places are only shown to you."
            : "From the location saved in each photo shared with you."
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
            <Button size="sm" icon="refresh" onClick={() => void load(showHidden)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {loading && !data && !error && (
        <ul role="status" aria-label="Loading places" className={`mt-6 ${GRID}`}>
          {Array.from({ length: 6 }, (_, n) => (
            <li key={n} aria-hidden="true" className="overflow-hidden rounded-lg border border-line bg-surface">
              <span className="block aspect-[4/3] bg-sunken" />
              <div className="flex flex-col gap-2 p-4">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-40" />
              </div>
            </li>
          ))}
        </ul>
      )}

      {data && !places.length && !error && (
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
          <ul aria-label="Places" className={GRID} aria-busy={loading || undefined}>
            {places.map((p) => (
              <PlaceCard key={p.id} place={p} canEdit={owner} onChange={changed} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
