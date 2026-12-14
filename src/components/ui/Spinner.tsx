import { cn } from "./cn";
import { Icon } from "./Icon";
import { LoadingLabel } from "./Skeleton";

// With reduced motion a still arc reads as stuck, so the hourglass says "working" without moving.
export function Spinner({ size = 16, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <span role={label ? "status" : undefined} className={cn("inline-flex items-center gap-2", className)}>
      <Icon name="loading" size={size} className="animate-spin motion-reduce:hidden" />
      <Icon name="hourglass" size={size} className="motion-safe:hidden" />
      {label && <LoadingLabel label={label} />}
    </span>
  );
}
