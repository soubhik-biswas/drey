"use client";

import { useEffect, useRef, useState } from "react";
import { formatDateTime, WALL_CLOCK } from "@/client/format";
import { look } from "@/client/media-shape";
import { Button, EmptyState, Icon, IconButton, Menu, Spinner, cn, type IconName, type MenuEntry } from "@/components/ui";
import { useSingleDialog } from "@/components/ui/dialog-stack";
import { VideoBox } from "@/components/viewer/VideoBox";
import type { ViewerItem } from "./types";

const SLIDE_MS = 5000;
const PREVIEW_LIMIT = 60 * 1024 ** 2;

export type AlbumViewerProps = {
  title: string;
  items: ViewerItem[];
  index: number;
  playing?: boolean;
  onIndex: (i: number) => void;
  onClose: () => void;
  onPlayingChange?: (on: boolean) => void;
  fileUrl: (item: ViewerItem) => string;
  previewUrl: (item: ViewerItem) => string;
  thumbUrl?: (item: ViewerItem) => string;
  downloadUrl?: (item: ViewerItem) => string | null;
  menu?: (item: ViewerItem) => MenuEntry[];
  archivedHint?: React.ReactNode;
};

function BarButton({ icon, label, onClick, href, disabled, pressed }: { icon: IconName; label: string; onClick?: () => void; href?: string; disabled?: boolean; pressed?: boolean }) {
  const cls =
    "inline-flex min-h-11 min-w-14 flex-col items-center justify-center gap-1 rounded-md px-2 text-[11px]/[14px] font-semibold text-ink hover:bg-sunken disabled:opacity-45 aria-pressed:text-link";
  const inner = (
    <>
      <Icon name={icon} size={22} />
      {label}
    </>
  );
  if (href)
    return (
      <a href={href} className={cls}>
        {inner}
      </a>
    );
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={pressed} className={cls}>
      {inner}
    </button>
  );
}

type StageProps = Pick<AlbumViewerProps, "fileUrl" | "previewUrl" | "thumbUrl" | "downloadUrl" | "archivedHint"> & { item: ViewerItem };

type Urls = Pick<AlbumViewerProps, "fileUrl" | "previewUrl" | "thumbUrl">;

const firstSrc = (item: ViewerItem, p: Urls) => (item.kind === "image" && item.size <= PREVIEW_LIMIT ? p.previewUrl(item) : p.fileUrl(item));

// What has to be on hand before an item takes the stage: the picture itself, or a video's still picture.
const needs = (item: ViewerItem, p: Urls) => (item.archived ? null : item.kind === "image" ? firstSrc(item, p) : item.thumb && p.thumbUrl ? p.thumbUrl(item) : null);

function Opening({ video }: { video?: boolean }) {
  return (
    <span role="status" className="wait-in absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-paper/85 px-3 py-1.5 text-caption text-ink shadow-sm">
      <Spinner size={14} />
      Opening the {video ? "video" : "picture"}
    </span>
  );
}

// How long the picture on screen may stay there while a large one downloads, before the stage moves on anyway.
const HOLD = 8000;
const POSTER_HOLD = 1200;
const holdFor = (item: ViewerItem) => (item.kind === "image" ? HOLD : POSTER_HOLD);

// The picture on screen stays there until the next one can be drawn, so stepping never passes through an empty stage.
function Stage(props: StageProps) {
  const { item } = props;
  const [showing, setShowing] = useState(item);
  const target = needs(item, props);
  useEffect(() => {
    if (!target) return setShowing(item);
    let live = true;
    void look(target, holdFor(item)).then(() => live && setShowing(item));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, target]);
  const waiting = showing.id !== item.id;
  return (
    <>
      <Shown {...props} item={waiting ? showing : item} />
      {waiting && <Opening video={item.kind === "video"} />}
    </>
  );
}

function Shown({ item, fileUrl, previewUrl, thumbUrl, downloadUrl, archivedHint }: StageProps) {
  const first = firstSrc(item, { fileUrl, previewUrl });
  const [src, setSrc] = useState(first);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setSrc(first);
    setFailed(false);
  }, [first]);

  if (item.archived) {
    return (
      <EmptyState
        pose="frozen"
        size="compact"
        drawKey="album-archived"
        title="This one is in Archive"
        description={archivedHint ?? "Files in Archive or Deep freeze need to be brought back before they open."}
      />
    );
  }
  if (failed) {
    const dl = downloadUrl?.(item);
    return (
      <EmptyState
        pose="confused"
        size="compact"
        drawKey="album-fail"
        title="Can’t show this one here"
        description={item.kind === "video" ? "This browser can’t play this video format." : "This browser can’t show this photo format."}
        actions={
          dl ? (
            <Button size="sm" icon="download" href={dl}>
              Download it
            </Button>
          ) : undefined
        }
      />
    );
  }
  if (item.kind === "video") {
    return (
      <VideoBox key={item.id} url={src} poster={item.thumb && thumbUrl ? thumbUrl(item) : undefined} onFail={() => setFailed(true)}>
        This browser can’t play this video.
      </VideoBox>
    );
  }
  return (
    <>
      <img
        src={src}
        alt={item.name}
        className="max-h-full min-h-0 max-w-full rounded-sm object-contain max-md:rounded-none"
        onLoad={() => setShown(src)}
        onError={() => (src !== fileUrl(item) ? setSrc(fileUrl(item)) : setFailed(true))}
      />
      {shown !== src && <Opening />}
    </>
  );
}

export function AlbumViewer(props: AlbumViewerProps) {
  const { title, items, index, playing = false, onIndex, onClose, onPlayingChange, fileUrl, previewUrl, thumbUrl, downloadUrl, menu } = props;
  const item = items[Math.min(index, items.length - 1)];
  const closeRef = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;

  useSingleDialog(true, onClose);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = overflow;
      back?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [role=menu]")) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && hasPrev) onIndex(index - 1);
      if (e.key === "ArrowRight" && hasNext) onIndex(index + 1);
      if (e.key === "Home" && hasPrev) (e.preventDefault(), onIndex(0));
      if (e.key === "End" && hasNext) (e.preventDefault(), onIndex(items.length - 1));
      const space = e.key === " " && !(e.target as HTMLElement)?.closest("button, a, video");
      if ((space || e.key === "k" || e.key === "K") && onPlayingChange && items.length > 1 && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        onPlayingChange(!playing);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, hasPrev, hasNext, onIndex, onClose, onPlayingChange, playing, items.length]);

  useEffect(() => {
    if (!playing) return;
    if (!hasNext) {
      onPlayingChange?.(false);
      return;
    }
    const t = setTimeout(() => onIndex(index + 1), item?.kind === "video" ? SLIDE_MS * 2 : SLIDE_MS);
    return () => clearTimeout(t);
  }, [playing, index, hasNext, item?.kind, onIndex, onPlayingChange]);

  useEffect(() => {
    const next = items[index + 1];
    const ahead = next && needs(next, { fileUrl, previewUrl, thumbUrl });
    if (ahead) void look(ahead, holdFor(next));
  }, [index, items, previewUrl, fileUrl, thumbUrl]);

  if (!item) return null;
  const dl = downloadUrl?.(item) ?? null;
  const entries = menu?.(item) ?? [];

  return (
    <div role="dialog" aria-modal="true" aria-label={`${title}: ${item.name}`} className="fixed inset-0 z-(--layer-viewer) flex flex-col bg-paper pt-safe px-safe motion-safe:animate-fade-in">
      <header className="flex h-(--topbar-height) shrink-0 items-center gap-2 border-b border-line px-4 max-md:px-2">
        <IconButton ref={closeRef} icon="arrow-l" label={`Back to ${title}`} onClick={onClose} />
        <div className="min-w-0 flex-1 px-1">
          <h2 className="m-0 ellipsis text-body font-semibold text-ink" title={item.name}>
            {item.name}
          </h2>
          <p className="ellipsis text-caption text-muted">
            {index + 1} of {items.length.toLocaleString("en-GB")} · {formatDateTime(item.at, WALL_CLOCK)}
          </p>
        </div>
        <p className="sr-only" aria-live="polite">
          {playing ? "Slideshow playing" : ""}
        </p>
        <div className="flex items-center gap-1 max-md:hidden">
          {items.length > 1 && (
            <IconButton icon={playing ? "pause" : "play"} label={playing ? "Pause slideshow" : "Play slideshow"} shortcut="K" aria-pressed={playing} onClick={() => onPlayingChange?.(!playing)} />
          )}
          {dl && <IconButton icon="download" label="Download" href={dl} />}
          {entries.length > 0 && <Menu trigger={<IconButton icon="more" label="More options" />} items={entries} align="end" />}
        </div>
        {entries.length > 0 && (
          <div className="md:hidden">
            <Menu trigger={<IconButton icon="more" label="More options" />} items={entries} align="end" />
          </div>
        )}
      </header>

      <div
        className="flex min-h-0 flex-1 items-center justify-center gap-6 p-6 max-md:p-0"
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
          if (dx > 0 && hasPrev) onIndex(index - 1);
          if (dx < 0 && hasNext) onIndex(index + 1);
        }}
      >
        <IconButton icon="chev-l" label="Previous" shortcut="←" variant="outline" disabled={!hasPrev} onClick={() => onIndex(index - 1)} className={cn("shrink-0 max-md:hidden", !hasPrev && "invisible")} />
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 items-center justify-center">
          <Stage item={item} fileUrl={fileUrl} previewUrl={previewUrl} thumbUrl={thumbUrl} downloadUrl={downloadUrl} archivedHint={props.archivedHint} />
        </div>
        <IconButton icon="chev-r" label="Next" shortcut="→" variant="outline" disabled={!hasNext} onClick={() => onIndex(index + 1)} className={cn("shrink-0 max-md:hidden", !hasNext && "invisible")} />
      </div>

      <nav aria-label="Photo actions" className="flex shrink-0 justify-around border-t border-line bg-surface px-6 pt-2 pb-[calc(12px+var(--safe-bottom))] md:hidden">
        <BarButton icon="chev-l" label="Previous" disabled={!hasPrev} onClick={() => onIndex(index - 1)} />
        {items.length > 1 && <BarButton icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Slideshow"} pressed={playing} onClick={() => onPlayingChange?.(!playing)} />}
        {dl && <BarButton icon="download" label="Save" href={dl} />}
        <BarButton icon="chev-r" label="Next" disabled={!hasNext} onClick={() => onIndex(index + 1)} />
      </nav>
    </div>
  );
}
