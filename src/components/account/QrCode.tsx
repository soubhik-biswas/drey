"use client";

import { useMemo } from "react";
import { qrSvg } from "@/client/qr";
import { cn } from "@/components/ui";

// Scanners need dark modules on a light ground, so the colours stay fixed in night mode too.
const LIGHT = "#FFFFFF";
const DARK = "#0F131A";

export function QrCode({ text, label, size = 176, className }: { text: string; label: string; size?: number; className?: string }) {
  const qr = useMemo(() => qrSvg(text), [text]);
  if (!qr) return null;
  return (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={cn("shrink-0 rounded-md border border-line", className)}
    >
      <rect width={qr.size} height={qr.size} fill={LIGHT} />
      <path d={qr.path} fill={DARK} />
    </svg>
  );
}
