import { ListSkeleton, LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, cardClass } from "@/components/ui";

function CardTitle({ width, description }: { width: string; description?: boolean }) {
  return (
    <div className="mb-3">
      <div className="flex h-[1.625rem] items-center">
        <Skeleton className={`h-4 ${width}`} />
      </div>
      {description && (
        <div className="mt-0.5 flex h-5 items-center">
          <Skeleton className="h-3 w-72 max-w-full" />
        </div>
      )}
    </div>
  );
}

const METHOD_ROWS = { action: true, mark: "size-9 rounded-[9px]", row: "py-3", label: null, className: "border-t border-line" } as const;

export function AccountWaiting() {
  return (
    <LoadingRegion label="Loading your account">
      <PageHeaderSkeleton description />
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <div className={cardClass()}>
            <CardTitle width="w-36" />
            <ListSkeleton rows={2} {...METHOD_ROWS} />
          </div>
          <div className={cardClass()}>
            <CardTitle width="w-16" />
            <div className="flex items-center gap-4">
              <Skeleton className="size-12 shrink-0 rounded-full" />
              <SkeletonLines lines={2} first="h-4" rest="h-3" className="flex-1" />
              <Skeleton className="h-8 w-14 shrink-0 rounded-[8px]" />
            </div>
          </div>
        </div>
        <div className={cardClass()}>
          <CardTitle width="w-40" description />
          <ListSkeleton rows={1} {...METHOD_ROWS} />
        </div>
        <div className={cardClass()}>
          <CardTitle width="w-32" description />
          <ListSkeleton rows={2} {...METHOD_ROWS} />
        </div>
      </div>
    </LoadingRegion>
  );
}
