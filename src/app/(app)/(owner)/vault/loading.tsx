import { LoadingRegion, PageHeaderSkeleton } from "@/components/ui";
import { VaultListSkeleton } from "@/components/vault/VaultWaiting";

export default function Loading() {
  return (
    <LoadingRegion label="Loading vaults" className="page-form pb-8">
      <PageHeaderSkeleton description />
      <VaultListSkeleton label={null} />
    </LoadingRegion>
  );
}
