"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, apiUrl } from "@/client/api";
import { formatDay } from "@/client/format";
import { Card, FileIcon, Icon } from "@/components/ui";
import type { PhotoItem } from "./PhotoTile";
import { softImage } from "@/client/soft-image";

export type MemoryItem = PhotoItem & { size: number; takenAt: number | null; camera: string | null; archived?: boolean };
export type MemoryGroup = { year: number; yearsAgo: number; count: number; items: MemoryItem[] };
export type MemoriesResp = { date: string; groups: MemoryGroup[]; off?: boolean; hidden?: number; hiddenYears?: number[] };

const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

export function memoryTitle(g: Pick<MemoryGroup, "yearsAgo">) {
  if (g.yearsAgo === 1) return "One year ago today";
  return `${WORDS[g.yearsAgo] ?? g.yearsAgo.toLocaleString("en-GB")} years ago today`;
}

export function memoryDay(date: string, year: number) {
  const [, m, d] = date.split("-").map(Number);
  return new Date(year, m - 1, d, 12).getTime();
}

export function memoryNote(date: string, g: MemoryGroup) {
  const allPhotos = g.items.every((i) => i.kind === "image");
  const noun = g.count === 1 ? (allPhotos ? "photo" : "video") : allPhotos ? "photos" : "photos and videos";
  return `${formatDay(memoryDay(date, g.year))} · ${g.count.toLocaleString("en-GB")} ${noun}`;
}

export function dayAndMonth(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(memoryDay(date, 2000));
}

export function MemoryCover({ group, className }: { group: MemoryGroup; className?: string }) {
  const cover = group.items.find((i) => i.thumb);
  if (!cover)
    return (
      <span className={"flex items-center justify-center bg-sunken text-muted " + (className ?? "")}>
        <FileIcon kind={group.items[0]?.kind === "video" ? "video" : "image"} />
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={softImage} src={apiUrl("/thumb", { bucket: cover.bucketId, key: cover.key })} alt="" loading="lazy" decoding="async" className={"object-cover " + (className ?? "")} />
  );
}

export function MemoriesCard({ className }: { className?: string }) {
  const [data, setData] = useState<MemoriesResp | null>(null);
  useEffect(() => {
    let live = true;
    api<MemoriesResp>("/memories?perYear=12").then(
      (r) => live && setData(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (!data?.groups.length) return null;
  const shown = data.groups.slice(0, 3);
  return (
    <Card as="section" padding="none" aria-labelledby="memories-title" className={"px-5 pt-4 pb-4 max-sm:px-4 motion-safe:animate-rise-in " + (className ?? "")}>
      <div className="flex items-baseline gap-3">
        <h2 id="memories-title" className="flex-1 text-h3 text-ink">
          On this day
        </h2>
        <Link href="/memories" className="hit-area text-small font-semibold">
          All memories
        </Link>
      </div>
      <p className="text-small text-muted">Photos taken on {dayAndMonth(data.date)} in earlier years.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-3">
        {shown.map((g) => (
          <li key={g.year}>
            <Link href={`/memories#y${g.year}`} className="group flex items-center gap-3 rounded-md p-1.5 text-ink no-underline hover:bg-sunken">
              <MemoryCover group={g} className="size-14 shrink-0 rounded-sm" />
              <span className="min-w-0">
                <span className="block font-semibold ellipsis">{memoryTitle(g)}</span>
                <span className="block text-small text-muted ellipsis">
                  {g.year} · {g.count.toLocaleString("en-GB")} {g.count === 1 ? "item" : "items"}
                </span>
              </span>
              <Icon name="chev-r" size={16} className="ml-auto shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
