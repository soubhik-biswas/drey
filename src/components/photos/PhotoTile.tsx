import Link from "next/link";
import { memo } from "react";
import { Icon, FileIcon, cn, fileKind } from "@/components/ui";
import { apiUrl } from "@/client/api";
import { flightId } from "@/client/flight";
import { fileHref, formatDateTime, WALL_CLOCK } from "@/client/format";
import { listHref, type ListId } from "@/client/opened-list";
import { TagDots, type TagInfo } from "@/components/tags/TagParts";
import { noteTile } from "@/components/library/tile-flight";
import { softImage } from "@/client/soft-image";

export type PhotoItem = { key: string; name: string; kind: string; at: number; thumb: boolean; previewPending?: boolean; bucketId: number; bucketName: string; tags?: number[] };

export const photoId = (i: { bucketId: number; key: string }) => `${i.bucketId}\0${i.key}`;

export const PhotoTile = memo(function PhotoTile({
  item,
  tags,
  selecting,
  selected,
  onToggle,
  undated,
  from,
}: {
  item: PhotoItem;
  tags?: Map<number, TagInfo>;
  selecting?: boolean;
  selected?: boolean;
  onToggle?: (item: PhotoItem) => void;
  undated?: boolean;
  from?: ListId;
}) {
  const title = undated ? item.key : `${item.key} · ${formatDateTime(item.at, WALL_CLOCK)}`;
  const ext = item.name.includes(".") ? item.name.split(".").pop()?.toUpperCase() : undefined;
  const video = item.kind === "video";
  const body = (
    <>
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={softImage}
          src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })}
          alt={item.name}
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-opacity duration-(--duration-quick) ease-drey group-hover:opacity-90"
        />
      ) : (
        <span className={cn("flex size-full flex-col items-center justify-center gap-1.5 text-muted", item.previewPending && "preview-wait")}>
          <FileIcon kind={video ? "video" : fileKind(item.name)} size="sm" />
          <span className="text-label tracking-[0.06em] uppercase max-sm:hidden" aria-hidden>
            {video ? "Video" : ext}
          </span>
          <span className="sr-only">{item.name}</span>
        </span>
      )}
      {tags && item.tags?.length ? (
        <TagDots
          ids={item.tags}
          tags={tags}
          className="pointer-events-none absolute bottom-1.5 left-1.5 on-photo h-4 rounded-full px-1.5 sm:bottom-2 sm:left-2"
        />
      ) : null}
      {video && (
        <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center on-photo rounded-full sm:top-2 sm:right-2">
          <Icon name="play" size={12} />
          <span className="sr-only">Video</span>
        </span>
      )}
    </>
  );
  if (selecting) {
    return (
      <button
        type="button"
        aria-pressed={!!selected}
        title={title}
        onClick={() => onToggle?.(item)}
        className={cn("group relative block aspect-square w-full overflow-hidden rounded-xs bg-sunken", selected && "outline-3 -outline-offset-3 outline-link")}
      >
        {body}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1.5 left-1.5 inline-flex size-6 items-center justify-center rounded-full border-2 border-paper shadow-sm",
            selected ? "bg-link text-paper" : "bg-ink/30",
          )}
        >
          {selected && <Icon name="check" size={14} />}
        </span>
      </button>
    );
  }
  return (
    <Link
      href={from ? listHref(item, from) : fileHref(item.bucketName, item.key)}
      title={title}
      data-flight-id={flightId(item.bucketName, item.key)}
      onClick={noteTile}
      className="group relative block aspect-square overflow-hidden rounded-xs bg-sunken"
    >
      {body}
    </Link>
  );
});
