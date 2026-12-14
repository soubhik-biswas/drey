import { LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading clean up">
      <PageHeaderSkeleton description />
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {["w-32", "w-28", "w-20", "w-28", "w-28", "w-28"].map((w, i) => (
          <Skeleton key={i} className={`h-8 rounded-full ${w}`} />
        ))}
      </div>
      <div className="mt-5">
        <SkeletonRows rows={5} label={null} />
      </div>
    </LoadingRegion>
  );
}
