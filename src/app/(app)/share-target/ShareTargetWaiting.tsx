import { FormSkeleton, LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, cardClass, cn } from "@/components/ui";

export function ShareTargetWaiting({ label = "Reading shared files" }: { label?: string | null }) {
  return (
    <LoadingRegion label={label}>
      <div className={cardClass({ padding: "none", className: "mt-6 overflow-hidden" })}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="flex h-5 flex-1 items-center">
            <Skeleton className="h-3.5 w-16" />
          </span>
          <Skeleton className="h-3 w-14" />
        </div>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={cn("flex min-h-(--row-height) items-center gap-3 px-4 py-2", i > 0 && "border-t border-line")}>
            <Skeleton className="size-9 shrink-0 rounded-[9px]" />
            <SkeletonLines lines={2} offset={i} first="h-3" rest="h-2.5" className="flex-1" />
          </div>
        ))}
      </div>
      <FormSkeleton fields={2} heading={false} submit={false} label={null} className="mt-4" />
      <Skeleton className="mt-5 h-12 w-full rounded-[12px]" />
    </LoadingRegion>
  );
}

export function ShareTargetPageWaiting() {
  return (
    <LoadingRegion label="Loading Save to Drey" className="page-form">
      <PageHeaderSkeleton description />
      <ShareTargetWaiting label={null} />
    </LoadingRegion>
  );
}
