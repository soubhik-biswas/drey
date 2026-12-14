"use client";

import { useEffect, useMemo, useState } from "react";
import { ApiError, api, apiUrl } from "@/client/api";
import { formatBytes, formatDateTime, formatShortDate } from "@/client/format";
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  FileName,
  Icon,
  IconButton,
  LoadingRegion,
  Menu,
  Skeleton,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  cn,
  fileKind,
  toast,
  type MenuEntry,
} from "@/components/ui";
import type { Detail } from "./detail";
import { ZipUnpack } from "./ZipUnpack";

type Entry = {
  index: number;
  path: string;
  folder: boolean;
  size: number;
  compressedSize: number;
  modified: number | null;
  modifiedLocal: boolean;
  encrypted: boolean;
  supported: boolean;
};
type Listing = { size: number; comment: string; download: boolean; entries: Entry[] };
type Folder = { type: "folder"; name: string; path: string; children: Map<string, Node>; files: number; bytes: number };
type FileNode = { type: "file"; name: string; entry: Entry };
type Node = Folder | FileNode;

const COLUMNS = "minmax(0,1fr) 110px 130px 64px";
const PHONE_COLUMNS = "minmax(0,1fr) 64px";
const WAITING_GRID = "grid grid-cols-[minmax(0,1fr)_110px_130px_64px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_64px]";
const PAGE = 500;

function buildTree(entries: Entry[]): Folder {
  const root: Folder = { type: "folder", name: "", path: "", children: new Map(), files: 0, bytes: 0 };
  for (const e of entries) {
    const parts = e.path.replace(/\/$/, "").split("/");
    const leaf = e.folder ? null : parts.pop()!;
    let at = root;
    const trail: Folder[] = [root];
    for (const part of parts) {
      let next = at.children.get(`d:${part}`) as Folder | undefined;
      if (!next) {
        next = { type: "folder", name: part, path: `${at.path}${part}/`, children: new Map(), files: 0, bytes: 0 };
        at.children.set(`d:${part}`, next);
      }
      at = next;
      trail.push(at);
    }
    if (leaf !== null) {
      at.children.set(`f:${leaf}:${e.index}`, { type: "file", name: leaf, entry: e });
      for (const f of trail) (f.files++, (f.bytes += e.size));
    }
  }
  return root;
}

const collator = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });
function sorted(f: Folder): Node[] {
  return [...f.children.values()].sort((a, b) => (a.type === b.type ? collator.compare(a.name, b.name) : a.type === "folder" ? -1 : 1));
}

const KIND_LABEL: Record<string, string> = {
  image: "Photo",
  video: "Video",
  audio: "Audio",
  pdf: "PDF",
  doc: "Document",
  sheet: "Spreadsheet",
  slides: "Slides",
  code: "Code",
  markdown: "Markdown",
  text: "Text",
  file: "File",
};

const items = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "item" : "items"}`;

async function copyPath(path: string) {
  try {
    await navigator.clipboard.writeText(path);
    toast.ok("Path copied");
  } catch {
    toast.error("Couldn’t copy the path", { description: path });
  }
}

function RowMenu({ name, items: entries }: { name: string; items: MenuEntry[] }) {
  return <Menu align="end" trigger={<IconButton icon="more" label={`More options for ${name}`} variant="ghost" />} items={entries} />;
}

export function ZipPreview({ d, folderLink }: { d: Detail; folderLink?: (bucketName: string, prefix: string) => string }) {
  const [data, setData] = useState<Listing | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<Record<string, number>>({});

  useEffect(() => {
    let live = true;
    setError(null);
    setData(null);
    api<Listing>(`/zip/list?bucket=${d.bucket.id}&key=${encodeURIComponent(d.key)}`).then(
      (r) => {
        if (!live) return;
        setData(r);
        const top = buildTree(r.entries);
        const only = sorted(top);
        setOpen(new Set(only.length === 1 && only[0].type === "folder" ? [only[0].path] : []));
      },
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [d.bucket.id, d.key, attempt]);

  const tree = useMemo(() => (data ? buildTree(data.entries) : null), [data]);

  const rows = useMemo(() => {
    if (!tree) return [];
    const out: { node: Node; depth: number; more?: { path: string; hidden: number } }[] = [];
    const walk = (f: Folder, depth: number) => {
      const kids = sorted(f);
      const limit = shown[f.path] ?? PAGE;
      for (const node of kids.slice(0, limit)) {
        out.push({ node, depth });
        if (node.type === "folder" && open.has(node.path)) walk(node, depth + 1);
      }
      if (kids.length > limit) out.push({ node: f, depth, more: { path: f.path, hidden: kids.length - limit } });
    };
    walk(tree, 0);
    return out;
  }, [tree, open, shown]);

  if (error) {
    const code = error instanceof ApiError ? error.code : undefined;
    if (code === "not_zip" || code === "split_zip" || code === "too_many") {
      return (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            pose="confused"
            title="Can’t look inside this one"
            description={error.message}
            drawKey="zip-unreadable"
            actions={
              d.downloadUrl ? (
                <Button href={d.downloadUrl} external icon="download">
                  Download · {formatBytes(d.size)}
                </Button>
              ) : undefined
            }
          />
        </div>
      );
    }
    return (
      <div className="mx-auto w-full max-w-[640px] p-6 max-md:p-4">
        <Banner
          tone="bad"
          title="Couldn’t read the zip"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Banner>
      </div>
    );
  }

  if (!data || !tree) {
    return (
      <LoadingRegion label="Reading what’s inside" className="mx-auto w-full max-w-[1040px] px-8 py-6 max-md:px-0 max-md:py-4">
        <div className="max-md:px-4">
          <Skeleton className="h-14 w-full rounded-lg" />
          <div className="mt-4 mb-3 flex h-5 items-center">
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
        </div>
        <TableSkeleton
          label={null}
          grid={WAITING_GRID}
          rows={6}
          columns={[{ icon: true }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }]}
          className="max-md:rounded-none max-md:border-x-0"
        />
      </LoadingRegion>
    );
  }

  if (!tree.children.size) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState pose="searching" title="This zip is empty" description="There’s nothing packed inside it." drawKey="zip-empty" />
      </div>
    );
  }

  const toggle = (path: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className="mx-auto w-full max-w-[1040px] px-8 py-6 max-md:px-0 max-md:py-4">
      <div className="max-md:px-4">
        <ZipUnpack
          d={d}
          folderLink={folderLink}
          intro={
            data.download
              ? "You can look inside this zip without unpacking it, and save any single file from the list."
              : "You can look inside this zip. Downloads are turned off for this link, so files can’t be saved."
          }
        />
        <p className="mt-4 mb-3 text-small text-muted">
          {items(tree.files)} · {formatBytes(tree.bytes)} unpacked · {formatBytes(data.size)} as a zip
        </p>
      </div>
      <Table label={`Inside ${d.name}`} className="max-md:rounded-none max-md:border-x-0">
        <TableHeader columns={COLUMNS} phoneColumns={PHONE_COLUMNS}>
          <TableHead>Inside</TableHead>
          <TableHead hideOnPhone>Size</TableHead>
          <TableHead hideOnPhone>Modified</TableHead>
          <TableHead align="end" />
        </TableHeader>
        {rows.map(({ node, depth, more }) => {
          const pad = { paddingLeft: depth * 24 };
          if (more) {
            return (
              <TableRow key={`more:${more.path}`} columns={COLUMNS} phoneColumns={PHONE_COLUMNS}>
                <TableCell>
                  <div style={pad}>
                    <Button size="sm" variant="ghost" type="button" onClick={() => setShown((s) => ({ ...s, [more.path]: Infinity }))}>
                      Show {items(more.hidden)} more
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          }
          if (node.type === "folder") {
            const expanded = open.has(node.path);
            return (
              <TableRow key={`d:${node.path}`} columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className="motion-safe:animate-fade-in">
                <TableCell>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggle(node.path)}
                    className="hit-area flex w-full min-w-0 items-center gap-2 rounded-sm bg-transparent p-0 text-left"
                    style={pad}
                  >
                    <Icon
                      name="chev-r"
                      size={16}
                      className={cn("shrink-0 text-muted transition-transform duration-(--duration-quick) ease-move", expanded && "rotate-90")}
                    />
                    <FileName name={node.name} kind="folder" sub={<span className="md:hidden">{`${items(node.files)} · ${formatBytes(node.bytes)}`}</span>} />
                  </button>
                </TableCell>
                <TableCell hideOnPhone muted>
                  {formatBytes(node.bytes)}
                </TableCell>
                <TableCell hideOnPhone muted>
                  {items(node.files)}
                </TableCell>
                <TableCell align="end">
                  <RowMenu name={node.name} items={[{ label: "Copy path", icon: "copy", onSelect: () => void copyPath(node.path.replace(/\/$/, "")) }]} />
                </TableCell>
              </TableRow>
            );
          }
          const e = node.entry;
          const kind = fileKind(node.name);
          const when = e.modified ? formatShortDate(e.modified, { timeZone: e.modifiedLocal ? "UTC" : undefined }) : "—";
          const whenFull = e.modified ? formatDateTime(e.modified, { timeZone: e.modifiedLocal ? "UTC" : undefined }) : undefined;
          const canSave = data.download && !e.encrypted && e.supported;
          return (
            <TableRow key={`f:${e.index}`} columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className="motion-safe:animate-fade-in">
              <TableCell>
                <div className="flex min-w-0 items-center gap-2" style={pad}>
                  <span aria-hidden="true" className="w-4 shrink-0" />
                  <FileName
                    name={node.name}
                    kind={kind}
                    sub={
                      <>
                        <span className="md:hidden">{`${formatBytes(e.size)} · ${when}`}</span>
                        <span className="max-md:hidden">{KIND_LABEL[kind] ?? "File"}</span>
                      </>
                    }
                  />
                  {e.encrypted && (
                    <Badge tone="locked" icon="locked" className="shrink-0">
                      Password
                    </Badge>
                  )}
                </div>
              </TableCell>
              <TableCell hideOnPhone muted>
                {formatBytes(e.size)}
              </TableCell>
              <TableCell hideOnPhone muted>
                <span title={whenFull}>{when}</span>
              </TableCell>
              <TableCell align="end">
                <span className="inline-flex items-center gap-1">
                  {!e.supported && !e.encrypted && (
                    <span title="Packed in a way Drey can’t open" className="text-muted">
                      <Icon name="unknown" size={16} label="Packed in a way Drey can’t open" />
                    </span>
                  )}
                  <RowMenu
                    name={node.name}
                    items={[
                      ...(canSave ? [{ label: "Download this file", icon: "download" as const, href: apiUrl("/zip/entry", { bucket: d.bucket.id, key: d.key, index: e.index }), external: true }] : []),
                      { label: "Copy path", icon: "copy", onSelect: () => void copyPath(e.path) },
                    ]}
                  />
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </Table>
      {data.comment && <p className="mt-3 text-small break-words whitespace-pre-wrap text-muted max-md:px-4">{data.comment}</p>}
    </div>
  );
}
