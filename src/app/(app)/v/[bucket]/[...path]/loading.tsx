"use client";

import { usePathname } from "next/navigation";
import { IconButton } from "@/components/ui";
import { OpeningViewer } from "@/components/viewer/OpeningViewer";
import { VIEWER_PAGE, folderOfViewer, nameInPath } from "@/components/viewer/opening";

export default function Loading() {
  const pathname = usePathname();
  return <OpeningViewer frame={VIEWER_PAGE} name={nameInPath(pathname)} back={<IconButton icon="arrow-l" label="Back" href={folderOfViewer(pathname)} />} />;
}
