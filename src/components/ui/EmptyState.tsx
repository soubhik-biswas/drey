"use client";

import { useEffect, useRef } from "react";
import { drawIn, oncePerSession } from "@/client/motion";
import { cn } from "./cn";
import { Mascot, type MascotPose } from "./Mascot";

export type EmptyStateProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  pose?: MascotPose;
  actions?: React.ReactNode;
  drawKey?: string;
  size?: "default" | "compact";
  bare?: boolean;
  className?: string;
};

export function EmptyState({ title, description, pose = "carrying", actions, drawKey, size = "default", bare, className }: EmptyStateProps) {
  const art = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const key = drawKey ?? (typeof title === "string" ? title : undefined);
  useEffect(() => {
    const svg = art.current?.querySelector("svg");
    if (!key || !svg || !oncePerSession(`empty:${key}`)) return;
    drawIn(svg, text.current?.children);
  }, [key]);
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        !bare && "paper-dots rounded-lg border border-line",
        size === "compact" ? "px-5 py-6" : "px-6 py-10 max-sm:py-8",
        className,
      )}
    >
      <div ref={art}>
        <Mascot pose={pose} size={size === "compact" ? 72 : 96} />
      </div>
      <div ref={text} className="mt-2 flex flex-col items-center">
        <p className={cn("font-hand font-bold text-ink", size === "compact" ? "text-[20px] leading-[26px]" : "text-[24px] leading-[30px]")}>{title}</p>
        {description && <p className="mt-1 max-w-[46ch] text-body text-muted">{description}</p>}
        {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
