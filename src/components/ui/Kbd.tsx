import { cn } from "./cn";

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 items-center rounded-[5px] border border-line-strong px-1.5 font-sans text-[11px] leading-4 font-medium text-muted",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
