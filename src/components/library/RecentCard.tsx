"use client";

import Link from "next/link";
import { calendarDayOffset, formatBytes, formatDateTime, formatShortDate, formatWhen } from "@/client/format";
import { Card, FileIcon, fileKind } from "@/components/ui";
import type { BrowserLinks, FileItem } from "./types";
import { parentPath } from "./util";

const SHOWN = 3;

export function RecentCard({ files, bucketName, links }: { files: FileItem[]; bucketName: string; links: BrowserLinks }) {
  return (
    <Card as="section" padding="none" aria-labelledby="recent-title" className="px-5 pt-4 pb-2 max-sm:px-4">
      <h2 id="recent-title" className="text-h3 text-ink">
        Recent
      </h2>
      <p className="text-small text-muted">Files added or changed lately in {bucketName}.</p>
      <ul className="mt-2">
        {files.slice(0, SHOWN).map((f) => {
          const where = parentPath(f.key);
          const near = calendarDayOffset(f.lastModified) >= -1;
          return (
            <li key={f.key} className="border-t border-line">
              <Link href={links.file(bucketName, f.key)} className="-mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-2.5 text-ink no-underline hover:bg-sunken" title={f.key}>
                <FileIcon kind={fileKind(f.name)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold ellipsis">{f.name}</span>
                  <span className="block text-small text-muted ellipsis">
                    {where || "Top level"} · {formatBytes(f.size)}
                  </span>
                </span>
                <span className="shrink-0 text-small text-muted" title={formatDateTime(f.lastModified)}>
                  {near ? formatWhen(f.lastModified) : formatShortDate(f.lastModified)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
