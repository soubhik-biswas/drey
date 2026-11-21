import Link from "next/link";
import { memo } from "react";
import { Icon, FileIcon, fileKind } from "@/components/ui";
import { apiUrl } from "@/client/api";
import { fileHref, formatDateTime } from "@/client/format";
import { TagDots, type TagInfo } from "@/components/tags/TagParts";

export type PhotoItem = { key: string; name: string; kind: string; at: number; thumb: boolean; bucketId: number; bucketName: string; tags?: number[] };

export const PhotoTile = memo(function PhotoTile({ item, tags }: { item: PhotoItem; tags?: Map<number, TagInfo> }) {
  const ext = item.name.includes(".") ? item.name.split(".").pop()?.toUpperCase() : undefined;
  const video = item.kind === "video";
  return (
    <Link
      href={fileHref(item.bucketName, item.key)}
      title={`${item.key} · ${formatDateTime(item.at)}`}
      className="group relative block aspect-square overflow-hidden rounded-xs bg-sunken"
    >
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })}
          alt={item.name}
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-opacity duration-(--duration-quick) ease-drey group-hover:opacity-90"
        />
      ) : (
        <span className="flex size-full flex-col items-center justify-center gap-1.5 text-muted">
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
          className="pointer-events-none absolute bottom-1.5 left-1.5 h-4 rounded-full bg-surface/90 px-1.5 sm:bottom-2 sm:left-2"
        />
      ) : null}
      {video && (
        <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-ink/70 text-paper sm:top-2 sm:right-2">
          <Icon name="play" size={12} />
          <span className="sr-only">Video</span>
        </span>
      )}
    </Link>
  );
});
