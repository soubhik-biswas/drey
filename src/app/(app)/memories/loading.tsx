import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export function MemoryCardsSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((n) => (
        <div key={n} className="overflow-hidden rounded-lg border border-line bg-surface">
          <Skeleton className="h-[240px] w-full rounded-none max-sm:h-[200px]" />
          <div className="p-4">
            <Skeleton className="h-6 w-48 max-w-full" />
            <Skeleton className="mt-2 h-3 w-56 max-w-full" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading memories">
      <PageHeaderSkeleton description />
      <MemoryCardsSkeleton label={null} />
    </LoadingRegion>
  );
}
