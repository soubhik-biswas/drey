import { LoadingRegion, PageHeaderSkeleton, SkeletonRows, TabsSkeleton } from "@/components/ui";

export function AccessPageSkeleton({ label, width = "page-form" }: { label: string; width?: "page-form" | "page-wide" }) {
  return (
    <LoadingRegion label={label} className={`${width} flex flex-col gap-5`}>
      <PageHeaderSkeleton description />
      <TabsSkeleton tabs={["w-14", "w-20", "w-16"]} />
      <SkeletonRows rows={4} label={null} />
    </LoadingRegion>
  );
}

export default function Loading() {
  return <AccessPageSkeleton label="Loading who has access" />;
}
