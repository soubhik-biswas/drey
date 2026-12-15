"use client";

import { usePathname } from "next/navigation";
import { IconButton } from "@/components/ui";
import { OpeningViewer } from "./OpeningViewer";
import { VIEWER_PAGE, flightOfViewer, folderOfViewer, nameInPath } from "./opening";

export function OpeningPage() {
  const pathname = usePathname();
  return <OpeningViewer frame={VIEWER_PAGE} name={nameInPath(pathname)} flight={flightOfViewer(pathname)} back={<IconButton icon="arrow-l" label="Back" href={folderOfViewer(pathname)} />} />;
}
