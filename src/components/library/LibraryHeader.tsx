"use client";

import { ROLE_LABEL, formatChecked } from "@/client/format";
import { Breadcrumbs, Button, Chip, IconButton, Menu, Segmented, Select, cn, type MenuEntry } from "@/components/ui";
import { usePublishTitle } from "@/components/shell/title-store";
import type { BrowserLinks, Listing, Sort, ViewMode } from "./types";
import { DIR_WORDS, SORTS, SORT_LABEL, flip, withSort, type Sorting } from "./sorting";

export function LibraryHeader({
  data,
  links,
  rootPrefix,
  view,
  onView,
  sorting,
  onSort,
  mine,
  onMine,
  loading,
  busy,
  onRefresh,
  showUpload,
  showShare,
  showDownloadAll,
  onUploadFiles,
  onUploadFolder,
  onNewFolder,
  onShare,
  onDownloadAll,
  showRole,
  folderActions,
  organiseHref,
  headingRef,
  previewsNote,
  inApp = true,
}: {
  data: Listing;
  links: BrowserLinks;
  rootPrefix: string;
  view: ViewMode;
  onView: (v: ViewMode) => void;
  sorting: Sorting;
  onSort: (s: Sorting) => void;
  mine: boolean;
  onMine: (v: boolean) => void;
  loading: boolean;
  busy: boolean;
  onRefresh: () => void;
  showUpload: boolean;
  showShare: boolean;
  showDownloadAll: boolean;
  onUploadFiles: () => void;
  onUploadFolder: () => void;
  onNewFolder: () => void;
  onShare: () => void;
  onDownloadAll: () => void;
  showRole: boolean;
  folderActions?: { onRule: () => void; onBringBack: (() => void) | null; onLock: () => void } | null;
  organiseHref?: string | null;
  headingRef: React.Ref<HTMLHeadingElement>;
  previewsNote: boolean;
  inApp?: boolean;
}) {
  const bucketName = data.bucket.name;
  const words = DIR_WORDS[sorting.sort];
  const crumbs = data.crumbs.map((c, i) => {
    const last = i === data.crumbs.length - 1;
    const reachable = c.accessible && c.prefix.length >= rootPrefix.length;
    return { label: i === 0 && data.bucket.only ? "Library" : c.name, href: last || !reachable ? undefined : links.folder(bucketName, c.prefix) };
  });
  const atRoot = data.crumbs.length <= 1;
  const title = atRoot && data.bucket.only ? "Library" : (data.crumbs[data.crumbs.length - 1]?.name ?? bucketName);
  const owner = data.role === "owner";
  const above = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null;
  // The top of a storage is a main section for the owner; a guest's shared folder goes back to their list.
  const up = above?.href ? { href: above.href, label: above.label } : owner ? null : { href: "/shared", label: "Shared with you" };
  usePublishTitle(inApp ? title : null, inApp ? up : undefined);
  const mineCount = data.files.filter((f) => f.uploadedBy === data.you).length;
  const shareLabel = data.prefix ? "Share this folder" : "Share everything here";

  const phoneMenu: MenuEntry[] = [
    ...(data.can.upload
      ? [
          { label: "Upload files", icon: "upload" as const, onSelect: onUploadFiles },
          { label: "Upload a folder", icon: "folder-open" as const, onSelect: onUploadFolder },
          { label: "New folder", icon: "folder-plus" as const, onSelect: onNewFolder },
        ]
      : []),
    ...(showDownloadAll ? [{ label: "Download all", icon: "download" as const, onSelect: onDownloadAll, disabled: busy }] : []),
  ];

  const keeping: MenuEntry[] = folderActions
    ? [
        { label: "Set a rule for this folder", icon: "clock" as const, onSelect: folderActions.onRule },
        ...(folderActions.onBringBack ? [{ label: "Bring back this folder", icon: "restore" as const, onSelect: folderActions.onBringBack }] : []),
        { label: "Lock this folder", icon: "locked" as const, onSelect: folderActions.onLock },
      ]
    : [];
  const folderItems: MenuEntry[] = [
    ...(organiseHref ? [{ label: "Organise this folder", icon: "wand" as const, href: organiseHref }] : []),
    ...(keeping.length ? [{ submenu: "Storage and protection", icon: "shield-check" as const, items: keeping }] : []),
  ];
  const folderMenu: MenuEntry[] = folderItems.length ? [{ heading: data.prefix ? "This folder" : "Everything here" }, ...folderItems] : [];
  if (folderMenu.length) phoneMenu.push(...(phoneMenu.length ? ["separator" as const] : []), ...folderMenu);

  const share = showShare && (
    <Button type="button" icon="share" onClick={onShare} aria-label={shareLabel}>
      Share
    </Button>
  );
  const phoneMore = phoneMenu.length > 0 && (
    <Menu align="end" trigger={<IconButton icon="more" label="More options" variant="outline" tooltip={false} />} items={phoneMenu} />
  );

  return (
    <header className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {crumbs.length > 1 && <Breadcrumbs items={crumbs} className={inApp ? "max-md:hidden" : undefined} />}
          <h1
            ref={headingRef}
            tabIndex={-1}
            className={cn("text-h2 tracking-[-0.01em] ellipsis text-ink", inApp ? "max-md:sr-only" : "max-md:text-[22px] max-md:leading-7")}
            title={title}
          >
            {title}
          </h1>
          {atRoot && data.bucket.only && (
            <p className="text-small [overflow-wrap:anywhere] text-muted">
              Kept in your storage <span className="font-mono text-ink">{bucketName}</span>
            </p>
          )}
        </div>
        <div className={cn("flex items-center gap-2", inApp && "max-md:hidden")}>
          {share}
          {showDownloadAll && (
            <Button
              type="button"
              variant={data.can.upload && showUpload ? "default" : "primary"}
              icon="download"
              loading={busy}
              onClick={onDownloadAll}
              className="max-md:hidden"
            >
              Download all
            </Button>
          )}
          {data.can.upload && (
            <Button type="button" icon="folder-plus" onClick={onNewFolder} className="max-md:hidden">
              New folder
            </Button>
          )}
          {data.can.upload && showUpload && (
            <span className="max-md:hidden">
              <Menu
                align="end"
                trigger={
                  <Button type="button" variant="primary" icon="upload" iconEnd="chev-d">
                    Upload
                  </Button>
                }
                items={[
                  { label: "Upload files", icon: "upload", onSelect: onUploadFiles },
                  { label: "Upload a folder", icon: "folder-open", onSelect: onUploadFolder },
                ]}
              />
            </span>
          )}
          {folderMenu.length > 0 && (
            <span className="max-md:hidden">
              <Menu align="end" trigger={<IconButton icon="more" label={`More for ${title}`} variant="outline" />} items={folderMenu} />
            </span>
          )}
          {phoneMore && <span className="md:hidden">{phoneMore}</span>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className={cn("flex min-w-0 flex-wrap items-center gap-2", inApp && "max-md:flex-1")}>
          {showRole && <span className={cn("text-small text-muted", !inApp && "max-sm:basis-full")}>Your role: {ROLE_LABEL[data.role] ?? data.role}</span>}
          {data.role !== "owner" && mineCount > 0 && (
            <Chip icon="user" selected={mine} onClick={() => onMine(!mine)}>
              Added by you · {mineCount.toLocaleString("en-GB")}
            </Chip>
          )}
          {data.canCheck && (
            <span className="flex items-center gap-1 text-small text-muted">
              {data.checkedAt && <span>{formatChecked(data.checkedAt)}</span>}
              <Button type="button" size="sm" variant="ghost" icon="refresh" loading={loading} onClick={onRefresh}>
                {loading ? "Checking" : "Check now"}
              </Button>
            </span>
          )}
        </div>
        {inApp && (share || phoneMore) && (
          <span className="ml-auto flex shrink-0 items-center gap-2 self-start md:hidden">
            {share}
            {phoneMore}
          </span>
        )}
        {inApp && <span className="h-0 basis-full md:hidden" />}
        <span className={cn("flex-1", inApp && "max-md:hidden")} />
        <Select size="sm" aria-label="Sort by" value={sorting.sort} onChange={(e) => onSort(withSort(e.target.value as Sort))}>
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {SORT_LABEL[s]}
            </option>
          ))}
        </Select>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          icon="sort"
          aria-label={`Order: ${words[sorting.dir]}. Switch to ${words[flip(sorting.dir)].toLowerCase()}`}
          onClick={() => onSort({ sort: sorting.sort, dir: flip(sorting.dir) })}
        >
          {words[sorting.dir]}
        </Button>
        <Segmented<ViewMode>
          aria-label="View"
          iconOnly
          value={view}
          onValueChange={onView}
          options={[
            { value: "grid", label: "Grid", icon: "grid" },
            { value: "list", label: "List", icon: "list" },
          ]}
        />
      </div>
      {previewsNote && (
        <p className="text-small text-muted">
          Making previews: <span className="tnum">{(data.previews.total - data.previews.waiting).toLocaleString("en-GB")}</span> of{" "}
          <span className="tnum">{data.previews.total.toLocaleString("en-GB")}</span> done. Tiles fill in by themselves.
        </p>
      )}
    </header>
  );
}
