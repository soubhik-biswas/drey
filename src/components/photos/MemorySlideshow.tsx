"use client";

import { useMemo, useState } from "react";
import { apiUrl } from "@/client/api";
import { fileHref } from "@/client/format";
import { duration, gsap, reducedMotion } from "@/client/motion";
import { AlbumViewer } from "@/components/albums/AlbumViewer";
import type { ViewerItem } from "@/components/albums/types";
import type { MemoryItem } from "./Memories";
import { OPEN_FILE } from "@/components/library/file-menu";

// The cover grows to where the slideshow shows it, keeping its shape, before the slideshow takes over.
export function growFrom(cover: HTMLElement | null, open: () => void) {
  if (!cover || reducedMotion()) return open();
  const r = cover.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!r.width || !r.height || r.bottom <= 0 || r.top >= vh) return open();
  const scale = Math.min(vw / r.width, vh / r.height);
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.className = "pointer-events-none fixed inset-0 z-50";
  const back = document.createElement("div");
  back.className = "absolute inset-0 bg-paper";
  const ghost = cover.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", transformOrigin: "0 0" });
  layer.append(back, ghost);
  document.body.append(layer);
  const finish = () => {
    open();
    gsap.to(layer, { opacity: 0, duration: duration.instant, ease: "exit", delay: 0.05, onComplete: () => layer.remove() });
  };
  gsap
    .timeline({ onComplete: finish, onInterrupt: () => layer.remove() })
    .fromTo(back, { opacity: 0 }, { opacity: 1, duration: duration.sheet, ease: "drey" }, 0)
    .to(ghost, { x: (vw - r.width * scale) / 2 - r.left, y: (vh - r.height * scale) / 2 - r.top, scale, duration: duration.sheet, ease: "drey" }, 0);
}

export function MemorySlideshow({ title, items, onClose }: { title: string; items: MemoryItem[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(items.length > 1);
  const viewerItems = useMemo<ViewerItem[]>(
    () => items.map((i, n) => ({ id: n, name: i.name, kind: i.kind === "video" ? "video" : "image", at: i.at, thumb: i.thumb, archived: !!i.archived, size: i.size })),
    [items],
  );
  const of = (v: ViewerItem) => items[v.id];
  return (
    <AlbumViewer
      title={title}
      items={viewerItems}
      index={index}
      playing={playing}
      onPlayingChange={setPlaying}
      onIndex={setIndex}
      onClose={onClose}
      fileUrl={(v) => apiUrl("/download", { bucket: of(v).bucketId, key: of(v).key, inline: 1 })}
      previewUrl={(v) => apiUrl("/preview", { bucket: of(v).bucketId, key: of(v).key })}
      thumbUrl={(v) => apiUrl("/thumb", { bucket: of(v).bucketId, key: of(v).key })}
      downloadUrl={(v) => apiUrl("/download", { bucket: of(v).bucketId, key: of(v).key })}
      menu={(v) => [{ label: OPEN_FILE, icon: "external", href: fileHref(of(v).bucketName, of(v).key) }]}
      archivedHint="Open it in its folder to bring it back from Archive. That takes minutes to hours."
    />
  );
}
