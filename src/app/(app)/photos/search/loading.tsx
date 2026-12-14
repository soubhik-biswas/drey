import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export const SEARCH_GRID = "grid grid-cols-3 gap-0.5 sm:grid-cols-5 sm:gap-1 md:grid-cols-6 xl:grid-cols-8";

export function PhotoResultsSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className={SEARCH_GRID}>
      {Array.from({ length: 24 }, (_, n) => (
        <Skeleton key={n} className="aspect-square rounded-xs" />
      ))}
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading photo search">
      <PageHeaderSkeleton description />
      <Skeleton className="mt-5 h-10 w-full max-w-[560px] rounded-md pointer-coarse:h-11" />
      <div className="mt-4 flex items-center gap-2">
        {["w-36", "w-20", "w-20"].map((w, i) => (
          <Skeleton key={i} className={`h-8 rounded-full ${w}`} />
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-10 w-full rounded-md" />
          </div>
        ))}
      </div>
      <div className="mt-5 mb-3 flex min-h-10 items-center">
        <Skeleton className="h-3.5 w-32" />
      </div>
      <PhotoResultsSkeleton label={null} />
    </LoadingRegion>
  );
}
