"use client";

import { useEffect, useRef, useState } from "react";
import { LoadingRegion, Skeleton, SkeletonLines, cn } from "@/components/ui";
import { hasSmallCopy, openingShape, type OpeningShape } from "./opening";

const LABEL = "Opening the file";
const CELLS = ["w-10", "w-24", "w-16", "w-20"];

function Media({ video, thumb }: { video: boolean; thumb?: string }) {
  const [small, setSmall] = useState<"wait" | "shown" | "none">(thumb ? "wait" : "none");
  const img = useRef<HTMLImageElement>(null);
  // A small copy the browser already holds can finish before the load handler is attached.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth > 0) setSmall("shown");
  }, []);
  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center p-6 max-md:p-0">
      <LoadingRegion label={LABEL} className="absolute inset-0 flex items-center justify-center p-6 max-md:p-0">
        {small !== "shown" && <Skeleton className={cn("max-h-full w-full max-w-[960px] rounded-lg max-md:rounded-none", video ? "aspect-video" : "aspect-[4/3]")} />}
      </LoadingRegion>
      {thumb && small !== "none" && (
        <img ref={img} src={thumb} alt="" aria-hidden className="relative size-full object-contain" onLoad={() => setSmall("shown")} onError={() => setSmall("none")} />
      )}
    </div>
  );
}

function Paper({ children }: { children: React.ReactNode }) {
  return (
    <LoadingRegion label={LABEL} className="mx-auto flex min-h-0 w-full max-w-[1040px] flex-1 flex-col p-6 max-md:p-0">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface max-md:rounded-none max-md:border-x-0">
        <div className="flex h-[43px] shrink-0 items-center border-b border-line px-7 max-md:px-4">
          <Skeleton className="h-2.5 w-16" />
        </div>
        {children}
      </div>
    </LoadingRegion>
  );
}

function Stage({ shape, thumb }: { shape: OpeningShape; thumb?: string }) {
  if (shape === "picture" || shape === "video") return <Media video={shape === "video"} thumb={thumb} />;
  if (shape === "text")
    return (
      <Paper>
        <div className="min-h-0 flex-1 px-7 py-6 max-md:px-4">
          <SkeletonLines lines={9} first="h-3" rest="h-3" />
        </div>
      </Paper>
    );
  if (shape === "table")
    return (
      <Paper>
        <div className="min-h-0 flex-1 overflow-hidden">
          {Array.from({ length: 9 }, (_, r) => (
            <div key={r} className={cn("flex h-10 items-center gap-8 border-b border-line px-4", r === 0 && "bg-paper")}>
              {CELLS.map((_, c) => (
                <Skeleton key={c} className={cn(r === 0 ? "h-2.5" : "h-3", c === 0 ? "w-6" : CELLS[(r + c) % CELLS.length], c > 2 && "max-md:hidden")} />
              ))}
            </div>
          ))}
        </div>
      </Paper>
    );
  if (shape === "page")
    return (
      <LoadingRegion label={LABEL} className="flex min-h-0 w-full flex-1 bg-sunken p-6 max-md:p-0">
        <div className="flex min-h-0 flex-1 justify-center overflow-hidden rounded-lg border border-line bg-surface p-6 shadow-sm max-md:rounded-none max-md:border-0 max-md:p-4">
          <div className="w-full max-w-[640px]">
            <Skeleton className="h-5 w-1/2" />
            <SkeletonLines lines={10} first="h-3" rest="h-3" className="mt-6" />
          </div>
        </div>
      </LoadingRegion>
    );
  if (shape === "audio")
    return (
      <LoadingRegion
        label={LABEL}
        className="mx-auto flex w-full max-w-[960px] items-center gap-8 px-12 py-12 max-lg:px-6 max-md:flex-col max-md:items-stretch max-md:gap-6 max-md:px-4 max-md:py-6"
      >
        <Skeleton className="size-[220px] shrink-0 rounded-[16px] max-md:size-40 max-md:self-center" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-2.5 w-12" />
          <Skeleton className="mt-3 h-7 w-3/5" />
          <Skeleton className="mt-3 h-3 w-40" />
          <Skeleton className="mt-9 h-2 w-full rounded-full" />
          <Skeleton className="mt-8 size-[52px] rounded-full max-md:mx-auto" />
        </div>
      </LoadingRegion>
    );
  return (
    <LoadingRegion label={LABEL} className="mx-auto flex min-h-0 w-full max-w-[520px] flex-1 flex-col items-center justify-center px-4 py-10">
      <Skeleton className="h-[150px] w-[120px] rounded-[10px_26px_10px_10px]" />
      <Skeleton className="mt-6 h-6 w-64 max-w-full" />
      <Skeleton className="mt-3 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-6 h-12 w-40 rounded-md" />
      <Skeleton className="mt-7 h-[104px] w-full max-w-[320px] rounded-lg" />
    </LoadingRegion>
  );
}

// Stands in for the viewer until the file's details arrive: its bar, a stage shaped like the file, and the phone's action bar.
export function OpeningViewer({ frame, name, back, thumb }: { frame: string; name: string; back?: React.ReactNode; thumb?: string }) {
  const shape = openingShape(name);
  return (
    <div className={frame}>
      <header className="flex h-(--topbar-height) shrink-0 items-center gap-2 border-b border-line px-4 max-md:h-auto max-md:min-h-16 max-md:px-2 max-md:py-2">
        {back}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="m-0 ellipsis text-body font-semibold text-ink" title={name}>
            {name}
          </h1>
          <Skeleton className="mt-1 h-3 w-28" />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Stage key={thumb} shape={shape} thumb={hasSmallCopy(shape) ? thumb : undefined} />
      </div>
      <div aria-hidden="true" className="flex shrink-0 justify-around border-t border-line bg-surface px-2 pt-2 pb-[calc(12px+var(--safe-bottom))] md:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-14 rounded-md" />
        ))}
      </div>
    </div>
  );
}
