import { LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, cardClass } from "@/components/ui";

export function SharedSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className={cardClass({ padding: "sm", className: "flex items-start gap-3" })}>
          <Skeleton className="size-9 shrink-0 rounded-[9px]" />
          <SkeletonLines lines={3} offset={i} first="h-3.5" rest="h-2.5" className="flex-1 py-0.5" />
        </div>
      ))}
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading shares" className="page-form flex flex-col gap-5">
      <PageHeaderSkeleton description />
      <SharedSkeleton label={null} />
    </LoadingRegion>
  );
}
