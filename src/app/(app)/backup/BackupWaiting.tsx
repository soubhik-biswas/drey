import { LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, cardClass } from "@/components/ui";

// A computer is shown the code to scan and a phone the backup settings, so each waits in its own shape.
export function BackupWaiting({ label = "Loading backup settings" }: { label?: string | null }) {
  return (
    <LoadingRegion label={label}>
      <div className={cardClass({ padding: "lg", className: "mt-6 flex flex-col items-center pointer-coarse:hidden" })}>
        <Skeleton className="size-[184px] rounded-md" />
        <Skeleton className="mt-6 h-4 w-52 max-w-full" />
        <Skeleton className="mt-3.5 h-3 w-80 max-w-full" />
        <Skeleton className="mt-2 h-3 w-64 max-w-full" />
        <Skeleton className="mt-5 h-10 w-64 max-w-full rounded-md" />
      </div>
      <div className="pointer-fine:hidden">
        <div className="mt-4 flex justify-center">
          <Skeleton className="size-[100px] rounded-full" />
        </div>
        <div className={cardClass({ padding: "none", className: "mt-4 px-4" })}>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-t border-line py-3.5 first:border-t-0">
              <SkeletonLines lines={2} offset={i} first="h-3.5" rest="h-2.5" className="flex-1 py-[3px]" />
              <Skeleton className="h-[22px] w-9 shrink-0 rounded-full" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-5 h-12 w-full rounded-[12px]" />
      </div>
    </LoadingRegion>
  );
}

export function BackupPageWaiting() {
  return (
    <LoadingRegion label="Loading Phone backup" className="page-form">
      <PageHeaderSkeleton description />
      <BackupWaiting label={null} />
    </LoadingRegion>
  );
}
