import { Card, LoadingRegion, PageHeaderSkeleton, Skeleton, SkeletonLines, TableSkeleton, type SkeletonCell } from "@/components/ui";

const FILE_GRID = "grid grid-cols-[minmax(0,1fr)_110px_130px_88px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_48px]";
const FILE_COLUMNS: SkeletonCell[] = [{ icon: true }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }];

export function VaultListSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-3">
      {[0, 1].map((i) => (
        <div key={i} className="flex items-center gap-4 rounded-lg border border-line bg-surface p-4 md:p-5">
          <Skeleton className="size-11 shrink-0 rounded-md" />
          <SkeletonLines lines={2} offset={i} first="h-4" rest="h-3" className="flex-1" />
        </div>
      ))}
    </LoadingRegion>
  );
}

// Shaped like UnlockCard, which is what a vault opens on unless it is already unlocked here.
export function VaultDoorSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className="paper-dots -mx-4 rounded-none px-4 py-8 md:mx-0 md:rounded-xl md:py-12">
      <div className="mx-auto w-full max-w-[480px]">
        <Card padding="lg" className="shadow-md">
          <div className="flex flex-col items-center">
            <Skeleton className="size-[90px] rounded-full" />
            <Skeleton className="mt-3 h-6 w-48 max-w-full" />
            <Skeleton className="mt-2.5 h-3.5 w-40 max-w-full" />
          </div>
          <Skeleton className="mt-6 h-3 w-24" />
          <Skeleton className="mt-2 h-10 w-full rounded-md" />
          <Skeleton className="mt-4 h-3.5 w-56 max-w-full" />
          <Skeleton className="mt-5 h-12 w-full rounded-[12px]" />
        </Card>
      </div>
    </LoadingRegion>
  );
}

export function VaultFilesSkeleton({ label }: { label: string | null }) {
  return <TableSkeleton label={label} grid={FILE_GRID} rows={4} columns={FILE_COLUMNS} />;
}

export function VaultOpenSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <PageHeaderSkeleton description actions={["h-10 w-28", "size-10", "h-10 w-28 max-md:hidden"]} />
      <VaultFilesSkeleton label={null} />
    </LoadingRegion>
  );
}
