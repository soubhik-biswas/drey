"use client";

import { useMemo } from "react";
import { plural } from "@/client/format";
import { cn } from "@/components/ui";
import { readSheet } from "./sheet";

export function SheetTable({ name, source }: { name: string; source: string }) {
  const sheet = useMemo(() => readSheet(name, source), [name, source]);
  const columns = sheet.head.length;
  if (!columns) return <p className="p-6 text-body text-muted max-md:p-4">This file has no rows. Switch to Text to see what’s in it.</p>;
  const cut = [
    sheet.moreRows > 0 ? `the first ${plural(sheet.rows.length, "row")} of ${(sheet.rows.length + sheet.moreRows).toLocaleString("en-GB")}` : "",
    sheet.moreColumns > 0 ? `the first ${plural(columns, "column")} of ${(columns + sheet.moreColumns).toLocaleString("en-GB")}` : "",
  ].filter(Boolean);
  const head = "sticky top-0 border-b border-line-strong bg-paper whitespace-nowrap";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div role="region" aria-label={`${name} as a table`} tabIndex={0} className="min-h-0 flex-1 overflow-auto focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none">
        <table className="w-max min-w-full border-separate border-spacing-0 text-body">
          <thead>
            <tr>
              <th scope="col" className={cn(head, "left-0 z-[3] w-px text-right")}>
                <span className="sr-only">Row</span>
              </th>
              {sheet.head.map((title, j) => (
                <th key={j} scope="col" className={cn(head, "z-[2]", sheet.numeric[j] && "text-right")}>
                  {title || `Column ${j + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, i) => (
              <tr key={i}>
                <th scope="row" className="sticky left-0 z-[1] bg-surface text-right font-normal tnum">
                  {i + 1}
                </th>
                {row.map((value, j) => (
                  <td key={j} className={cn("max-w-[360px] bg-surface break-words whitespace-pre-wrap text-ink", sheet.numeric[j] && "text-right tnum")}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cut.length > 0 && (
        <p className="shrink-0 border-t border-line bg-paper px-4 py-2 text-small text-muted max-md:px-3" role="note">
          Showing {cut.join(" and ")}. Switch to Text to see the whole file.
        </p>
      )}
    </div>
  );
}
