import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading search" className="flex w-full min-w-0 flex-col">
      <PageHeaderSkeleton title="w-32" />
      <Skeleton className="mb-3 h-12 w-full rounded-[12px]" />
      <div className="mb-5 flex gap-2 py-1">
        {["w-24", "w-24", "w-20"].map((w, i) => (
          <Skeleton key={i} className={`h-8 rounded-full ${w}`} />
        ))}
      </div>
    </LoadingRegion>
  );
}
