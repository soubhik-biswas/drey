"use client";

import { Tooltip, cn, iconButtonClass } from "@/components/ui";

const STAR_PATH = "m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.6l-5.8 3.1 1.1-6.5L2.6 9.6l6.5-.9z";

export function StarGlyph({ filled, size = 18, className }: { filled: boolean; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={cn("shrink-0", className)}>
      <path
        d={STAR_PATH}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        className={cn("transition-[fill] duration-(--duration-quick) ease-drey", filled ? "fill-brass" : "fill-transparent")}
      />
    </svg>
  );
}

export function StarMark({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 text-brass", className)}>
      <StarGlyph filled size={size} />
      <span className="sr-only">Starred</span>
    </span>
  );
}

export function StarToggle({ starred, onToggle, dense, className }: { starred: boolean; onToggle: () => void; dense?: boolean; className?: string }) {
  return (
    <Tooltip content={starred ? "Unstar" : "Star"} shortcut="S">
      <button
        type="button"
        aria-label="Star"
        aria-pressed={starred}
        aria-keyshortcuts="S"
        onClick={onToggle}
        className={iconButtonClass({ variant: "ghost", dense, className: cn(starred ? "text-brass" : "text-ink", className) })}
      >
        <StarGlyph filled={starred} size={dense ? 16 : 18} />
      </button>
    </Tooltip>
  );
}
