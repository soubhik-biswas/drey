"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, useFloatFloor } from "@/components/ui";
import { AddToAlbumDialog } from "@/components/albums/AddToAlbumDialog";
import { photoId, type PhotoItem } from "./PhotoTile";

export function usePhotoSelection() {
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Map<string, PhotoItem>>(new Map());

  const toggle = useCallback((item: PhotoItem) => {
    setPicked((m) => {
      const next = new Map(m);
      if (next.has(photoId(item))) next.delete(photoId(item));
      else next.set(photoId(item), item);
      return next;
    });
  }, []);

  const pickAll = useCallback((list: PhotoItem[], on: boolean) => {
    setPicked((m) => {
      const next = new Map(m);
      for (const i of list) {
        if (on) next.set(photoId(i), i);
        else next.delete(photoId(i));
      }
      return next;
    });
  }, []);

  const stop = useCallback(() => {
    setSelecting(false);
    setPicked(new Map());
  }, []);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=dialog]") && stop();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, stop]);

  return { selecting, start: () => setSelecting(true), stop, picked, toggle, pickAll, isPicked: (i: PhotoItem) => picked.has(photoId(i)) };
}

export function PhotoSelectBar({ picked, onStop }: { picked: Map<string, PhotoItem>; onStop: () => void }) {
  const [adding, setAdding] = useState(false);
  const items = [...picked.values()];
  const n = items.length;
  const floorRef = useRef<HTMLDivElement>(null);
  useFloatFloor(floorRef);
  return (
    <>
      <div
        role="region"
        ref={floorRef}
        aria-label="Selection"
        className="fixed right-[84px] left-3 bottom-[calc(var(--bottombar-space,0px)+12px+var(--safe-bottom))] z-30 flex items-center gap-2 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in motion-safe:group-data-[leaving]/leave:animate-leave md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:-translate-x-1/2"
      >
        <p className="mr-2 min-w-0 ellipsis font-semibold max-sm:text-small" aria-live="polite">
          {n ? `${n.toLocaleString("en-GB")} selected` : "Tap photos to select"}
        </p>
        <span className="flex-1" />
        <button
          type="button"
          disabled={!n}
          onClick={() => setAdding(true)}
          className="hit-area inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper hover:bg-paper/10 disabled:opacity-45"
        >
          <Icon name="album" size={16} />
          Add to album
        </button>
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop selecting"
          title="Stop selecting"
          className="hit-area inline-flex size-9 shrink-0 items-center justify-center rounded-sm text-paper hover:bg-paper/10"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <AddToAlbumDialog
        open={adding}
        onOpenChange={setAdding}
        items={items.map((i) => ({ bucket: i.bucketId, key: i.key }))}
        what={n === 1 ? items[0].name : `${n.toLocaleString("en-GB")} photos and videos`}
        onAdded={onStop}
      />
    </>
  );
}
