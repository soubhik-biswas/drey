import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export const PLACE_GRID = "grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6 lg:gap-4";

export function PlacePhotosSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className={`mt-6 ${PLACE_GRID}`}>
      {Array.from({ length: 18 }, (_, n) => (
        <Skeleton key={n} className="aspect-square rounded-xs" />
      ))}
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading this place">
      <PageHeaderSkeleton breadcrumbs description title="w-48" />
      <PlacePhotosSkeleton label={null} />
    </LoadingRegion>
  );
}
