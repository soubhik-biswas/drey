import { ListSkeleton, LoadingRegion, PageHeaderSkeleton, cardClass } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading notifications" className="page-form flex flex-col gap-5">
      <PageHeaderSkeleton actions={["h-8 w-40"]} />
      <div className={cardClass({ padding: "none", className: "overflow-hidden" })}>
        <ListSkeleton rows={6} lines={3} heading label={null} />
      </div>
    </LoadingRegion>
  );
}
