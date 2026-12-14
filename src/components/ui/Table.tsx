import { cn } from "./cn";
import { Icon } from "./Icon";
import { BADGE_TONE, badgeKind, fileKind, kindIcon, type FileKind } from "./file-kind";
import { splitName } from "./middle-ellipsis";

export { fileKind, type FileKind } from "./file-kind";

export const LIBRARY_COLUMNS = "minmax(0,1fr) 200px 110px 130px 40px";
export const LIBRARY_COLUMNS_PHONE = "minmax(0,1fr) 40px";

type Cols = { columns: string; phoneColumns?: string };

function colStyle({ columns, phoneColumns }: Cols, style?: React.CSSProperties): React.CSSProperties {
  return { "--cols": columns, "--cols-sm": phoneColumns ?? columns, ...style } as React.CSSProperties;
}

export function Table({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="table" aria-label={label} className={cn("overflow-hidden rounded-lg border border-line bg-surface", className)}>
      {children}
    </div>
  );
}

export function TableHeader({ columns, phoneColumns, className, children }: Cols & { className?: string; children: React.ReactNode }) {
  return (
    <div
      role="row"
      style={colStyle({ columns, phoneColumns })}
      className={cn("grid min-h-10 grid-cols-(--cols) items-center gap-3 bg-paper px-4 text-caption font-semibold text-muted max-md:grid-cols-(--cols-sm)", className)}
    >
      {children}
    </div>
  );
}

export function TableHead({
  hideOnPhone,
  align,
  sort,
  className,
  children,
}: {
  hideOnPhone?: boolean;
  align?: "start" | "end";
  sort?: "ascending" | "descending" | "none";
  className?: string;
  children?: React.ReactNode;
}) {
  // A heading that holds a control must not clip its focus ring or touch target.
  return (
    <div role="columnheader" aria-sort={sort} className={cn("min-w-0", sort === undefined && "ellipsis", align === "end" && "text-right", hideOnPhone && "max-md:hidden", className)}>
      {children}
    </div>
  );
}

export type TableRowProps = Cols &
  Omit<React.HTMLAttributes<HTMLDivElement>, "role"> & {
    selected?: boolean;
    interactive?: boolean;
    disabled?: boolean;
    ref?: React.Ref<HTMLDivElement>;
  };

export function TableRow({ columns, phoneColumns, selected, interactive, disabled, className, style, children, ...props }: TableRowProps) {
  return (
    <div
      role="row"
      aria-selected={selected ?? undefined}
      aria-disabled={disabled || undefined}
      data-clickable={interactive && props.onClick && !disabled ? "" : undefined}
      style={colStyle({ columns, phoneColumns }, style)}
      className={cn(
        "grid min-h-(--row-height) grid-cols-(--cols) items-center gap-3 border-t border-line px-4 text-body outline-none max-md:grid-cols-(--cols-sm)",
        "focus-visible:shadow-[inset_0_0_0_2px_var(--focus)]",
        selected ? "bg-selected" : interactive && "transition-colors duration-(--duration-instant) ease-drey hover:bg-sunken",
        disabled && "opacity-45",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function TableCell({
  hideOnPhone,
  align,
  muted,
  className,
  children,
}: {
  hideOnPhone?: boolean;
  align?: "start" | "end";
  muted?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      role="cell"
      className={cn("min-w-0", align === "end" && "flex justify-end text-right", muted && "text-muted", hideOnPhone && "max-md:hidden", className)}
    >
      {children}
    </div>
  );
}

export function MiddleEllipsis({ text, tail = 8, className }: { text: string; tail?: number; className?: string }) {
  const parts = splitName(text, tail);
  if (!parts) {
    return (
      <span className={cn("block ellipsis", className)} title={text}>
        {text}
      </span>
    );
  }
  return (
    <span className={cn("flex min-w-0", className)} title={text}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="min-w-0 ellipsis">
        {parts[0]}
      </span>
      <span aria-hidden="true" className="shrink-0 whitespace-pre">
        {parts[1]}
      </span>
    </span>
  );
}

export function FileIcon({ kind, size = "md", className }: { kind: FileKind; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        size === "md" ? "size-9 rounded-[9px]" : "size-7 rounded-[7px]",
        BADGE_TONE[badgeKind(kind)],
        className,
      )}
    >
      <Icon name={kindIcon[kind]} size={size === "md" ? 18 : 16} />
    </span>
  );
}

export function FileName({ name, kind, icon, sub, className }: { name: string; kind?: FileKind; icon?: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      {icon ?? <FileIcon kind={kind ?? fileKind(name)} />}
      <span className="flex min-w-0 flex-col">
        <MiddleEllipsis text={name} className="font-medium text-ink" />
        {sub && <span className="block text-small text-muted ellipsis">{sub}</span>}
      </span>
    </span>
  );
}
