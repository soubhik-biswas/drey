"use client";

import { useLayoutEffect, useRef } from "react";
import { gsap, reducedMotion } from "@/client/motion";
import { cn } from "@/components/ui";

// Reduced motion shows the padlock already shut.
export function Padlock({ size = 56, snap = false, className }: { size?: number; snap?: boolean; className?: string }) {
  const shackle = useRef<SVGPathElement>(null);
  const body = useRef<SVGRectElement>(null);

  useLayoutEffect(() => {
    if (!snap || reducedMotion() || !shackle.current || !body.current) return;
    const tl = gsap
      .timeline()
      .fromTo(shackle.current, { y: -5 }, { y: 0, duration: 0.12, ease: "exit" })
      .to(body.current, { scaleY: 0.94, transformOrigin: "50% 100%", yoyo: true, repeat: 1, duration: 0.04, ease: "mascot" });
    return () => void tl.kill();
  }, [snap]);

  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" className={cn("text-locked", className)}>
      <path ref={shackle} d="M15 22v-6.5C15 10 19 6.5 24 6.5S33 10 33 15.5V22" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <rect ref={body} x="9.5" y="21" width="29" height="21" rx="4.5" fill="var(--brass)" stroke="var(--ink)" strokeWidth="2.6" />
      <path d="M24 29.5v5" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
