import { LoadingRegion, PageHeaderSkeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading vaults" className="page-form pb-8">
      <PageHeaderSkeleton description />
      <SkeletonRows rows={3} label={null} />
    </LoadingRegion>
  );
}
