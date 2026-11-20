"use client";

import Link from "next/link";
import { useState } from "react";
import { apiUrl } from "@/client/api";
import { FileIcon, cn, fileKind } from "@/components/ui";

function Thumb({ bucketId, fileKey, label }: { bucketId: number; fileKey: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <span className="grid size-full place-items-center">
        <FileIcon kind={fileKind(fileKey)} size="sm" />
      </span>
    );
  return <img src={apiUrl("/thumb", { bucket: bucketId, key: fileKey })} alt={label} loading="lazy" className="size-full rounded-[8px] object-cover" onError={() => setFailed(true)} />;
}

const tile = "block size-14 overflow-hidden rounded-[8px] bg-sunken max-md:size-9";
const gap = "block size-14 shrink-0 max-md:size-9";
const link = "hit-area relative block shrink-0 rounded-[8px] opacity-70 transition-opacity duration-(--duration-quick) ease-drey hover:opacity-100";

export function Filmstrip({
  bucketId,
  current,
  prev,
  next,
  href,
}: {
  bucketId: number;
  current: string;
  prev: string | null;
  next: string | null;
  href: (key: string) => string;
}) {
  const nameOf = (k: string) => k.slice(k.lastIndexOf("/") + 1);
  return (
    <nav aria-label="Nearby files" className="flex shrink-0 items-center justify-center gap-2 py-4 max-md:py-6">
      {prev ? (
        <Link href={href(prev)} aria-label={`Previous: ${nameOf(prev)}`} className={link}>
          <span className={tile}>
            <Thumb key={prev} bucketId={bucketId} fileKey={prev} label="" />
          </span>
        </Link>
      ) : (
        <span aria-hidden="true" className={gap} />
      )}
      <span aria-current="true" className={cn(tile, "shrink-0 ring-2 ring-link ring-offset-2 ring-offset-paper")}>
        <Thumb key={current} bucketId={bucketId} fileKey={current} label={`Showing ${nameOf(current)}`} />
      </span>
      {next ? (
        <Link href={href(next)} aria-label={`Next: ${nameOf(next)}`} className={link}>
          <span className={tile}>
            <Thumb key={next} bucketId={bucketId} fileKey={next} label="" />
          </span>
        </Link>
      ) : (
        <span aria-hidden="true" className={gap} />
      )}
    </nav>
  );
}
