import { LoadingRegion, PageHeaderSkeleton, Skeleton, TableSkeleton } from "@/components/ui";

const GRID =
  "grid items-center gap-3 px-4 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_110px_130px_112px] xl:grid-cols-[minmax(0,1fr)_150px_90px_160px_130px_112px]";

export function PeopleSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label}>
      <div className="mb-4 flex h-5 flex-wrap items-center gap-x-6">
        {["w-20", "w-32", "w-24"].map((w) => (
          <Skeleton key={w} className={`h-3 ${w}`} />
        ))}
      </div>
      <TableSkeleton
        label={null}
        rows={4}
        grid={GRID}
        columns={[
          { icon: true, lines: 2 },
          { className: "max-md:hidden" },
          { className: "max-xl:hidden" },
          { className: "max-md:hidden" },
          { className: "max-xl:hidden" },
          { kind: "action" },
        ]}
      />
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading people" className="page-wide pb-28 md:pb-8">
      <PageHeaderSkeleton description actions={["h-10 w-40 max-md:hidden"]} />
      <PeopleSkeleton label={null} />
    </LoadingRegion>
  );
}
