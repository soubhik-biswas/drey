import { LoadingRegion, PageHeaderSkeleton, TableSkeleton, TabsSkeleton } from "@/components/ui";
import { AccessInbox } from "@/components/access/AccessInbox";

export const SHARES_GRID =
  "grid items-center gap-3 px-4 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_110px_120px_272px] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_84px_112px_136px_272px]";

export function SharesTableSkeleton({ label, rows }: { label: string | null; rows?: number }) {
  return (
    <TableSkeleton
      label={label}
      rows={rows}
      grid={SHARES_GRID}
      columns={[
        { icon: true, lines: 2 },
        { className: "max-xl:hidden" },
        { kind: "badge", className: "max-md:hidden" },
        { className: "max-md:hidden" },
        { lines: 2, className: "max-xl:hidden" },
        { kind: "action" },
      ]}
    />
  );
}

export default function Loading() {
  return (
    <div className="flex flex-col gap-5">
      <PageHeaderSkeleton description className="wait-in" />
      <AccessInbox />
      <LoadingRegion label="Loading shares" className="flex flex-col gap-5">
        <TabsSkeleton tabs={["w-14", "w-28", "w-12", "w-24"]} />
        <SharesTableSkeleton label={null} />
      </LoadingRegion>
    </div>
  );
}
