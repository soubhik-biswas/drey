import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export const PLACES_GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 max-sm:gap-3";

export function PlaceGridSkeleton({ label, className }: { label: string | null; className?: string }) {
  return (
    <LoadingRegion label={label} className={`${PLACES_GRID} ${className ?? ""}`}>
      {Array.from({ length: 6 }, (_, n) => (
        <div key={n} className="overflow-hidden rounded-lg border border-line bg-surface">
          <Skeleton className="aspect-[4/3] rounded-none" />
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-40" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading places">
      <PageHeaderSkeleton description />
      <PlaceGridSkeleton label={null} className="mt-6" />
    </LoadingRegion>
  );
}
