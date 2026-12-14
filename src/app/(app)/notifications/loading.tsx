import { LoadingRegion, PageHeaderSkeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading notifications" className="page-form flex flex-col gap-5">
      <PageHeaderSkeleton actions={["h-8 w-40"]} />
      <SkeletonRows rows={6} label={null} />
    </LoadingRegion>
  );
}
