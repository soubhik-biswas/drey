import { cn, Icon } from "@/components/ui";

export function PausedMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1 rounded-sm border-[1.4px] border-dashed border-current bg-vault-tint px-1.5 text-caption font-semibold whitespace-nowrap text-vault",
        className,
      )}
    >
      <Icon name="pause" size={14} />
      Paused
    </span>
  );
}
