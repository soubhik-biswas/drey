"use client";

import Link from "next/link";
import { fileHref, folderHref, formatBytes, formatDateTime, formatShortDate } from "@/client/format";
import { listHref, rememberOpened } from "@/client/opened-list";
import { EmptyState, FileName, IconButton, Menu, StatusMark, Table, TableCell, TableHead, TableHeader, TableRow, TableSkeleton, fileKind } from "@/components/ui";
import { storageState } from "@/components/library/util";
import { TagChips, TagDots, type TagInfo } from "./TagParts";

export type MatchItem = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  size: number;
  lastModified: number;
  kind: string;
  storageClass: string | null;
  thumb: boolean;
  tags: number[];
};

const COLUMNS = "minmax(0,1fr) 90px 110px 40px";
const PHONE = "minmax(0,1fr) 40px";
const WAITING_GRID = "grid grid-cols-[minmax(0,1fr)_90px_110px_40px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_40px]";

const parentOf = (key: string) => key.slice(0, key.lastIndexOf("/") + 1);

export function MatchList({
  result,
  tags,
  emptyTitle,
  emptyText,
  listLabel,
}: {
  result: { items: MatchItem[]; total: number } | null;
  tags: Map<number, TagInfo>;
  emptyTitle: string;
  emptyText: string;
  listLabel?: string;
}) {
  if (!result)
    return (
      <TableSkeleton
        label="Finding files"
        rows={4}
        grid={WAITING_GRID}
        columns={[{ icon: true, lines: 2 }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }]}
      />
    );
  if (!result.items.length) return <EmptyState size="compact" pose="searching" title={emptyTitle} description={emptyText} drawKey="smart-empty" />;
  const manyStorages = new Set(result.items.map((i) => i.bucketId)).size > 1;
  const open = (f: MatchItem) => (listLabel ? listHref(f, "tags") : fileHref(f.bucketName, f.key));
  const noteOpened = listLabel ? rememberOpened("tags", listLabel, () => result.items) : undefined;
  return (
    <div onClickCapture={noteOpened}>
      <Table label="Matching files">
        <TableHeader columns={COLUMNS} phoneColumns={PHONE}>
          <TableHead>Name</TableHead>
          <TableHead hideOnPhone>Size</TableHead>
          <TableHead hideOnPhone>Modified</TableHead>
          <TableHead align="end">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableHeader>
        {result.items.map((f) => {
          const mark = storageState(f.storageClass);
          const where = parentOf(f.key);
          const place = [manyStorages ? f.bucketName : "", where.replace(/\/$/, "")].filter(Boolean).join(" · ") || f.bucketName;
          return (
            <TableRow key={`${f.bucketId}:${f.key}`} columns={COLUMNS} phoneColumns={PHONE} interactive className="max-md:min-h-16">
              <TableCell className="flex items-center gap-3">
                <Link href={open(f)} className="flex min-w-0 flex-1 rounded-sm text-ink no-underline">
                  <FileName
                    name={f.name}
                    kind={fileKind(f.name)}
                    sub={
                      <>
                        {place}
                        <span className="md:hidden">
                          {" · "}
                          {formatBytes(f.size)}
                        </span>
                      </>
                    }
                  />
                </Link>
                <TagChips ids={f.tags} tags={tags} className="max-lg:hidden" />
                <TagDots ids={f.tags} tags={tags} className="lg:hidden" />
                {mark && <StatusMark state={mark} />}
              </TableCell>
              <TableCell hideOnPhone muted>
                {formatBytes(f.size)}
              </TableCell>
              <TableCell hideOnPhone muted>
                <span title={formatDateTime(f.lastModified)}>{formatShortDate(f.lastModified)}</span>
              </TableCell>
              <TableCell align="end">
                <Menu
                  trigger={<IconButton icon="more" label={`More for ${f.name}`} variant="ghost" dense tooltip={false} />}
                  items={[
                    { label: "Open", icon: "eye", href: open(f) },
                    { label: "Show in its folder", icon: "folder-open", href: folderHref(f.bucketName, where) },
                  ]}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </Table>
      {result.total > result.items.length && (
        <p className="mt-2 text-small text-muted">
          Showing the {result.items.length.toLocaleString("en-GB")} most recently changed of {result.total.toLocaleString("en-GB")}. Add a rule to narrow it down.
        </p>
      )}
    </div>
  );
}
