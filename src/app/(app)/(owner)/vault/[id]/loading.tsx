import { LoadingRegion, Skeleton } from "@/components/ui";
import { VaultDoorSkeleton } from "@/components/vault/VaultWaiting";

export default function Loading() {
  return (
    <LoadingRegion label="Loading the vault" className="page-wide pb-8">
      <div className="mb-3 flex h-[18px] items-center max-md:hidden">
        <Skeleton className="h-3 w-20" />
      </div>
      <VaultDoorSkeleton label={null} />
    </LoadingRegion>
  );
}
