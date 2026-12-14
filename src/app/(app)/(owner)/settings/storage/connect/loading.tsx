import { FormSkeleton, LoadingRegion, PageHeaderSkeleton } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Loading" className="page-form">
      <PageHeaderSkeleton breadcrumbs description title="w-48" />
      <FormSkeleton label={null} fields={4} />
    </LoadingRegion>
  );
}
