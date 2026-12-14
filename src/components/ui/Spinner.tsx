import { cn } from "./cn";
import { Icon } from "./Icon";
import { LoadingLabel } from "./Skeleton";

// With reduced motion a still arc reads as stuck, so the hourglass says "working" without moving.
export function WaitMark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <>
      <Icon name="loading" size={size} className={cn("animate-spin motion-reduce:hidden", className)} />
      <Icon name="hourglass" size={size} className={cn("motion-safe:hidden", className)} />
    </>
  );
}

export function Spinner({ size = 16, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <span role={label ? "status" : undefined} className={cn("inline-flex items-center gap-2", className)}>
      <WaitMark size={size} />
      {label && <LoadingLabel label={label} />}
    </span>
  );
}
