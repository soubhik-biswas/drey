"use client";

import { useEffect, useRef } from "react";
import { drawIn, mascotHop, oncePerSession } from "@/client/motion";
import { MASCOT_ART, type MascotPose } from "./brand-art";

export type { MascotPose } from "./brand-art";
export const mascotPoses = Object.keys(MASCOT_ART) as MascotPose[];

const poseLabel: Record<MascotPose, string> = {
  building: "Acorn building",
  carrying: "Acorn carrying a box",
  celebrating: "Acorn celebrating",
  confused: "Acorn looking confused",
  frozen: "Acorn frozen",
  goodbye: "Acorn waving goodbye",
  guarding: "Acorn on guard",
  hello: "Acorn saying hello",
  locked: "Acorn with a padlock",
  searching: "Acorn searching",
  sleeping: "Acorn asleep",
  thinking: "Acorn thinking",
};

export type MascotProps = {
  pose: MascotPose;
  size?: number;
  label?: string;
  decorative?: boolean;
  drawKey?: string;
  hop?: boolean;
  className?: string;
};

export function Mascot({ pose, size = 96, label, decorative = true, drawKey, hop, className }: MascotProps) {
  const ref = useRef<SVGSVGElement>(null);
  const art = MASCOT_ART[pose];
  useEffect(() => {
    if (!ref.current) return;
    if (drawKey && oncePerSession(`mascot:${drawKey}`)) drawIn(ref.current);
    else if (hop) mascotHop(ref.current);
  }, [drawKey, hop, pose]);
  return (
    <svg
      ref={ref}
      viewBox={art.viewBox}
      width={size}
      height={size}
      className={className}
      focusable="false"
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label ?? poseLabel[pose] })}
      dangerouslySetInnerHTML={{ __html: art.art }}
    />
  );
}
