import { LoadingRegion, PageHeaderSkeleton, Skeleton, TableSkeleton } from "@/components/ui";

const GRID =
  "grid grid-cols-[28px_minmax(0,1fr)_170px_150px_150px_132px] items-center gap-3 px-4 md:max-xl:grid-cols-[28px_minmax(0,1fr)_150px_132px] max-md:grid-cols-[28px_minmax(0,1fr)_auto]";

export function DeletedTableSkeleton({ label }: { label: string | null }) {
  return (
    <TableSkeleton
      label={label}
      grid={GRID}
      columns={[
        { kind: "check" },
        { icon: true, lines: 2 },
        { className: "max-xl:hidden" },
        { className: "max-xl:hidden" },
        { className: "max-md:hidden" },
        { kind: "action" },
      ]}
    />
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading recently deleted files" className="page-wide pb-8">
      <PageHeaderSkeleton title="w-64" />
      <Skeleton className="mb-4 h-[68px] w-full rounded-[12px] max-sm:h-[108px]" />
      <DeletedTableSkeleton label={null} />
    </LoadingRegion>
  );
}
