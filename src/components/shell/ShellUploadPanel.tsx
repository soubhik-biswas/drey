"use client";

import { usePathname } from "next/navigation";
import { UploadPanel } from "@/components/UploadPanel";
import { isViewerPath } from "./nav";

export function ShellUploadPanel() {
  const viewer = isViewerPath(usePathname());
  // The file viewer's phone action bar is 65 px plus the safe area, so the tray sits just above it.
  return <UploadPanel bottomBar={!viewer} viewerBar={viewer} />;
}
