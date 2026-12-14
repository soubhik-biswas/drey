import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading the vault" className="page-wide pb-8">
      <div className="mb-3 flex h-[18px] items-center max-md:hidden">
        <Skeleton className="h-3 w-20" />
      </div>
      <SkeletonRows rows={4} label={null} />
    </LoadingRegion>
  );
}
