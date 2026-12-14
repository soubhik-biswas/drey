import { LoadingRegion, Skeleton, SkeletonLines, cardClass } from "@/components/ui";

export function PausedSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className={cardClass({ padding: "lg", className: "max-w-[720px]" })}>
      <div className="flex items-start gap-4 max-sm:flex-col">
        <Skeleton className="size-[72px] shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-5 w-64 max-w-full" />
          <SkeletonLines lines={3} first="h-3" className="mt-4" />
          <div className="mt-6 flex flex-wrap gap-2">
            <Skeleton className="h-10 w-36 rounded-md" />
            <Skeleton className="h-10 w-28 rounded-md" />
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}

export default function Loading() {
  return <PausedSkeleton label="Loading the paused deletion" />;
}
