"use client";

import { useState } from "react";
import { formatDateTime, WALL_CLOCK } from "@/client/format";
import { softImage } from "@/client/soft-image";
import { Avatar, FileIcon, Icon, StatusMark, cn } from "@/components/ui";
import type { ViewerItem } from "./types";

export const MEDIA_GRID = "grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9";

export function Thumb({ item, src, className }: { item: ViewerItem; src: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (src && item.thumb && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        ref={softImage}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
        className={cn("size-full bg-sunken object-cover", className)}
      />
    );
  }
  return (
    <span className={cn("flex size-full items-center justify-center bg-sunken text-muted", className)}>
      <FileIcon kind={item.kind === "video" ? "video" : "image"} size="sm" />
    </span>
  );
}

export function MediaTile({
  item,
  thumbSrc,
  onOpen,
  selecting,
  selected,
  onToggle,
  corner,
  by,
  fresh,
}: {
  item: ViewerItem;
  thumbSrc: string | null;
  onOpen: () => void;
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  corner?: React.ReactNode;
  by?: string | null;
  fresh?: boolean;
}) {
  const label = `${item.name}, ${item.kind === "video" ? "video" : "photo"}, ${formatDateTime(item.at, WALL_CLOCK)}${by ? `, added by ${by}` : ""}`;
  return (
    <div className={cn("group relative aspect-square overflow-hidden rounded-xs bg-sunken sm:rounded-sm", fresh && "motion-safe:animate-rise-in")}>
      <button
        type="button"
        onClick={selecting ? onToggle : onOpen}
        aria-label={label}
        aria-pressed={selecting ? !!selected : undefined}
        title={item.name}
        className={cn(
          "block size-full transition-opacity duration-(--duration-quick) ease-drey hover:opacity-90 focus-visible:z-10",
          selected && "opacity-80 outline-3 -outline-offset-3 outline-link",
        )}
      >
        <Thumb item={item} src={thumbSrc} />
      </button>
      {selecting && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1.5 left-1.5 inline-flex size-6 items-center justify-center rounded-full border-2 border-paper shadow-sm",
            selected ? "bg-link text-paper" : "bg-ink/30",
          )}
        >
          {selected && <Icon name="check" size={14} />}
        </span>
      )}
      {item.kind === "video" && (
        <span className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex size-6 items-center justify-center on-photo rounded-full">
          <Icon name="play" size={12} />
        </span>
      )}
      {(item.archived || (by && !selecting)) && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1">
          {by && !selecting && <Avatar name={by} size="sm" decorative className="border-2 border-paper shadow-sm" />}
          {item.archived && <StatusMark state="archive" />}
        </span>
      )}
      {corner && !selecting && <div className="absolute top-1.5 right-1.5 opacity-0 transition-opacity duration-(--duration-instant) ease-drey group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:hidden">{corner}</div>}
    </div>
  );
}
