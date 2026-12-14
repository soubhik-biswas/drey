import { LoadingRegion, Skeleton, SkeletonLines, cardClass, cn, type CardPadding } from "@/components/ui";

export type SectionShape = {
  rows?: number;
  // The class of what sits at the right of each row: a switch, a badge or a button. Null for rows of words only.
  control?: string | null;
  mark?: string;
  description?: boolean;
  lines?: number;
};

const SWITCH = "h-[22px] w-9 rounded-full";

// Stands in for one settings card: a title, a line under it, then rows with words on the left and a control on the right.
export function SectionSkeleton({ rows = 3, control = SWITCH, mark, description = true, lines = 2, padding = "md", className }: SectionShape & { padding?: CardPadding; className?: string }) {
  return (
    <div className={cardClass({ padding, className })}>
      <div className="mb-3">
        <Skeleton className="h-4 w-40 max-w-full" />
        {description && <Skeleton className="mt-2.5 h-3 w-72 max-w-full" />}
      </div>
      <div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-t border-line py-3.5 first:border-t-0">
            {mark && <Skeleton className={cn("shrink-0", mark)} />}
            <SkeletonLines lines={lines} offset={i} first="h-3.5" rest="h-2.5" className="flex-1" />
            {control && <Skeleton className={cn("shrink-0", control)} />}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SectionsSkeleton({
  label,
  sections,
  padding,
  className = "flex flex-col gap-4",
  children,
}: {
  label: string | null;
  sections: SectionShape[];
  padding?: CardPadding;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <LoadingRegion label={label} className={className}>
      {children}
      {sections.map((s, i) => (
        <SectionSkeleton key={i} padding={padding} {...s} />
      ))}
    </LoadingRegion>
  );
}

// Stands in for a short set of choices drawn as cards.
export function ChoicesSkeleton({ label, choices = 3 }: { label: string | null; choices?: number }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {Array.from({ length: choices }, (_, i) => (
        <div key={i} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg border border-line bg-surface p-3.5 sm:basis-56">
          <Skeleton className="size-[18px] shrink-0 rounded-full" />
          <SkeletonLines lines={2} offset={i} first="h-3.5" rest="h-2.5" className="flex-1" />
        </div>
      ))}
    </LoadingRegion>
  );
}

// Stands in for a few tick boxes with a name beside each.
export function ChecksSkeleton({ label, rows = 2 }: { label: string | null; rows?: number }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-[18px] shrink-0 rounded-[5px]" />
          <Skeleton className={cn("h-3", i % 2 ? "w-32" : "w-44")} />
        </div>
      ))}
    </LoadingRegion>
  );
}
