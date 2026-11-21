import { cn } from "@/components/ui";

const LINE = "M2 5.2C30 3.4 58 6.6 88 4.6S148 3 178 5.1 238 6.4 268 4.4 318 3.6 348 5 388 5.6 398 4.4";

const tones = { action: "text-action", ok: "text-ok", bad: "text-bad", muted: "text-muted" } as const;

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function PencilProgress({
  value,
  tone = "action",
  label,
  className,
}: {
  value: number | null;
  tone?: keyof typeof tones;
  label: string;
  className?: string;
}) {
  const v = value == null ? null : clamp(value);
  const hidden = v == null ? 70 : 100 - v;
  const svg = (cls: string) => (
    <svg viewBox="0 0 400 8" preserveAspectRatio="none" aria-hidden="true" className={cn("absolute inset-0 h-full w-full overflow-visible", cls)}>
      <path d={LINE} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v ?? undefined}
      className={cn("relative h-2", className)}
    >
      {svg("text-line-strong")}
      <div
        className="absolute inset-0 overflow-hidden transition-transform duration-(--duration-base) ease-drey"
        style={{ transform: `translateX(-${hidden}%)` }}
      >
        <div className="absolute inset-0 transition-transform duration-(--duration-base) ease-drey" style={{ transform: `translateX(${hidden}%)` }}>
          {svg(tones[tone])}
        </div>
      </div>
    </div>
  );
}
