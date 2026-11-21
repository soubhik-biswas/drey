"use client";

import { useEffect, useRef } from "react";
import { logoDraw } from "@/client/motion";
import { WORDMARK } from "./brand-art";

type Tone = "color" | "mono";

function LogoParts({ tone }: { tone: Tone }) {
  const mono = tone === "mono";
  const ink = mono ? "currentColor" : "var(--ink)";
  return (
    <>
      <path
        data-part="body"
        d="M43.2 37.5C39 30 25 28.6 17.6 35.2 11.4 41 13.8 53.4 24.6 56.4c8.3 2.2 15.6-1.6 18.9-8.5"
        fill={mono ? "transparent" : "var(--surface)"}
        stroke={ink}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        data-part="cap"
        d="M14.2 37.4C14.6 29.3 21.4 24.8 29 25c7.1.2 12.7 3.8 14.5 9.6-9.5 4.4-20 5.3-29.3 2.8z"
        fill={mono ? "currentColor" : "var(--action)"}
        stroke={ink}
        strokeWidth={2.4}
        strokeLinejoin="round"
      />
      {!mono &&
        ["M19.4 33.8l6.2-6.4", "M25.6 35.6l8.4-8.8", "M33.6 35l6.8-7.1"].map((d) => (
          <path key={d} data-part="hatch" d={d} stroke="var(--paper)" strokeWidth={1.4} strokeLinecap="round" />
        ))}
      <path data-part="stem" d="M43.5 5.6c-.6 16.5-.3 34 .8 51.5" fill="none" stroke={ink} strokeWidth={2.8} strokeLinecap="round" />
      <path
        data-part="leaf"
        d="M43.7 7.6C48.6 3.7 54.9 4.4 57.1 8.1c-4.6 3.4-10 3.1-13.4-.5z"
        fill={mono ? "currentColor" : "var(--brass)"}
        stroke={ink}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </>
  );
}

export type LogoProps = { size?: number; tone?: Tone; draw?: boolean; title?: string; decorative?: boolean; className?: string };

function a11y(title: string, decorative?: boolean) {
  return decorative ? { "aria-hidden": true } : { role: "img", "aria-label": title };
}

export function Logo({ size = 32, tone = "color", draw, title = "Drey", decorative, className }: LogoProps) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!draw || !ref.current) return;
    const tl = logoDraw(ref.current);
    return () => void tl?.revert();
  }, [draw]);
  return (
    <svg ref={ref} viewBox="0 0 64 64" width={size} height={size} className={className} focusable="false" {...a11y(title, decorative)}>
      <LogoParts tone={tone} />
    </svg>
  );
}

const [, , wordW, wordH] = WORDMARK.viewBox.split(" ").map(Number);

export function Wordmark({ height = 24, title = "Drey", decorative, className }: { height?: number; title?: string; decorative?: boolean; className?: string }) {
  return (
    <svg
      viewBox={WORDMARK.viewBox}
      height={height}
      width={(height * wordW) / wordH}
      className={className ?? "text-ink"}
      focusable="false"
      {...a11y(title, decorative)}
    >
      <path d={WORDMARK.d} fill="currentColor" />
    </svg>
  );
}

export function Lockup({ height = 32, tone = "color", draw, title = "Drey", className }: { height?: number; tone?: Tone; draw?: boolean; title?: string; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!draw || !ref.current) return;
    const tl = logoDraw(ref.current);
    return () => void tl?.revert();
  }, [draw]);
  return (
    <svg ref={ref} viewBox="0 0 212.2 92" height={height} width={(height * 212.2) / 92} className={className ?? "text-ink"} focusable="false" role="img" aria-label={title}>
      <svg x="0" y="0" width="74" height="74" viewBox="0 0 64 64">
        <LogoParts tone={tone} />
      </svg>
      <g transform="translate(90 6)">
        <path d={WORDMARK.d} fill="currentColor" />
      </g>
    </svg>
  );
}
