import { PublishTitle } from "@/components/shell/title-store";
import { cn } from "./cn";

export type PageHeaderProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  className?: string;
};

export function PageHeader({ title, description, actions, breadcrumbs, className }: PageHeaderProps) {
  return (
    <header className={cn("mb-6 flex flex-wrap items-end gap-x-4 gap-y-3 max-sm:mb-4", className)}>
      {breadcrumbs && <div className="w-full min-w-0 max-md:hidden">{breadcrumbs}</div>}
      <div className="min-w-0 flex-1 basis-64">
        <PublishTitle title={title} />
        <h1 className="text-h1 tracking-[-0.02em] text-ink max-md:sr-only">{title}</h1>
        {description && <p className="mt-1 text-[15px] leading-[22px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("text-label tracking-[0.06em] text-muted uppercase", className)}>{children}</p>;
}
