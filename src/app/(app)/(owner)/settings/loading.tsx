import { FormSkeleton, LoadingRegion, PageHeaderSkeleton, SkeletonRows } from "@/components/ui";

// These sit inside the settings layout, so the settings list stays and only the section waits.
export function SettingsListSkeleton({ label, rows = 4, description }: { label: string; rows?: number; description?: boolean }) {
  return (
    <LoadingRegion label={label}>
      <PageHeaderSkeleton title="w-48" description={description} />
      <SkeletonRows rows={rows} label={null} />
    </LoadingRegion>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="Loading settings">
      <PageHeaderSkeleton title="w-48" />
      <FormSkeleton label={null} fields={3} />
    </LoadingRegion>
  );
}
