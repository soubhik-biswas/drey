import { cn } from "./cn";

export type CardPadding = "none" | "sm" | "md" | "lg";

const pads: Record<CardPadding, string> = { none: "", sm: "p-4", md: "p-5 max-sm:p-4", lg: "p-6 max-sm:p-5" };

export function cardClass(opts: { padding?: CardPadding; interactive?: boolean; selected?: boolean; className?: string } = {}) {
  return cn(
    "rounded-lg border bg-surface text-ink",
    opts.selected ? "border-link bg-selected shadow-[inset_0_0_0_1px_var(--link)]" : "border-line",
    opts.interactive && "transition-[border-color,background-color,translate] duration-(--duration-quick) ease-drey hover:border-line-strong motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0",
    pads[opts.padding ?? "md"],
    opts.className,
  );
}

export type CardProps = React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "article" | "li" | "aside";
  padding?: CardPadding;
  interactive?: boolean;
  selected?: boolean;
};

export function Card({ as: Tag = "div", padding, interactive, selected, className, ...props }: CardProps) {
  return <Tag className={cardClass({ padding, interactive, selected, className })} {...props} />;
}

export function CardHeader({
  title,
  description,
  actions,
  level = 2,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  level?: 2 | 3;
  className?: string;
}) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className={cn("mb-3 flex flex-wrap items-start gap-x-4 gap-y-2", className)}>
      <div className="min-w-0 flex-1">
        <H className="text-h3 text-ink">{title}</H>
        {description && <p className="mt-0.5 text-body text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
