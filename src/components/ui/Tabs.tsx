"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type TabItem<T extends string = string> = {
  value: T;
  label: React.ReactNode;
  icon?: IconName;
  count?: React.ReactNode;
  disabled?: boolean;
  content?: React.ReactNode;
};

export type TabsProps<T extends string = string> = {
  items: TabItem<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  "aria-label"?: string;
  className?: string;
  listClassName?: string;
  panelClassName?: string;
};

// The tab row scrolls sideways and clips, so the focus ring is drawn inside the tab.
const tabClass =
  "relative flex h-10 shrink-0 items-center gap-1.5 rounded-t-[8px] px-3 whitespace-nowrap no-underline transition-colors duration-(--duration-quick) ease-drey hover:text-ink focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] pointer-coarse:h-11";

function Count({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-sunken px-1.5 text-caption text-muted tnum">{children}</span>;
}

export function Tabs<T extends string = string>({ items, value, defaultValue, onValueChange, className, listClassName, panelClassName, ...aria }: TabsProps<T>) {
  return (
    <BaseTabs.Root
      value={value}
      defaultValue={defaultValue ?? items[0]?.value}
      onValueChange={(v) => onValueChange?.(v as T)}
      className={cn("min-w-0", className)}
    >
      <BaseTabs.List aria-label={aria["aria-label"]} className={cn("relative flex gap-1 overflow-x-auto border-b border-line", listClassName)}>
        {items.map((t) => (
          <BaseTabs.Tab
            key={t.value}
            value={t.value}
            disabled={t.disabled}
            className={cn(tabClass, "font-medium text-muted data-[active]:font-semibold data-[active]:text-ink data-[disabled]:opacity-45")}
          >
            {t.icon && <Icon name={t.icon} size={16} />}
            {t.label}
            {t.count != null && <Count>{t.count}</Count>}
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator className="absolute bottom-0 left-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left) rounded-full bg-ink transition-[translate,width] duration-(--duration-base) ease-drey" />
      </BaseTabs.List>
      {items.map((t) =>
        t.content === undefined ? null : (
          <BaseTabs.Panel key={t.value} value={t.value} className={cn("rounded-md pt-5 focus-visible:focus-ring", panelClassName)}>
            {t.content}
          </BaseTabs.Panel>
        ),
      )}
    </BaseTabs.Root>
  );
}

export type TabLinkItem = { href: string; label: React.ReactNode; icon?: IconName; count?: React.ReactNode; active?: boolean };

export function TabLinks({ items, className, ...aria }: { items: TabLinkItem[]; className?: string; "aria-label": string }) {
  const path = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  const [more, setMore] = useState({ before: false, after: false });
  const isActive = (t: TabLinkItem) => t.active ?? (path === t.href || path.startsWith(t.href + "/"));
  const activeIndex = items.findIndex(isActive);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const edges = () => {
      const before = root.scrollLeft > 2;
      const after = root.scrollLeft + root.clientWidth < root.scrollWidth - 2;
      setMore((m) => (m.before === before && m.after === after ? m : { before, after }));
    };
    const measure = () => {
      const el = root.querySelector<HTMLElement>('[aria-current="page"]');
      setBar(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
      edges();
    };
    const el = root.querySelector<HTMLElement>('[aria-current="page"]');
    if (el) root.scrollLeft = el.offsetLeft - (root.clientWidth - el.offsetWidth) / 2;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    root.addEventListener("scroll", edges, { passive: true });
    return () => {
      ro.disconnect();
      root.removeEventListener("scroll", edges);
    };
  }, [activeIndex, items.length]);
  // Tabs that run off an edge fade out there, so a cut-off label reads as "more this way".
  const fade = more.before || more.after ? `linear-gradient(to right, ${more.before ? "transparent, #000 40px" : "#000, #000"}, ${more.after ? "#000 calc(100% - 40px), transparent" : "#000"})` : undefined;
  return (
    <nav aria-label={aria["aria-label"]} className={cn("min-w-0", className)}>
      <div ref={ref} className="relative flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]" style={{ maskImage: fade, WebkitMaskImage: fade }}>
        {items.map((t, i) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={i === activeIndex ? "page" : undefined}
            className={cn(tabClass, i === activeIndex ? "font-semibold text-ink" : "font-medium text-muted")}
          >
            {t.icon && <Icon name={t.icon} size={16} />}
            {t.label}
            {t.count != null && <Count>{t.count}</Count>}
          </Link>
        ))}
        {bar && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 h-0.5 rounded-full bg-ink transition-[translate,width] duration-(--duration-base) ease-drey"
            style={{ width: bar.w, translate: `${bar.x}px 0` }}
          />
        )}
      </div>
    </nav>
  );
}
