"use client";

import { useEffect, useState } from "react";
import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("preview-wait block rounded-[8px] bg-sunken", className)} />;
}

// A live region only speaks when its text changes after it is in the page, and a quick load should say nothing.
export function LoadingLabel({ label }: { label: string }) {
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSaid(true), 300);
    return () => window.clearTimeout(t);
  }, []);
  return <span className="sr-only">{said ? label : ""}</span>;
}

// A label of null leaves the speaking and the delay to a larger loading region around the rows.
export function SkeletonRows({ rows = 5, label = "Loading", className }: { rows?: number; label?: string | null; className?: string }) {
  return (
    <div role={label === null ? undefined : "status"} className={cn(label !== null && "wait-in", "overflow-hidden rounded-lg border border-line bg-surface", className)}>
      {label !== null && <LoadingLabel label={label} />}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-(--row-height) items-center gap-3 border-t border-line px-4 first-of-type:border-t-0">
          <Skeleton className="size-9 rounded-[9px]" />
          <Skeleton className={cn("h-3", i % 3 === 0 ? "w-2/5" : i % 3 === 1 ? "w-3/5" : "w-1/3")} />
          <Skeleton className="ml-auto h-3 w-16 max-sm:hidden" />
        </div>
      ))}
    </div>
  );
}
