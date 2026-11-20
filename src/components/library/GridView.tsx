"use client";

import Link from "next/link";
import { formatBytes } from "@/client/format";
import { Checkbox, FileIcon, Icon, IconButton, Menu, MiddleEllipsis, SectionTitle, StatusMark, cn, fileKind } from "@/components/ui";
import { selectBoxClass, type ItemsViewProps } from "./ListView";
import { modifiedLabel, modifiedTitle, plural, storageState } from "./util";

export function GridView({ bucketName, links, folders, files, selected, onToggle, rowMenu, thumbUrl }: ItemsViewProps) {
  const any = selected.size > 0;
  return (
    <div className="grid gap-6">
      {folders.length > 0 && (
        <section aria-label="Folders">
          <SectionTitle>Folders</SectionTitle>
          <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">
            {folders.map((f) => {
              const on = selected.has(f.key);
              return (
                <li
                  key={f.key}
                  data-key={f.key}
                  data-flip-id={f.key}
                  className={cn(
                    "group flex min-h-16 items-center gap-3 rounded-lg border px-3.5 py-3 transition-colors duration-(--duration-instant) ease-drey",
                    on ? "border-link bg-selected" : "border-line bg-surface hover:bg-sunken",
                  )}
                >
                  <span className={selectBoxClass(on, any)}>
                    <Checkbox checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                  </span>
                  <Link href={links.folder(bucketName, f.key)} className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-ink no-underline">
                    <FileIcon kind="folder" />
                    <span className="flex min-w-0 flex-col">
                      <MiddleEllipsis text={f.name} className="text-body font-semibold text-ink" />
                      <span className="text-caption font-normal text-muted ellipsis">
                        {plural(f.items, "item")} · {formatBytes(f.bytes)}
                        {f.shared ? ` · ${plural(f.shared, "share")}` : ""}
                      </span>
                    </span>
                  </Link>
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
          <ul className="mt-2.5 grid grid-cols-3 gap-1 md:grid-cols-4 md:gap-3 lg:grid-cols-6 lg:gap-4">
            {files.map((f) => {
              const on = selected.has(f.key);
              const mark = storageState(f.storageClass);
              const kind = fileKind(f.name);
              const ext = f.name.includes(".") ? f.name.split(".").pop()?.toUpperCase() : "";
              return (
                <li key={f.key} data-key={f.key} data-flip-id={f.key} className="group relative min-w-0">
                  <Link href={links.file(bucketName, f.key)} aria-label={`Open ${f.name}`} className="block rounded-xs text-ink no-underline md:rounded-md">
                    <span className="relative block aspect-[4/3] overflow-hidden rounded-xs bg-sunken md:rounded-md">
                      {f.thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbUrl(f.key)} alt="" loading="lazy" className="size-full object-cover" />
                      ) : (
                        <span className="flex size-full flex-col items-center justify-center gap-1.5">
                          <FileIcon kind={kind} className="bg-surface" />
                          {ext && <span className="text-label tracking-[0.06em] text-muted max-sm:hidden">{ext}</span>}
                        </span>
                      )}
                      {mark && (
                        <span className="absolute top-2 right-2 rounded-sm bg-surface max-sm:top-1 max-sm:right-1">
                          <StatusMark state={mark} className="max-sm:hidden" />
                          <span className={cn("inline-flex size-6 items-center justify-center rounded-sm border-[1.4px] border-current sm:hidden", mark === "freeze" ? "bg-freeze-tint text-freeze" : "bg-archive-tint text-archive")}>
                            <Icon name={mark} size={14} label={mark === "freeze" ? "Deep freeze" : "Archive"} />
                          </span>
                        </span>
                      )}
                      {on && <span aria-hidden="true" className="absolute inset-0 rounded-xs shadow-[inset_0_0_0_3px_var(--link)] md:rounded-md" />}
                    </span>
                    <span className="mt-2 block px-0.5 max-sm:mt-1">
                      <MiddleEllipsis text={f.name} className="text-small font-medium text-ink max-sm:text-caption" />
                      <span className="block text-caption text-muted ellipsis max-sm:hidden" title={modifiedTitle(f.lastModified)}>
                        {formatBytes(f.size)} · {modifiedLabel(f.lastModified)}
                        {f.shared ? " · Shared" : ""}
                      </span>
                    </span>
                  </Link>
                  <span className={cn("absolute top-2 left-2 rounded-[5px] bg-surface/90 max-sm:top-1 max-sm:left-1", selectBoxClass(on, any))}>
                    <Checkbox checked={on} onCheckedChange={() => onToggle(f.key)} aria-label={`Select ${f.name}`} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
