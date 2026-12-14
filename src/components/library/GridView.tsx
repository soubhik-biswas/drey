"use client";

import { memo, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { flightId } from "@/client/flight";
import { formatBytes } from "@/client/format";
import { Checkbox, FileIcon, Icon, IconButton, Menu, MiddleEllipsis, SectionTitle, StatusMark, cn, fileKind } from "@/components/ui";
import { KIND_INK, badgeKind, kindIcon, typeLabel } from "@/components/ui/file-kind";
import { selectBoxClass, type ItemsViewProps } from "./ListView";
import { TagDots } from "@/components/tags/TagParts";
import { fileDate, plural, storageState, thumbNeedsBadge } from "./util";
import { StarMark } from "./Star";
import { namesBut } from "./handling";
import { RenameField } from "./RenameField";
import { FOLDER_EDGE, FolderCover } from "./FolderCover";
import { landOnTile, noteTile } from "./tile-flight";
import { softImage } from "@/client/soft-image";
import { useItemMenu } from "./item-menu";

export const GridView = memo(function GridView({ bucketName, links, folders, files, selected, onToggle, rowMenu, thumbUrl, tagIndex, renaming }: ItemsViewProps) {
  const any = selected.size > 0;
  const tiles = useRef<HTMLUListElement>(null);
  const some = files.length > 0;
  const itemMenu = useItemMenu();
  useLayoutEffect(() => {
    if (some) landOnTile(tiles.current);
  }, [some]);
  return (
    <div className="grid gap-6 [-webkit-touch-callout:none]" {...itemMenu}>
      {folders.length > 0 && (
        <section aria-label="Folders">
          <SectionTitle>Folders</SectionTitle>
          <ul className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-3">
            {folders.map((f) => {
              const on = selected.has(f.key);
              if (renaming?.key === f.key)
                return (
                  <li key={f.key} data-key={f.key} data-flip-id={f.key} className="flex min-h-16 items-center gap-3 rounded-lg border border-link bg-surface px-3.5 py-3">
                    <FolderCover folder={f} thumbUrl={thumbUrl} />
                    <RenameField name={f.name} folder taken={namesBut(folders, f.key)} renaming={renaming} className="flex-1" />
                  </li>
                );
              return (
                <li
                  key={f.key}
                  data-key={f.key}
                  data-flip-id={f.key}
                  className={cn(
                    "group relative flex min-h-16 items-center gap-3 rounded-lg border px-3.5 py-3 transition-[background-color,border-color,translate,box-shadow] duration-(--duration-quick) ease-drey hover:shadow-xs motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0",
                    on ? "border-link bg-selected" : cn(f.look?.color ? FOLDER_EDGE[f.look.color] : "border-line", "bg-surface hover:bg-sunken"),
                  )}
                >
                  <span className={cn("absolute top-[18px] left-5 z-1", selectBoxClass(on, any))}>
                    <Checkbox onPhoto checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                  </span>
                  <Link href={links.folder(bucketName, f.key)} className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-ink no-underline">
                    <FolderCover folder={f} thumbUrl={thumbUrl} />
                    <span className="flex min-w-0 flex-col">
                      <MiddleEllipsis text={f.name} className="text-body font-semibold text-ink" />
                      <span className="text-caption font-normal text-muted ellipsis">
                        {plural(f.items, "item")} · {formatBytes(f.bytes)}
                        {f.shared ? ` · ${plural(f.shared, "share")}` : ""}
                      </span>
                    </span>
                  </Link>
                  {f.starred && <StarMark />}
                  <Menu trigger={<IconButton icon="more" label={`More for ${f.name}`} variant="ghost" dense tooltip={false} />} items={rowMenu(f.key, f.name)} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {files.length > 0 && (
        <section aria-label="Files">
          <SectionTitle>Files</SectionTitle>
          <ul ref={tiles} className="mt-2.5 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {files.map((f) => {
              const on = selected.has(f.key);
              const mark = f.lockedUntil ? "locked" : storageState(f.storageClass);
              const kind = fileKind(f.name);
              const ext = typeLabel(f.name);
              const editing = renaming?.key === f.key ? renaming : null;
              const badge = thumbNeedsBadge(kind, f.thumb);
              return (
                <li key={f.key} data-key={f.key} data-flip-id={f.key} className="group relative min-w-0 transition-[translate] duration-(--duration-quick) ease-drey motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0">
                  <Link href={links.file(bucketName, f.key)} onClick={noteTile} className="block rounded-md text-ink no-underline">
                    <span data-flight-id={f.thumb ? flightId(bucketName, f.key) : undefined} className="relative block aspect-[4/3] overflow-hidden rounded-md bg-sunken transition-[box-shadow] duration-(--duration-quick) ease-drey group-hover:shadow-sm">
                      {f.thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img ref={softImage} src={thumbUrl(f.key)} alt="" loading="lazy" className="size-full object-cover" />
                      ) : (
                        <span className={cn("flex size-full flex-col items-center justify-center gap-1.5", f.previewPending && "preview-wait")} title={f.previewPending ? "Preview on its way" : undefined}>
                          <FileIcon kind={kind} />
                          {ext && (
                            <span aria-hidden="true" className="text-label tracking-[0.06em] text-muted">
                              {ext}
                            </span>
                          )}
                        </span>
                      )}
                      {mark && (
                        <span className="absolute top-2 right-2 rounded-sm bg-surface">
                          <StatusMark state={mark} />
                        </span>
                      )}
                      {(badge || tagIndex?.files[f.key]) && (
                        <span className="absolute bottom-2 left-2 flex items-center gap-1.5 max-sm:bottom-1 max-sm:left-1">
                          {badge && (
                            <span aria-hidden="true" className="on-photo inline-flex size-[22px] shrink-0 items-center justify-center rounded-full">
                              <Icon name={kindIcon[kind]} size={13} />
                            </span>
                          )}
                          {tagIndex?.files[f.key] && <TagDots ids={tagIndex.files[f.key]} tags={tagIndex.tags} className="on-photo rounded-full px-1.5 py-1" />}
                        </span>
                      )}
                      {on && <span aria-hidden="true" className="absolute inset-0 rounded-md shadow-[inset_0_0_0_3px_var(--link)]" />}
                    </span>
                    {!editing && (
                      <span className="mt-2 block px-0.5">
                        <span className="flex min-w-0 items-center gap-1">
                          {f.starred && <StarMark size={12} />}
                          <MiddleEllipsis text={f.name} className="min-w-0 text-small font-medium text-ink" />
                        </span>
                        <span className="block text-caption text-muted ellipsis max-sm:sr-only" title={fileDate(f).title}>
                          {ext && <span className={cn("font-semibold", KIND_INK[badgeKind(kind)])}>{ext}</span>}
                          {ext && " · "}
                          {formatBytes(f.size)} · {fileDate(f).label}
                          {f.shared ? " · " : ""}
                          {f.shared ? <span className="font-semibold text-group-sharing">Shared</span> : null}
                        </span>
                      </span>
                    )}
                  </Link>
                  {editing && <RenameField name={f.name} folder={false} taken={namesBut(files, f.key)} renaming={editing} className="mt-2" />}
                  <span className={cn("absolute top-2 left-2", selectBoxClass(on, any))}>
                    <Checkbox onPhoto checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                  </span>
                  <span className="pointer-events-none absolute inset-x-0 top-0 flex aspect-[4/3] items-end justify-end p-1.5">
                    <span
                      className={cn(
                        "pointer-events-auto transition-opacity duration-(--duration-instant) ease-drey",
                        "opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100",
                      )}
                    >
                      <Menu trigger={<IconButton icon="more" label={`More for ${f.name}`} variant="glass" dense tooltip={false} />} items={rowMenu(f.key, f.name)} />
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
});
