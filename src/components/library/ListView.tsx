"use client";

import { memo } from "react";
import Link from "next/link";
import { formatBytes, formatShortDate } from "@/client/format";
import { readyWords } from "@/components/storage/words";
import {
  Checkbox,
  FileIcon,
  FileName,
  IconButton,
  LIBRARY_COLUMNS,
  LIBRARY_COLUMNS_PHONE,
  Menu,
  StatusMark,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Icon,
  cn,
  fileKind,
  type MenuEntry,
} from "@/components/ui";
import type { BrowserLinks, FileItem, Folder } from "./types";
import { fileDate, modifiedLabel, modifiedTitle, plural, storageState } from "./util";
import { StarMark } from "./Star";
import { TagChips, TagDots, type TagInfo } from "@/components/tags/TagParts";
import { namesBut } from "./handling";
import { RenameField, type Renaming } from "./RenameField";
import { FolderMark } from "./FolderCover";
import { useItemMenu } from "./item-menu";
import { ariaSort, type Column, type Sorting } from "./sorting";
import type { TickState } from "./selection-actions";

export type ItemsViewProps = {
  bucketName: string;
  links: BrowserLinks;
  folders: Folder[];
  files: FileItem[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  rowMenu: (key: string, name: string) => MenuEntry[];
  thumbUrl: (key: string) => string;
  tagIndex?: { tags: Map<number, TagInfo>; files: Record<string, number[]> } | null;
  renaming?: Renaming | null;
};

export type ListViewProps = ItemsViewProps & {
  sorting: Sorting;
  onSortColumn: (column: Column) => void;
  ticked: TickState;
  onTickAll: () => void;
};

function SortHead({ column, sorting, onSortColumn, children }: { column: Column; sorting: Sorting; onSortColumn: (column: Column) => void; children: React.ReactNode }) {
  const state = ariaSort(sorting, column);
  return (
    <button
      type="button"
      onClick={() => onSortColumn(column)}
      className={cn(
        "group/sort hit-area -ml-1.5 inline-flex h-7 items-center gap-1 rounded-sm border-0 bg-transparent px-1.5 text-caption font-semibold transition-colors duration-(--duration-instant) ease-drey hover:bg-sunken hover:text-ink focus-visible:focus-ring",
        state === "none" ? "text-muted" : "text-ink",
      )}
    >
      {children}
      <Icon
        name="chev-d"
        size={14}
        className={cn(
          "transition-[rotate,opacity] duration-(--duration-quick) ease-drey",
          state === "ascending" && "rotate-180",
          state === "none" && "opacity-0 group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60",
        )}
      />
    </button>
  );
}

export function selectBoxClass(on: boolean, any: boolean) {
  return cn(
    "flex shrink-0 transition-opacity duration-(--duration-instant) ease-drey",
    on || any ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
  );
}

function SharingCell({ shared }: { shared: number }) {
  if (!shared) return <span className="text-muted">Not shared</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-ink">
      <Icon name="share" size={16} className="text-link" />
      {plural(shared, "share")}
    </span>
  );
}

export const ListView = memo(function ListView({ bucketName, links, folders, files, selected, onToggle, rowMenu, tagIndex, renaming, sorting, onSortColumn, ticked, onTickAll }: ListViewProps) {
  const any = selected.size > 0;
  const rowClass = "group max-md:min-h-16";
  const itemMenu = useItemMenu();
  return (
    <div className="[-webkit-touch-callout:none]" {...itemMenu}>
      <Table label="Files and folders">
        <TableHeader columns={LIBRARY_COLUMNS} phoneColumns={LIBRARY_COLUMNS_PHONE}>
          <TableHead sort={ariaSort(sorting, "name")} className="flex items-center gap-3">
            <Checkbox checked={ticked === "all"} indeterminate={ticked === "some"} onCheckedChange={onTickAll} aria-label="Select everything shown" />
            <SortHead column="name" sorting={sorting} onSortColumn={onSortColumn}>
              Name
            </SortHead>
          </TableHead>
          <TableHead hideOnPhone>Access</TableHead>
          <TableHead hideOnPhone sort={ariaSort(sorting, "size")}>
            <SortHead column="size" sorting={sorting} onSortColumn={onSortColumn}>
              Size
            </SortHead>
          </TableHead>
          <TableHead hideOnPhone sort={ariaSort(sorting, "date")}>
            <SortHead column="date" sorting={sorting} onSortColumn={onSortColumn}>
              Date
            </SortHead>
          </TableHead>
          <TableHead align="end">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableHeader>
        {folders.map((f) => {
          const on = selected.has(f.key);
          return (
            <TableRow key={f.key} data-key={f.key} data-flip-id={f.key} columns={LIBRARY_COLUMNS} phoneColumns={LIBRARY_COLUMNS_PHONE} selected={on} interactive className={rowClass}>
              <TableCell className="flex items-center gap-3">
                <span className={selectBoxClass(on, any)}>
                  <Checkbox checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                </span>
                {renaming?.key === f.key ? (
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <FolderMark look={f.look} />
                    <RenameField name={f.name} folder taken={namesBut(folders, f.key)} renaming={renaming} className="flex-1" />
                  </span>
                ) : (
                  <Link href={links.folder(bucketName, f.key)} className="flex min-w-0 flex-1 rounded-sm text-ink no-underline">
                    <FileName
                      name={f.name}
                      icon={<FolderMark look={f.look} />}
                      sub={
                        <>
                          {plural(f.items, "item")}
                          <span className="md:hidden">
                            {" · "}
                            {formatBytes(f.bytes)}
                            {f.shared ? ` · ${plural(f.shared, "share")}` : ""}
                          </span>
                        </>
                      }
                    />
                  </Link>
                )}
                {f.starred && <StarMark />}
              </TableCell>
              <TableCell hideOnPhone className="text-small">
                <SharingCell shared={f.shared} />
              </TableCell>
              <TableCell hideOnPhone muted>
                {formatBytes(f.bytes)}
              </TableCell>
              <TableCell hideOnPhone muted>
                <span title={modifiedTitle(f.lastModified)}>{modifiedLabel(f.lastModified)}</span>
              </TableCell>
              <TableCell align="end">
                <Menu trigger={<IconButton icon="more" label={`More for ${f.name}`} variant="ghost" dense tooltip={false} />} items={rowMenu(f.key, f.name)} />
              </TableCell>
            </TableRow>
          );
        })}
        {files.map((f) => {
          const on = selected.has(f.key);
          const mark = storageState(f.storageClass);
          return (
            <TableRow key={f.key} data-key={f.key} data-flip-id={f.key} columns={LIBRARY_COLUMNS} phoneColumns={LIBRARY_COLUMNS_PHONE} selected={on} interactive className={rowClass}>
              <TableCell className="flex items-center gap-3">
                <span className={selectBoxClass(on, any)}>
                  <Checkbox checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                </span>
                {renaming?.key === f.key ? (
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <FileIcon kind={fileKind(f.name)} />
                    <RenameField name={f.name} folder={false} taken={namesBut(files, f.key)} renaming={renaming} className="flex-1" />
                  </span>
                ) : (
                  <Link href={links.file(bucketName, f.key)} className="flex min-w-0 flex-1 rounded-sm text-ink no-underline">
                    <FileName
                      name={f.name}
                      kind={fileKind(f.name)}
                      sub={
                        f.comingBack?.state === "restoring" ? (
                          <>
                            Coming back · ready by {readyWords(f.comingBack.readyBy)}
                            <span className="md:hidden"> · {formatBytes(f.size)}</span>
                          </>
                        ) : f.comingBack?.state === "restored" ? (
                          <>
                            Back{f.comingBack.expiresAt ? ` until ${readyWords(f.comingBack.expiresAt)}` : ""}
                            <span className="md:hidden"> · {formatBytes(f.size)}</span>
                          </>
                        ) : f.lockedUntil ? (
                          <>
                            Locked until {formatShortDate(f.lockedUntil)}
                            <span className="md:hidden"> · {formatBytes(f.size)}</span>
                          </>
                        ) : f.archived ? (
                          <>
                            Open it to bring it back
                            <span className="md:hidden"> · {formatBytes(f.size)}</span>
                          </>
                        ) : (
                          <span className="md:hidden">
                            {formatBytes(f.size)} · {fileDate(f).label}
                            {f.shared ? ` · ${plural(f.shared, "share")}` : ""}
                          </span>
                        )
                      }
                    />
                  </Link>
                )}
                {f.starred && <StarMark />}
                {tagIndex && <TagChips ids={tagIndex.files[f.key]} tags={tagIndex.tags} className="max-lg:hidden" />}
                {tagIndex && <TagDots ids={tagIndex.files[f.key]} tags={tagIndex.tags} className="lg:hidden" />}
                {mark && <StatusMark state={mark} />}
                {f.lockedUntil && <StatusMark state="locked" />}
              </TableCell>
              <TableCell hideOnPhone className="text-small">
                <SharingCell shared={f.shared} />
              </TableCell>
              <TableCell hideOnPhone muted>
                {formatBytes(f.size)}
              </TableCell>
              <TableCell hideOnPhone muted>
                <span title={fileDate(f).title}>{fileDate(f).label}</span>
              </TableCell>
              <TableCell align="end">
                <Menu trigger={<IconButton icon="more" label={`More for ${f.name}`} variant="ghost" dense tooltip={false} />} items={rowMenu(f.key, f.name)} />
              </TableCell>
            </TableRow>
          );
        })}
      </Table>
    </div>
  );
});
