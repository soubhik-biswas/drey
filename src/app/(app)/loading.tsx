import { Skeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2.5 pt-1">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-7 w-56 max-sm:w-40" />
      </div>
      <SkeletonRows rows={7} label="Loading" />
    </div>
  );
}
