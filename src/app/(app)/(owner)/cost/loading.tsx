import { CardSkeleton, LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, cardClass } from "@/components/ui";

export function CostSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className={cardClass()}>
          <Skeleton className="h-4 w-52 max-w-full" />
          <Skeleton className="mt-5 h-10 w-44 max-sm:h-8" />
          <SkeletonLines lines={3} first="h-3" className="mt-4" />
        </div>
        <div className="flex flex-col gap-4">
          <CardSkeleton lines={4} label={null} />
          <CardSkeleton lines={3} label={null} />
        </div>
      </div>
      <CardSkeleton lines={4} label={null} className="mt-4" />
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading the cost estimate" className="page-wide">
      <PageHeaderSkeleton description actions={["h-10 w-36", "h-10 w-20", "size-10"]} />
      <CostSkeleton label={null} />
    </LoadingRegion>
  );
}
