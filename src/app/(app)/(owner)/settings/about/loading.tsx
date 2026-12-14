import { CardSkeleton, LoadingRegion, PageHeaderSkeleton } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading version details">
      <PageHeaderSkeleton title="w-48" />
      <div className="flex flex-col gap-4">
        <CardSkeleton lines={2} label={null} />
        <CardSkeleton lines={4} label={null} />
      </div>
    </LoadingRegion>
  );
}
