"use client";

import Link from "next/link";
import { Badge, Card, FileIcon, Icon, Menu, Table, TableCell, TableHead, TableHeader, TableRow, cn, fileKind, type IconName } from "@/components/ui";
import { fileHref, folderHref, formatBytes, formatDate, formatDateTime } from "@/client/format";

export type Hit = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  folder: boolean;
  size: number | null;
  lastModified: number | null;
  kind: string | null;
  snippet?: string;
  page?: number | null;
  match: "name" | "content";
  shared?: boolean;
};

const markClass = "rounded-xs bg-marker px-0.5 text-ink";

export function Highlight({ text, q }: { text: string; q: string }) {
  const terms = q.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!terms.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${terms.join("|")})`, "ig"));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className={markClass}>
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function Snippet({ text }: { text: string }) {
  const parts = text.split(/«|»/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className={markClass}>
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  );
}

export type FilterOption = { value: string; label: string; icon?: IconName };

export function FilterMenu({
  name,
  icon,
  value,
  allLabel,
  options,
  onChange,
}: {
  name: string;
  icon: IconName;
  value: string;
  allLabel: string;
  options: FilterOption[];
  onChange: (value: string) => void;
}) {
  const current = options.find((o) => o.value === value);
  const active = !!value && !!current;
  const pill = cn(
    "inline-flex h-8 shrink-0 items-center rounded-full border text-small font-medium whitespace-nowrap transition-colors duration-(--duration-quick) ease-drey",
    active ? "border-link bg-selected text-link" : "border-line-strong bg-surface text-ink hover:bg-sunken",
  );
  const trigger = (
    <button type="button" aria-label={`${name}: ${active ? current.label : allLabel}`} className={cn("hit-area inline-flex h-full items-center gap-1.5 rounded-full outline-none focus-visible:shadow-none", active ? "pr-1 pl-3" : "px-3")}>
      <Icon name={active && current.icon ? current.icon : icon} size={14} />
      {active ? current.label : allLabel}
      <Icon name="chev-d" size={14} className={active ? "" : "text-muted"} />
    </button>
  );
  return (
    <span className={cn(pill, "focus-within:focus-ring", active && "motion-safe:animate-rise-in")}>
      <Menu
        align="start"
        trigger={trigger}
        items={[
          { label: allLabel, icon: !value ? "check" : undefined, onSelect: () => onChange("") },
          "separator",
          ...options.map((o) => ({ label: o.label, icon: o.value === value ? ("check" as const) : o.icon, onSelect: () => onChange(o.value) })),
        ]}
      />
      {active && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={`Clear ${name.toLowerCase()} filter`}
          className="hit-area mr-1 inline-flex size-6 items-center justify-center rounded-full text-link outline-none hover:bg-paper focus-visible:shadow-none"
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </span>
  );
}

const href = (h: Hit) => (h.folder ? folderHref(h.bucketName, h.key) : fileHref(h.bucketName, h.key));
const pathOf = (h: Hit) => `${h.bucketName}/${h.key.slice(0, h.key.length - h.name.length - (h.folder ? 1 : 0))}`;
const kindOf = (h: Hit) => (h.folder ? "folder" : fileKind(h.name));

const NAME_COLUMNS = "minmax(0,1fr) minmax(0,260px) 100px 130px";
const NAME_COLUMNS_PHONE = "minmax(0,1fr)";
const stretched = "outline-none after:absolute after:inset-0 after:content-['']";

export function SectionLabel({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <h2 className="mb-2 flex items-center gap-2 text-label tracking-[0.06em] text-muted uppercase">
      {children}
      <span className="tnum">· {count.toLocaleString()}</span>
    </h2>
  );
}

export function NameResults({ hits, q }: { hits: Hit[]; q: string }) {
  return (
    <Table label="Names and paths">
      <TableHeader columns={NAME_COLUMNS} phoneColumns={NAME_COLUMNS_PHONE}>
        <TableHead>Name</TableHead>
        <TableHead hideOnPhone>Location</TableHead>
        <TableHead hideOnPhone>Size</TableHead>
        <TableHead hideOnPhone>Modified</TableHead>
      </TableHeader>
      {hits.map((h) => (
        <TableRow
          key={h.bucketId + h.key}
          columns={NAME_COLUMNS}
          phoneColumns={NAME_COLUMNS_PHONE}
          interactive
          className="relative has-[a:focus-visible]:shadow-[inset_0_0_0_2px_var(--focus)]"
        >
          <TableCell>
            <span className="flex min-w-0 items-center gap-3 py-2">
              <FileIcon kind={kindOf(h)} />
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                  <Link href={href(h)} title={h.name} className={cn("font-medium text-ink no-underline ellipsis", stretched)}>
                    <Highlight text={h.name} q={q} />
                  </Link>
                  {h.shared && (
                    <Badge tone="link" icon="shared">
                      Shared
                    </Badge>
                  )}
                </span>
                <span className="font-mono text-small text-muted ellipsis md:hidden">
                  {pathOf(h)}
                  {!h.folder && <span className="font-sans"> · {formatBytes(h.size)}</span>}
                </span>
              </span>
            </span>
          </TableCell>
          <TableCell hideOnPhone muted>
            <span className="block font-mono text-small ellipsis" title={pathOf(h)}>
              {pathOf(h)}
            </span>
          </TableCell>
          <TableCell hideOnPhone muted>
            {h.folder ? "Folder" : formatBytes(h.size)}
          </TableCell>
          <TableCell hideOnPhone muted>
            {h.folder ? "" : <span title={formatDateTime(h.lastModified)}>{formatDate(h.lastModified)}</span>}
          </TableCell>
        </TableRow>
      ))}
    </Table>
  );
}

export function ContentResults({ hits }: { hits: Hit[] }) {
  return (
    <Card as="div" padding="none" className="overflow-hidden">
      <ul aria-label="Inside files">
        {hits.map((h) => (
          <li
            key={h.bucketId + h.key}
            className="relative flex gap-3 border-t border-line px-4 py-3.5 transition-colors duration-(--duration-instant) ease-drey first:border-t-0 hover:bg-sunken has-[a:focus-visible]:shadow-[inset_0_0_0_2px_var(--focus)]"
          >
            <FileIcon kind={kindOf(h)} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Link href={href(h)} title={h.name} className={cn("max-w-full font-medium text-ink no-underline ellipsis", stretched)}>
                  {h.name}
                </Link>
                {h.page ? <Badge icon="doc">Page {h.page}</Badge> : null}
                <span className="text-small text-muted" title={formatDateTime(h.lastModified)}>
                  {formatDate(h.lastModified)}
                </span>
              </div>
              {h.snippet && (
                <p className="line-clamp-2 text-small text-muted">
                  <Snippet text={h.snippet} />
                </p>
              )}
              <span className="font-mono text-caption font-normal text-muted ellipsis">{pathOf(h)}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
