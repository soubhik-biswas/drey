"use client";

import { usePathname } from "next/navigation";
import { UploadPanel } from "@/components/UploadPanel";
import { isViewerPath } from "./nav";

export function ShellUploadPanel() {
  const viewer = isViewerPath(usePathname());
  return <UploadPanel bottomBar={!viewer} viewerBar={viewer} />;
}
