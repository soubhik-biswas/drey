"use client";

import { usePathname } from "next/navigation";
import { LoadingRegion, PageHeaderSkeleton, SkeletonRows } from "@/components/ui";
import { OpeningPage } from "@/components/viewer/OpeningPage";
import { flightOfViewer } from "@/components/viewer/opening";

export default function Loading() {
  const pathname = usePathname();
  // A file pressed before its own waiting screen has arrived still waits in the shape of a file, not of a list.
  if (flightOfViewer(pathname)) return <OpeningPage />;
  return (
    <LoadingRegion label="Loading">
      <PageHeaderSkeleton />
      <SkeletonRows rows={7} label={null} />
    </LoadingRegion>
  );
}
