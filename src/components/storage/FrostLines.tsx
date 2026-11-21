"use client";

import { useLayoutEffect, useRef } from "react";
import { gsap, reducedMotion } from "@/client/motion";
import { cn } from "@/components/ui";

const ARMS = [0, 60, 120, 180, 240, 300];

export function FrostLines({ state, size = 28, className }: { state: "frozen" | "melting"; size?: number; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const arms = el.querySelectorAll("path");
    if (reducedMotion()) {
      const t = state === "frozen" ? gsap.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.12, ease: "none" }) : gsap.to(el, { autoAlpha: 0, duration: 0.12, ease: "none" });
      return () => void t.kill();
    }
    const tl = gsap.timeline();
    if (state === "frozen") {
      tl.set(el, { autoAlpha: 1 }).fromTo(arms, { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.5, stagger: 0.06, ease: "move" });
    } else {
      tl.set(el, { autoAlpha: 1 })
        .to(arms, { drawSVG: "50% 50%", y: 2, duration: 0.5, stagger: 0.06, ease: "exit" }, 0.2)
        .to(el, { autoAlpha: 0, duration: 0.2, ease: "exit" }, ">-0.1");
    }
    return () => void tl.kill();
  }, [state]);

  return (
    <svg ref={svg} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" className={cn("pointer-events-none text-freeze", className)}>
      {ARMS.map((a) => (
        <path key={a} d="M16 16V3.5M16 8.5l-3.2-3.2M16 8.5l3.2-3.2" transform={`rotate(${a} 16 16)`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
