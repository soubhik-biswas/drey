import { LoadingRegion, PageHeaderSkeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading">
      <PageHeaderSkeleton />
      <SkeletonRows rows={7} label={null} />
    </LoadingRegion>
  );
}
