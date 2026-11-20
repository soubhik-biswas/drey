import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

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

export function TableHead({ hideOnPhone, align, className, children }: { hideOnPhone?: boolean; align?: "start" | "end"; className?: string; children?: React.ReactNode }) {
  return (
    <div role="columnheader" className={cn("min-w-0 ellipsis", align === "end" && "text-right", hideOnPhone && "max-md:hidden", className)}>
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
  const dot = text.lastIndexOf(".");
  const ext = dot > 0 && text.length - dot <= 8 ? text.length - dot : 0;
  const keep = Math.max(tail, ext + 3);
  if (text.length <= keep + 4) {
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
        {text.slice(0, text.length - keep)}
      </span>
      <span aria-hidden="true" className="shrink-0 whitespace-pre">
        {text.slice(text.length - keep)}
      </span>
    </span>
  );
}

export type FileKind = "folder" | "image" | "video" | "audio" | "pdf" | "doc" | "sheet" | "slides" | "code" | "markdown" | "text" | "file";

const kindIcon: Record<FileKind, IconName> = {
  folder: "folder",
  image: "image",
  video: "video",
  audio: "audio",
  pdf: "pdf",
  doc: "doc",
  sheet: "sheet",
  slides: "slides",
  code: "code",
  markdown: "markdown",
  text: "doc",
  file: "file",
};

const ext: [RegExp, FileKind][] = [
  [/\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?|svg|raw|cr2|nef|dng)$/i, "image"],
  [/\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i, "video"],
  [/\.(mp3|m4a|wav|flac|aac|ogg|opus)$/i, "audio"],
  [/\.pdf$/i, "pdf"],
  [/\.(docx?|odt|rtf|pages)$/i, "doc"],
  [/\.(xlsx?|ods|csv|tsv|numbers)$/i, "sheet"],
  [/\.(pptx?|odp|key)$/i, "slides"],
  [/\.(md|markdown)$/i, "markdown"],
  [/\.(txt|log)$/i, "text"],
  [/\.(js|ts|tsx|jsx|json|py|rb|go|rs|java|c|cpp|h|css|html|sh|ya?ml|toml|sql)$/i, "code"],
];

export function fileKind(name: string, mime?: string | null): FileKind {
  if (name.endsWith("/")) return "folder";
  if (mime) {
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    if (mime === "application/pdf") return "pdf";
  }
  return ext.find(([re]) => re.test(name))?.[1] ?? "file";
}

export function FileIcon({ kind, size = "md", className }: { kind: FileKind; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        size === "md" ? "size-9 rounded-[9px]" : "size-7 rounded-[7px]",
        kind === "folder" ? "bg-selected text-link" : "bg-sunken text-muted",
        className,
      )}
    >
      <Icon name={kindIcon[kind]} size={size === "md" ? 18 : 16} />
    </span>
  );
}

export function FileName({ name, kind, sub, className }: { name: string; kind?: FileKind; sub?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      <FileIcon kind={kind ?? fileKind(name)} />
      <span className="flex min-w-0 flex-col">
        <MiddleEllipsis text={name} className="font-medium text-ink" />
        {sub && <span className="block text-small text-muted ellipsis">{sub}</span>}
      </span>
    </span>
  );
}
