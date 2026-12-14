"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { apiUrl } from "@/client/api";
import { softImage } from "@/client/soft-image";
import { FileIcon, cn, fileKind } from "@/components/ui";

export type StripItem = { key: string; thumb: boolean; bucketId: number; href: string };

function Thumb({ item, label }: { item: StripItem; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !item.thumb)
    return (
      <span role={label ? "img" : undefined} aria-label={label || undefined} className="grid size-full place-items-center">
        <FileIcon kind={fileKind(item.key)} size="sm" />
      </span>
    );
  return <img ref={softImage} src={apiUrl("/thumb", { bucket: item.bucketId, key: item.key })} alt={label} loading="lazy" draggable={false} className="size-full rounded-[8px] object-cover" onError={() => setFailed(true)} />;
}

const tile = "block size-14 overflow-hidden rounded-[8px] bg-sunken max-md:size-9";
const link = "hit-area relative block shrink-0 rounded-[8px] opacity-70 transition-opacity duration-(--duration-quick) ease-drey hover:opacity-100 focus-visible:opacity-100";
const nameOf = (k: string) => k.slice(k.lastIndexOf("/") + 1);

export function Filmstrip({ current, items }: { current: { bucketId: number; key: string }; items: StripItem[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const here = useRef<HTMLSpanElement>(null);
  const at = items.findIndex((i) => i.key === current.key && i.bucketId === current.bucketId);

  useLayoutEffect(() => {
    const box = strip.current;
    const item = here.current;
    if (box && item) box.scrollLeft = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  }, [current.bucketId, current.key, items.length]);

  return (
    <nav aria-label="Nearby files" className="shrink-0 py-4 max-md:py-6">
      <div
        ref={strip}
        className="relative flex items-center gap-2 overflow-x-auto overscroll-x-contain px-[calc(50%-28px)] py-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,transparent,#000_48px,#000_calc(100%-48px),transparent)] max-md:px-[calc(50%-18px)] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, i) => {
          if (i === at)
            return (
              <span key={`${item.bucketId}/${item.key}`} ref={here} aria-current="true" className={cn(tile, "shrink-0 ring-2 ring-link ring-offset-2 ring-offset-paper")}>
                <Thumb item={item} label={`Showing ${nameOf(item.key)}`} />
              </span>
            );
          const step = i === at - 1 ? "Previous: " : i === at + 1 ? "Next: " : "";
          return (
            <Link key={`${item.bucketId}/${item.key}`} href={item.href} aria-label={`${step}${nameOf(item.key)}`} tabIndex={step ? undefined : -1} className={link}>
              <span className={tile}>
                <Thumb item={item} label="" />
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
