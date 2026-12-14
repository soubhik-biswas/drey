"use client";

import Link from "next/link";
import { apiUrl } from "@/client/api";
import { fileHref, folderHref, formatBytes } from "@/client/format";
import {
  FileIcon,
  FileName,
  IconButton,
  LIBRARY_COLUMNS,
  LIBRARY_COLUMNS_PHONE,
  Menu,
  MiddleEllipsis,
  StatusMark,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  fileKind,
  type MenuEntry,
} from "@/components/ui";
import { StarMark } from "@/components/library/Star";
import { modifiedLabel, modifiedTitle, parentPath, plural, storageState } from "@/components/library/util";
import { softImage } from "@/client/soft-image";

export type StarredItem = {
  type: "file" | "folder";
  key: string;
  name: string;
  kind: string;
  size: number;
  lastModified: number | null;
  bucket: { id: number; name: string };
  parent: string;
  parentAccessible: boolean;
  starredAt: number;
  shared: number;
  thumb?: boolean;
  storageClass?: string | null;
  archived?: boolean;
  items?: number;
};

export const itemId = (i: Pick<StarredItem, "bucket" | "key">) => `${i.bucket.id}:${i.key}`;

export const itemHref = (i: StarredItem) => (i.type === "folder" ? folderHref(i.bucket.name, i.key) : fileHref(i.bucket.name, i.key));

export const placeLabel = (i: StarredItem) => (i.parent ? (i.parent.replace(/\/$/, "").split("/").pop() ?? i.bucket.name) : i.bucket.name);

const placePath = (i: StarredItem) => [i.bucket.name, parentPath(i.key)].filter(Boolean).join(" / ");

type ViewProps = { items: StarredItem[]; menu: (item: StarredItem) => MenuEntry[] };

export function StarredList({ items, menu }: ViewProps) {
  return (
    <Table label="Starred files and folders">
      <TableHeader columns={LIBRARY_COLUMNS} phoneColumns={LIBRARY_COLUMNS_PHONE}>
        <TableHead>Name</TableHead>
        <TableHead hideOnPhone>Where</TableHead>
        <TableHead hideOnPhone>Size</TableHead>
        <TableHead hideOnPhone>Modified</TableHead>
        <TableHead align="end">
          <span className="sr-only">Actions</span>
        </TableHead>
      </TableHeader>
      {items.map((i) => {
        const folder = i.type === "folder";
        const mark = folder ? null : storageState(i.storageClass);
        const sub = folder ? plural(i.items ?? 0, "item") : i.archived ? "Open it to bring it back" : null;
        return (
          <TableRow key={itemId(i)} data-flip-id={itemId(i)} data-star={itemId(i)} columns={LIBRARY_COLUMNS} phoneColumns={LIBRARY_COLUMNS_PHONE} interactive className="group max-md:min-h-16">
            <TableCell className="flex items-center gap-3">
              <Link href={itemHref(i)} className="flex min-w-0 flex-1 rounded-sm text-ink no-underline">
                <FileName
                  name={i.name}
                  kind={folder ? "folder" : fileKind(i.name)}
                  sub={
                    <>
                      {sub}
                      <span className="md:hidden">
                        {sub ? " · " : ""}
                        {placeLabel(i)} · {formatBytes(i.size)}
                      </span>
                    </>
                  }
                />
              </Link>
              <StarMark />
              {mark && <StatusMark state={mark} />}
            </TableCell>
            <TableCell hideOnPhone muted className="text-small">
              <span className="block ellipsis" title={placePath(i)}>
                {placePath(i)}
              </span>
            </TableCell>
            <TableCell hideOnPhone muted>
              {formatBytes(i.size)}
            </TableCell>
            <TableCell hideOnPhone muted>
              <span title={modifiedTitle(i.lastModified)}>{modifiedLabel(i.lastModified)}</span>
            </TableCell>
            <TableCell align="end">
              <Menu trigger={<IconButton icon="more" label={`More for ${i.name}`} variant="ghost" dense tooltip={false} />} items={menu(i)} />
            </TableCell>
          </TableRow>
        );
      })}
    </Table>
  );
}

export function StarredGrid({ items, menu }: ViewProps) {
  return (
    <ul aria-label="Starred files and folders" className="grid grid-cols-3 gap-1 md:grid-cols-4 md:gap-3 lg:grid-cols-6 lg:gap-4">
      {items.map((i) => {
        const folder = i.type === "folder";
        const kind = folder ? "folder" : fileKind(i.name);
        const mark = folder ? null : storageState(i.storageClass);
        const meta = folder ? plural(i.items ?? 0, "item") : placeLabel(i);
        return (
          <li key={itemId(i)} data-flip-id={itemId(i)} data-star={itemId(i)} className="group relative min-w-0">
            <Link href={itemHref(i)} aria-label={`Open ${i.name}`} className="block rounded-xs text-ink no-underline md:rounded-md">
              <span className="relative block aspect-[4/3] overflow-hidden rounded-xs bg-sunken md:rounded-md">
                {!folder && i.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img ref={softImage} src={apiUrl("/thumb", { bucket: i.bucket.id, key: i.key })} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center">
                    <FileIcon kind={kind} className={folder ? undefined : "bg-surface"} />
                  </span>
                )}
                <span className="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-sm bg-surface/90 max-sm:top-1 max-sm:right-1 max-sm:size-6">
                  <StarMark size={16} />
                </span>
                {mark && (
                  <span className="absolute bottom-2 left-2 rounded-sm bg-surface max-sm:hidden">
                    <StatusMark state={mark} />
                  </span>
                )}
              </span>
              <span className="mt-2 block px-0.5 max-sm:mt-1">
                <MiddleEllipsis text={i.name} className="text-small font-medium text-ink max-sm:text-caption" />
                <span className="block text-caption text-muted ellipsis max-sm:hidden" title={folder ? placePath(i) : `${placePath(i)} · ${modifiedTitle(i.lastModified) ?? ""}`}>
                  {meta}
                </span>
              </span>
            </Link>
            <span className="pointer-events-none absolute inset-x-0 top-0 flex aspect-[4/3] items-end justify-end p-1.5 max-sm:p-1">
              <span
                className={cn(
                  "pointer-events-auto rounded-[8px] bg-surface/90 shadow-xs transition-opacity duration-(--duration-instant) ease-drey",
                  "opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100",
                )}
              >
                <Menu trigger={<IconButton icon="more" label={`More for ${i.name}`} variant="ghost" dense tooltip={false} />} items={menu(i)} />
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
