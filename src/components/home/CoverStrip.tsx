"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiUrl } from "@/client/api";
import { formatDay } from "@/client/format";
import { Icon, cn } from "@/components/ui";
import { coverCaption, coverHref, coverOpen, hiddenOnPhone, stripColumns } from "./cover";
import type { HomeCover } from "./types";

function Picture({ bucketId, fileKey, className }: { bucketId: number; fileKey: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("min-h-0 overflow-hidden bg-sunken", className)}>
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={apiUrl("/thumb", { bucket: bucketId, key: fileKey })}
          alt=""
          decoding="async"
          onError={() => setFailed(true)}
          className="size-full object-cover transition-transform duration-[400ms] ease-drey motion-safe:group-hover:scale-[1.03] motion-reduce:transition-none"
        />
      )}
    </div>
  );
}

export function CoverStrip({ cover }: { cover: HomeCover }) {
  const [day, setDay] = useState("");
  useEffect(() => setDay(formatDay(cover.at)), [cover.at]);
  const count = cover.pictures.length;

  return (
    <section aria-labelledby="home-cover-title" className="mb-4">
      <Link href={coverHref(cover)} className="group relative block overflow-hidden rounded-lg no-underline">
        <div className={cn("grid h-60 gap-1.5 sm:h-[220px]", stripColumns(count))}>
          {cover.pictures.map((p, i) => (
            <Picture key={`${p.bucketId}:${p.key}`} bucketId={p.bucketId} fileKey={p.key} className={hiddenOnPhone(count, i) ? "max-sm:hidden" : undefined} />
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 bg-[linear-gradient(to_top,rgba(15,19,26,.9),rgba(15,19,26,.74)_calc(100%_-_48px),transparent)] px-4 pt-12 pb-3.5 text-[#FFFFFF]">
          <div className="min-w-0 flex-1">
            <h2 id="home-cover-title" className="text-h3 ellipsis">
              {cover.name}
            </h2>
            <p className="text-small [overflow-wrap:anywhere]">{coverCaption(cover, day)}</p>
          </div>
          <span className="inline-flex min-h-10 shrink-0 items-center rounded-md bg-[#FFFFFF] px-3.5 text-body font-semibold text-[#141B2B] transition-colors duration-(--duration-quick) ease-drey group-hover:bg-[#EFECE5] max-sm:sr-only">
            {coverOpen(cover)}
          </span>
          <Icon name="chev-r" size={20} className="mb-1 sm:hidden" />
        </div>
      </Link>
    </section>
  );
}
