"use client";

import { useState } from "react";
import Link from "next/link";
import { apiUrl } from "@/client/api";
import { PathTail } from "@/components/admin/PathText";
import {
  Badge,
  Card,
  FileIcon,
  Icon,
  ListSkeleton,
  LoadingRegion,
  Menu,
  MiddleEllipsis,
  Skeleton,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  TileGridSkeleton,
  cn,
  fileKind,
  type IconName,
} from "@/components/ui";
import { folderHref, formatBytes, formatDate, formatDateTime } from "@/client/format";
import { listHref } from "@/client/opened-list";
import { TagChips, TagDots, type TagInfo } from "@/components/tags/TagParts";
import { softImage } from "@/client/soft-image";
import { waitingParts } from "./words";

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
  thumb?: boolean;
  tags?: number[];
};

type TagMap = Map<number, TagInfo>;
const NO_TAGS: TagMap = new Map();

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
    <span className={cn(pill, "has-[[aria-haspopup]:focus-visible]:focus-ring", active && "motion-safe:animate-rise-in")}>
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
          className="group/clear inline-flex h-full items-center justify-center rounded-full pr-1 pl-0.5 text-link pointer-coarse:min-h-11 pointer-coarse:px-2.5"
        >
          <span className="inline-flex size-6 items-center justify-center rounded-full group-hover/clear:bg-paper">
            <Icon name="close" size={12} />
          </span>
        </button>
      )}
    </span>
  );
}

const href = (h: Hit) => (h.folder ? folderHref(h.bucketName, h.key) : listHref(h, "search"));
const pathOf = (h: Hit) => `${h.bucketName}/${h.key.slice(0, h.key.length - h.name.length - (h.folder ? 1 : 0))}`;
const kindOf = (h: Hit) => (h.folder ? "folder" : fileKind(h.name));

const NAME_COLUMNS = "minmax(0,1fr) minmax(0,260px) 100px 130px";
const NAME_COLUMNS_PHONE = "minmax(0,1fr)";
const stretched = "outline-none after:absolute after:inset-0 after:content-['']";
const NAME_WAITING = "grid grid-cols-[minmax(0,1fr)_minmax(0,260px)_100px_130px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)]";
const PHOTO_GRID = "grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4";

export function SectionLabel({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <h2 className="mb-2 flex items-center gap-2 text-label tracking-[0.06em] text-muted uppercase">
      {children}
      <span className="tnum">· {count.toLocaleString("en-GB")}</span>
    </h2>
  );
}

export function NameResults({ hits, q, tags = NO_TAGS }: { hits: Hit[]; q: string; tags?: TagMap }) {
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
                    <Badge tone="shared" icon="shared">
                      Shared
                    </Badge>
                  )}
                  <TagChips ids={h.tags} tags={tags} className="max-lg:hidden" />
                  <TagDots ids={h.tags} tags={tags} className="lg:hidden" />
                </span>
                <span className="font-mono text-small text-muted ellipsis md:hidden">
                  {pathOf(h)}
                  {!h.folder && <span className="font-sans"> · {formatBytes(h.size)}</span>}
                </span>
              </span>
            </span>
          </TableCell>
          <TableCell hideOnPhone muted>
            <PathTail path={pathOf(h)} className="text-left font-mono text-small" />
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

export const hasPhotoTile = (h: Hit) => !h.folder && h.thumb === true && ["image", "video"].includes(h.kind ?? fileKind(h.name));

function PhotoTile({ h, tags }: { h: Hit; tags: TagMap }) {
  const [failed, setFailed] = useState(false);
  return (
    <li className="min-w-0">
      <Link href={href(h)} className="block rounded-md text-ink no-underline">
        <span className="relative block aspect-[4/3] overflow-hidden rounded-md bg-sunken">
          {failed ? (
            <span className="flex size-full items-center justify-center">
              <FileIcon kind={kindOf(h)} />
            </span>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={softImage} src={apiUrl("/thumb", { bucket: h.bucketId, key: h.key })} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
          )}
          {h.shared && (
            <span className="absolute top-2 right-2">
              <Badge tone="shared" icon="shared">
                Shared
              </Badge>
            </span>
          )}
        </span>
        <span className="mt-2 block px-0.5">
          <MiddleEllipsis text={h.name} className="text-small font-medium text-ink" />
          <PathTail path={pathOf(h)} className="text-left font-mono text-caption text-muted" />
          <TagChips ids={h.tags} tags={tags} className="mt-1" />
        </span>
      </Link>
    </li>
  );
}

export function PhotoResults({ hits, tags = NO_TAGS }: { hits: Hit[]; tags?: TagMap }) {
  return (
    <ul aria-label="Photos and videos" className={cn("grid", PHOTO_GRID)}>
      {hits.map((h) => (
        <PhotoTile key={h.bucketId + h.key} h={h} tags={tags} />
      ))}
    </ul>
  );
}

export function ContentResults({ hits, tags = NO_TAGS }: { hits: Hit[]; tags?: TagMap }) {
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
                <TagChips ids={h.tags} tags={tags} max={3} />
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

// Shaped like the sections the chosen Type filter can bring back.
export function SearchWaiting({ kind }: { kind: string }) {
  const parts = waitingParts(kind);
  const alone = parts.length === 1;
  return (
    <LoadingRegion label="Searching">
      <div className="mb-3 flex h-[26px] items-center">
        <Skeleton className="h-4 w-24" />
      </div>
      {parts.map((part) => (
        <div key={part} className="mb-6">
          <div className="mb-2 flex h-5 items-center">
            <Skeleton className="h-2.5 w-32" />
          </div>
          {part === "photos" ? (
            <TileGridSkeleton label={null} count={alone ? 8 : 4} grid={PHOTO_GRID} caption={2} />
          ) : part === "names" ? (
            <TableSkeleton
              label={null}
              rows={alone ? 6 : 4}
              grid={NAME_WAITING}
              columns={[{ icon: true }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { className: "max-md:hidden" }]}
            />
          ) : (
            <ListSkeleton label={null} rows={3} lines={3} mark="size-7 rounded-[7px]" row="px-4 py-3.5" className="overflow-hidden rounded-lg border border-line bg-surface" />
          )}
        </div>
      ))}
    </LoadingRegion>
  );
}
