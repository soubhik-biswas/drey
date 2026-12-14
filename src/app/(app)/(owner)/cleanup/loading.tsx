import { Card, LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonRows, TileGridSkeleton } from "@/components/ui";

export type CleanupShape = "rows" | "groups" | "tiles";

const PICK_GRID = "grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 max-sm:gap-2";

export function CleanupTabSkeleton({ shape, label }: { shape: CleanupShape; label: string | null }) {
  if (shape === "tiles")
    return (
      <Card padding="sm">
        <LoadingRegion label={label}>
          <div className="flex min-h-11 items-center gap-3 border-b border-line pb-2">
            <Skeleton className="size-[18px] rounded-[5px]" />
            <Skeleton className="h-3 w-20" />
          </div>
          <TileGridSkeleton label={null} count={12} grid={PICK_GRID} caption={2} className="mt-3" />
        </LoadingRegion>
      </Card>
    );
  if (shape === "groups")
    return (
      <LoadingRegion label={label} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} padding="sm">
            <Skeleton className="h-4 w-2/5" />
            <TileGridSkeleton label={null} count={2} grid="grid-cols-2 gap-2.5" caption={2} className="mt-2.5" />
          </Card>
        ))}
      </LoadingRegion>
    );
  return <SkeletonRows rows={5} label={label} />;
}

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
        <CleanupTabSkeleton shape="rows" label={null} />
      </div>
    </LoadingRegion>
  );
}
