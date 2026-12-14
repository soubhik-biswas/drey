import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export function TagsBodySkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="grid gap-4">
        <Skeleton className="h-44 w-full rounded-lg" />
        <Skeleton className="h-44 w-full rounded-lg" />
      </div>
      <Skeleton className="h-96 w-full rounded-lg" />
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading tags and smart folders" className="page-wide">
      <PageHeaderSkeleton description />
      <TagsBodySkeleton label={null} />
    </LoadingRegion>
  );
}
