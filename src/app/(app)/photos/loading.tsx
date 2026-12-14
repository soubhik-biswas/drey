import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export const PHOTO_GRID = "grid grid-cols-4 gap-0.5 sm:grid-cols-6 sm:gap-1 md:grid-cols-8 xl:grid-cols-10";

export function PhotoGridSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <Skeleton className="mt-1.5 mb-2 h-5 w-40" />
      <div className={PHOTO_GRID}>
        {Array.from({ length: 30 }, (_, n) => (
          <Skeleton key={n} className="aspect-square rounded-xs" />
        ))}
      </div>
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading photos">
      <PageHeaderSkeleton description actions={2} />
      <div className="mt-5 mb-3 flex items-center gap-2">
        {["w-16", "w-24", "w-20"].map((w) => (
          <Skeleton key={w} className={`h-8 rounded-full ${w}`} />
        ))}
      </div>
      <PhotoGridSkeleton label={null} />
    </LoadingRegion>
  );
}
