"use client";

import { useEffect, useState } from "react";
import { look, shapeOf, type Shape } from "@/client/media-shape";
import { Skeleton } from "@/components/ui";

// The poster has the video's shape, so the player takes its final size before the video itself answers.
export function VideoBox({ url, poster, guess, onFail, children }: { url: string; poster?: string; guess?: Shape | null; onFail: () => void; children?: React.ReactNode }) {
  const [shape, setShape] = useState<Shape | null>(() => shapeOf(poster) ?? guess ?? null);
  useEffect(() => {
    if (!poster || shapeOf(poster)) return;
    let live = true;
    void look(poster).then(() => {
      const known = shapeOf(poster);
      if (live && known) setShape(known);
    });
    return () => {
      live = false;
    };
  }, [poster]);
  return (
    <div className="relative flex min-h-0 w-full flex-1 items-center justify-center self-stretch [container-type:size]">
      {!shape && <Skeleton className="aspect-video max-h-full w-full max-w-[960px] rounded-lg max-md:rounded-none" />}
      <div
        data-flight={shape ? "" : undefined}
        className={shape ? "relative" : "absolute size-px overflow-hidden opacity-0"}
        style={shape ? { aspectRatio: `${shape.w} / ${shape.h}`, width: `min(100cqw, calc(100cqh * ${shape.w / shape.h}))` } : undefined}
      >
        <video
          className="size-full rounded-lg bg-[#0F131A] max-md:rounded-none"
          src={url}
          poster={poster}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const { videoWidth: w, videoHeight: h } = e.currentTarget;
            if (w && h && !shapeOf(poster)) setShape({ w, h });
          }}
          onError={onFail}
        >
          {children}
        </video>
      </div>
    </div>
  );
}
