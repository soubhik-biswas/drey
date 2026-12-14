import { cn } from "./cn";
import { LoadingLabel, Skeleton } from "./Skeleton";

const LINE_WIDTHS = ["w-3/5", "w-2/5", "w-1/2", "w-3/4", "w-1/3"];
const widthAt = (i: number) => LINE_WIDTHS[i % LINE_WIDTHS.length];

// One polite region per placeholder: a label of null means a larger region around it already speaks.
export function LoadingRegion({ label = "Loading", className, children }: { label?: string | null; className?: string; children: React.ReactNode }) {
  if (label === null) return <div className={className}>{children}</div>;
  return (
    <div role="status" className={cn("wait-in", className)}>
      <LoadingLabel label={label} />
      {children}
    </div>
  );
}

export function SkeletonLines({ lines = 2, className, first = "h-3.5", rest = "h-3", offset = 0 }: { lines?: number; className?: string; first?: string; rest?: string; offset?: number }) {
  return (
    <span className={cn("flex min-w-0 flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn(i === 0 ? first : rest, widthAt(i + offset), "max-w-full")} />
      ))}
    </span>
  );
}

// Mirrors PageHeader. Below md the page title lives in the app bar, so no title bar is drawn there.
export function PageHeaderSkeleton({
  description,
  actions = 0,
  breadcrumbs,
  title = "w-56",
  className,
}: {
  description?: boolean;
  actions?: number | string[];
  breadcrumbs?: boolean;
  title?: string;
  className?: string;
}) {
  const buttons = typeof actions === "number" ? Array.from({ length: actions }, () => "h-10 w-28") : actions;
  return (
    <div aria-hidden="true" className={cn("mb-6 flex flex-wrap items-end gap-x-4 gap-y-3 max-sm:mb-4", className)}>
      {breadcrumbs && (
        <div className="flex h-5 w-full items-center max-md:hidden">
          <Skeleton className="h-3 w-40" />
        </div>
      )}
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex h-[2.375rem] items-center max-md:hidden">
          <Skeleton className={cn("h-7 max-w-full", title)} />
        </div>
        {description && (
          <div className="mt-1 flex h-[22px] items-center">
            <Skeleton className="h-3.5 w-80 max-w-full" />
          </div>
        )}
      </div>
      {buttons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {buttons.map((shape, i) => (
            <Skeleton key={i} className={cn("rounded-md", shape)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TabsSkeleton({ tabs = ["w-14", "w-20", "w-16"], className }: { tabs?: string[]; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("flex gap-1 overflow-hidden border-b border-line", className)}>
      {tabs.map((w, i) => (
        <span key={i} className="flex h-10 shrink-0 items-center px-3 pointer-coarse:h-11">
          <Skeleton className={cn("h-3", w)} />
        </span>
      ))}
    </div>
  );
}

export function TileGridSkeleton({
  count = 12,
  grid = "grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6",
  aspect = "aspect-[4/3]",
  tile = "rounded-md",
  caption = 0,
  label = "Loading",
  className,
}: {
  count?: number;
  grid?: string;
  aspect?: string;
  tile?: string;
  caption?: number;
  label?: string | null;
  className?: string;
}) {
  return (
    <LoadingRegion label={label} className={className}>
      <div className={cn("grid", grid)}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="min-w-0">
            <Skeleton className={cn("w-full", aspect, tile)} />
            {caption > 0 && <SkeletonLines lines={caption} offset={i} first="h-3" rest="h-2.5" className="mt-2 px-0.5" />}
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}

export type SkeletonCell = { kind?: "text" | "badge" | "action" | "icon" | "check"; lines?: number; icon?: boolean; className?: string };

// Takes the same grid classes as the table it stands in for, so the columns line up when it arrives.
export function TableSkeleton({
  grid,
  columns,
  header = true,
  rows = 5,
  label = "Loading",
  className,
}: {
  grid: string;
  columns: SkeletonCell[];
  header?: boolean;
  rows?: number;
  label?: string | null;
  className?: string;
}) {
  return (
    <LoadingRegion label={label} className={cn("overflow-hidden rounded-lg border border-line bg-surface", className)}>
      {header && (
        <div className={cn(grid, "min-h-10 bg-paper")}>
          {columns.map((c, i) => (
            <span key={i} className={cn("flex items-center", c.className)}>
              {c.kind === "check" ? <Skeleton className="size-[18px] rounded-[5px]" /> : (!c.kind || c.kind === "text" || c.kind === "badge") && <Skeleton className="h-2.5 w-12" />}
            </span>
          ))}
        </div>
      )}
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={cn(grid, "min-h-(--row-height) border-t border-line py-2", !header && "first-of-type:border-t-0")}>
          {columns.map((c, i) => (
            <span key={i} className={cn("flex min-w-0 items-center gap-3", (c.kind === "action" || c.kind === "icon") && "justify-end", c.className)}>
              {c.icon && <Skeleton className="size-7 shrink-0 rounded-[7px]" />}
              {c.kind === "badge" ? (
                <Skeleton className="h-5 w-16 rounded-full" />
              ) : c.kind === "action" ? (
                <Skeleton className="h-8 w-20 rounded-[8px]" />
              ) : c.kind === "icon" ? (
                <Skeleton className="size-8 rounded-[8px]" />
              ) : c.kind === "check" ? (
                <Skeleton className="size-[18px] rounded-[5px]" />
              ) : (
                <SkeletonLines lines={c.lines ?? 1} offset={r + i} first="h-3" rest="h-2.5" className="flex-1" />
              )}
            </span>
          ))}
        </div>
      ))}
    </LoadingRegion>
  );
}

// A plain list that sits inside a card or panel which draws the frame: a mark and a few lines per row.
export function ListSkeleton({
  rows = 4,
  lines = 2,
  heading,
  badge,
  action,
  mark = "size-8 rounded-full",
  row = "px-4 py-3",
  label = "Loading",
  className,
}: {
  rows?: number;
  lines?: number;
  heading?: boolean;
  badge?: boolean;
  action?: boolean;
  mark?: string;
  row?: string;
  label?: string | null;
  className?: string;
}) {
  return (
    <LoadingRegion label={label} className={className}>
      {heading && (
        <div className="flex h-8 items-end px-4 pb-2">
          <Skeleton className="h-2.5 w-14" />
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cn("flex items-start gap-3 border-t border-line first-of-type:border-t-0", (badge || action) && "items-center", row)}>
          <Skeleton className={cn("shrink-0", mark)} />
          <SkeletonLines lines={lines} offset={i} first="h-3.5" rest="h-2.5" className={cn("flex-1", lines > 2 ? "py-1" : "py-0.5")} />
          {badge && <Skeleton className="h-5 w-16 shrink-0 rounded-full" />}
          {action && <Skeleton className="h-8 w-20 shrink-0 rounded-[8px]" />}
        </div>
      ))}
    </LoadingRegion>
  );
}

export function FormSkeleton({
  fields = 3,
  heading = true,
  submit = true,
  label = "Loading",
  className,
}: {
  fields?: number;
  heading?: boolean;
  submit?: boolean;
  label?: string | null;
  className?: string;
}) {
  return (
    <LoadingRegion label={label} className={cn("rounded-lg border border-line bg-surface p-5 max-sm:p-4", className)}>
      {heading && (
        <div className="mb-5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-2.5 h-3 w-72 max-w-full" />
        </div>
      )}
      <div className="grid gap-5">
        {Array.from({ length: fields }, (_, i) => (
          <div key={i}>
            <Skeleton className={cn("h-3", i % 2 ? "w-32" : "w-24")} />
            <Skeleton className="mt-2 h-10 w-full rounded-md" />
          </div>
        ))}
      </div>
      {submit && <Skeleton className="mt-6 h-10 w-28 rounded-md" />}
    </LoadingRegion>
  );
}

export function CardSkeleton({
  lines = 2,
  media,
  label = "Loading",
  className,
}: {
  lines?: number;
  media?: string;
  label?: string | null;
  className?: string;
}) {
  return (
    <LoadingRegion label={label} className={cn("flex flex-col gap-3 rounded-lg border border-line bg-surface p-5 max-sm:p-4", className)}>
      {media && <Skeleton className={cn("w-full rounded-md", media)} />}
      <SkeletonLines lines={lines} first="h-4" />
    </LoadingRegion>
  );
}
