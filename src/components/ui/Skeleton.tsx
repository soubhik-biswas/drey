import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block rounded-[8px] bg-sunken", className)} />;
}

export function SkeletonRows({ rows = 5, label = "Loading", className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div role="status" className={cn("overflow-hidden rounded-lg border border-line bg-surface", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-(--row-height) items-center gap-3 border-t border-line px-4 first:border-t-0">
          <Skeleton className="size-9 rounded-[9px]" />
          <Skeleton className={cn("h-3", i % 3 === 0 ? "w-2/5" : i % 3 === 1 ? "w-3/5" : "w-1/3")} />
          <Skeleton className="ml-auto h-3 w-16 max-sm:hidden" />
        </div>
      ))}
    </div>
  );
}
