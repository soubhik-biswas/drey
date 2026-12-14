"use client";

import { useEffect, useRef, useState } from "react";
import { FileIcon, Icon, cn } from "@/components/ui";
import { softImage } from "@/client/soft-image";
import { FOLDER_TINT, badgeFor, coverKind, folderMark } from "./folder-cover";
import type { Folder, FolderColor, FolderLook } from "./types";

export const FOLDER_EDGE: Record<FolderColor, string> = {
  files: "border-group-files/45",
  photos: "border-group-photos/45",
  sharing: "border-group-sharing/45",
  protect: "border-group-protect/45",
  manage: "border-group-manage/45",
};

export function FolderMark({ look, size = "md" }: { look: FolderLook | undefined; size?: "sm" | "md" }) {
  const mark = folderMark(look);
  const md = size === "md";
  return (
    <span aria-hidden="true" className={cn("inline-flex shrink-0 items-center justify-center leading-none", md ? "size-9 rounded-[9px] text-[19px]" : "size-7 rounded-[7px] text-[15px]", mark.tint)}>
      {mark.emoji ?? <Icon name="folder" size={md ? 18 : 16} />}
    </span>
  );
}

const MOSAIC = ["", "grid-rows-1", "grid-cols-2 grid-rows-1", "grid-cols-2 grid-rows-2", "grid-cols-2 grid-rows-2"];
const STEP = 700;
const frame = "relative size-16 shrink-0 overflow-hidden rounded-[10px]";

export function FolderCover({ folder, thumbUrl }: { folder: Pick<Folder, "covers" | "kinds" | "look">; thumbUrl: (key: string) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [armed, setArmed] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const covers = (folder.covers ?? []).filter((k) => !failed.has(k));
  const kind = coverKind(folder, covers.length);
  const cycles = kind === "photos" && covers.length > 1;
  const count = covers.length;

  // The whole card is the hover target, so the cover listens on the card it sits in.
  useEffect(() => {
    const card = ref.current?.closest<HTMLElement>("[data-key]");
    if (!card || !cycles) return;
    let timer = 0;
    const calm = () => !window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = () => {
      if (timer || calm()) return;
      setArmed(true);
      setAt(0);
      timer = window.setInterval(() => setAt((n) => ((n ?? 0) + 1) % count), STEP);
    };
    const stop = () => {
      window.clearInterval(timer);
      timer = 0;
      setAt(null);
    };
    const enter = (e: PointerEvent) => {
      if (e.pointerType === "mouse") start();
    };
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) start();
    };
    const blur = (e: FocusEvent) => {
      if (!(e.relatedTarget instanceof Node && card.contains(e.relatedTarget)) && !card.matches(":hover")) stop();
    };
    card.addEventListener("pointerenter", enter);
    card.addEventListener("pointerleave", stop);
    card.addEventListener("focusin", focus);
    card.addEventListener("focusout", blur);
    return () => {
      stop();
      card.removeEventListener("pointerenter", enter);
      card.removeEventListener("pointerleave", stop);
      card.removeEventListener("focusin", focus);
      card.removeEventListener("focusout", blur);
    };
  }, [cycles, count]);

  const fail = (key: string) => setFailed((prev) => new Set(prev).add(key));
  const tint = FOLDER_TINT[folder.look?.color ?? "files"];

  if (kind === "emoji")
    return (
      <span ref={ref} aria-hidden="true" className={cn(frame, "flex items-center justify-center text-[28px] leading-none", tint)}>
        {folder.look?.emoji}
      </span>
    );
  if (kind === "tint" || kind === "plain")
    return (
      <span ref={ref} aria-hidden="true" className={cn(frame, "flex items-center justify-center", tint)}>
        <Icon name="folder" size={26} />
      </span>
    );
  if (kind === "kinds") {
    const kinds = (folder.kinds ?? []).slice(0, 4).map(badgeFor);
    return (
      <span ref={ref} aria-hidden="true" className={cn(frame, "bg-sunken", kinds.length > 1 ? "grid grid-cols-2 place-items-center p-1" : "flex items-center justify-center")}>
        {kinds.map((k, i) =>
          kinds.length > 1 ? (
            <span key={i} className="flex scale-75">
              <FileIcon kind={k} size="sm" />
            </span>
          ) : (
            <FileIcon key={i} kind={k} />
          ),
        )}
      </span>
    );
  }
  const shown = covers.slice(0, 4);
  return (
    <span ref={ref} aria-hidden="true" className={cn(frame, "grid gap-0.5 bg-sunken", MOSAIC[shown.length])}>
      {shown.map((key, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={softImage} key={key} src={thumbUrl(key)} alt="" loading="lazy" onError={() => fail(key)} className={cn("size-full min-h-0 bg-sunken object-cover", shown.length === 3 && i === 0 && "row-span-2")} />
      ))}
      {armed &&
        covers.map((key, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={key}
            src={thumbUrl(key)}
            alt=""
            onError={() => fail(key)}
            className={cn("absolute inset-0 size-full object-cover transition-opacity duration-(--duration-base) ease-drey", at === i ? "opacity-100" : "opacity-0")}
          />
        ))}
    </span>
  );
}
