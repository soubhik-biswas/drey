import { LoadingRegion, PageHeaderSkeleton, Skeleton, TableSkeleton } from "@/components/ui";

const GRID = "grid grid-cols-[88px_minmax(0,1fr)_200px] items-center gap-3 px-4 max-md:grid-cols-[64px_minmax(0,1fr)]";

export function ActivityRowsSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <Skeleton className="mb-3 h-2.5 w-24" />
      <TableSkeleton label={null} header={false} rows={6} grid={GRID} columns={[{}, { lines: 2 }, { kind: "badge", className: "justify-end max-md:hidden" }]} />
    </LoadingRegion>
  );
}

export function ActivityBodySkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {["w-36", "w-44", "w-48"].map((w) => (
          <Skeleton key={w} className={`h-8 rounded-[8px] ${w}`} />
        ))}
        <span className="flex-1" />
        <Skeleton className="h-8 w-32 rounded-[8px]" />
      </div>
      <div className="mb-4 h-[18px]" />
      <ActivityRowsSkeleton label={null} />
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading activity" className="page-wide pb-8">
      <PageHeaderSkeleton description />
      <ActivityBodySkeleton label={null} />
    </LoadingRegion>
  );
}
