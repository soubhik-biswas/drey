"use client";

import Link from "next/link";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { Menu } from "./Menu";

export type Crumb = { label: string; href?: string };

export function Breadcrumbs({ items, max = 4, className }: { items: Crumb[]; max?: number; className?: string }) {
  const collapse = items.length > max;
  const head = collapse ? items.slice(0, 1) : items;
  const hidden = collapse ? items.slice(1, items.length - (max - 2)) : [];
  const tail = collapse ? items.slice(items.length - (max - 2)) : [];
  const sep = <Icon name="chev-r" size={14} className="text-muted" />;
  // The open folder is also the page heading, so it gives up room before the folders above it.
  const row = "flex min-w-0 items-center gap-1.5";
  const crumb = (c: Crumb, last: boolean) =>
    last || !c.href ? (
      <span aria-current={last ? "page" : undefined} title={c.label} className={cn("min-w-0 max-w-[28ch] ellipsis", last ? "font-semibold text-ink" : "text-muted")}>
        {c.label}
      </span>
    ) : (
      <Link href={c.href} title={c.label} className="block min-w-0 max-w-[20ch] rounded-xs text-muted no-underline ellipsis hover:text-ink hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">
        {c.label}
      </Link>
    );
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-body">
        {head.map((c, i) => (
          <li key={`h${i}`} className={cn(row, !collapse && i === items.length - 1 && "flex-1")}>
            {i > 0 && sep}
            {crumb(c, !collapse && i === items.length - 1)}
          </li>
        ))}
        {collapse && (
          <li className="flex shrink-0 items-center gap-1.5">
            {sep}
            <Menu
              align="start"
              trigger={
                <button type="button" aria-label={`${hidden.length} more folders`} className="hit-area rounded-xs px-1 text-muted hover:bg-sunken hover:text-ink">
                  …
                </button>
              }
              items={hidden.map((c) => ({ label: c.label, href: c.href, icon: "folder" as const }))}
            />
          </li>
        )}
        {tail.map((c, i) => (
          <li key={`t${i}`} className={cn(row, i === tail.length - 1 && "flex-1")}>
            {sep}
            {crumb(c, i === tail.length - 1)}
          </li>
        ))}
      </ol>
    </nav>
  );
}
