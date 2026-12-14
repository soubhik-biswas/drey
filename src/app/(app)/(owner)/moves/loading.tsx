import { LoadingRegion, PageHeaderSkeleton, Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading pending moves" className="page-form">
      <PageHeaderSkeleton description actions={["h-10 w-32"]} />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full rounded-md" />
        <Skeleton className="h-12 w-full rounded-md" />
      </div>
    </LoadingRegion>
  );
}
