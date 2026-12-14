"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { WaitMark } from "./Spinner";
import { waitingPress } from "./menu-wait";

export type MenuAction = {
  label: string;
  icon?: IconName;
  onSelect?: () => unknown;
  // The action answers later: the menu stays open and the item shows it is working until onSelect's promise settles.
  waits?: boolean;
  href?: string;
  external?: boolean;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
};

export type MenuSub = { submenu: string; icon?: IconName; items: MenuEntry[] };

export type MenuEntry = MenuAction | "separator" | { heading: string } | MenuSub;

export type MenuProps = {
  trigger: React.ReactElement<Record<string, unknown>>;
  items: MenuEntry[];
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

export const menuItemClass =
  "flex h-9 select-none items-center gap-2.5 rounded-[8px] px-2.5 text-body no-underline outline-none transition-none data-[disabled]:opacity-45 data-[highlighted]:bg-sunken pointer-coarse:h-11";

export const menuPopupClass =
  "max-h-(--available-height) min-w-[220px] origin-(--transform-origin) overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-lg outline-none transition-[opacity,scale] duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:scale-[.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit";

const CloseMenu = createContext<() => void>(() => {});

function Body({ item, busy }: { item: MenuAction; busy?: boolean }) {
  return (
    <>
      {item.checked !== undefined && (
        <span className="inline-flex size-[18px] shrink-0 items-center justify-center text-link">{item.checked && <Icon name="check" size={16} />}</span>
      )}
      {busy ? <WaitMark size={18} className="text-muted" /> : item.icon && <Icon name={item.icon} size={18} className={item.danger ? "" : "text-muted"} />}
      <span className="min-w-0 flex-1 ellipsis">{item.label}</span>
      {item.shortcut && <span className="ml-auto pl-3 text-caption text-muted">{item.shortcut}</span>}
    </>
  );
}

function WaitingItem({ item, className }: { item: MenuAction; className: string }) {
  const close = useContext(CloseMenu);
  const [busy, setBusy] = useState(false);
  const now = useRef({ run: item.onSelect, close, shown: true });
  now.current.run = item.onSelect;
  now.current.close = close;
  useEffect(() => {
    now.current.shown = true;
    return () => {
      now.current.shown = false;
    };
  }, []);
  // A menu closed and opened again while the action ran has new items, so the old one neither marks nor closes it.
  const [press] = useState(() =>
    waitingPress(
      () => now.current.run?.(),
      { busy: (b) => now.current.shown && setBusy(b), done: () => now.current.shown && now.current.close() },
    ),
  );
  return (
    <BaseMenu.Item onClick={press} closeOnClick={false} disabled={item.disabled} aria-busy={busy || undefined} className={className} label={item.label}>
      <Body item={item} busy={busy} />
    </BaseMenu.Item>
  );
}

function Entry({ item }: { item: MenuEntry }) {
  if (item === "separator") return <BaseMenu.Separator className="mx-1 my-1.5 h-px bg-line" />;
  if ("heading" in item)
    return (
      <div role="presentation" className="px-2.5 pt-2 pb-1 text-label tracking-[0.06em] text-muted uppercase">
        {item.heading}
      </div>
    );
  if ("submenu" in item)
    return (
      <BaseMenu.SubmenuRoot>
        <BaseMenu.SubmenuTrigger className={cn(menuItemClass, "text-ink data-[popup-open]:bg-sunken")}>
          {item.icon && <Icon name={item.icon} size={18} className="text-muted" />}
          <span className="min-w-0 flex-1 ellipsis">{item.submenu}</span>
          <Icon name="chev-r" size={16} className="ml-auto text-muted" />
        </BaseMenu.SubmenuTrigger>
        <BaseMenu.Portal>
          <BaseMenu.Positioner sideOffset={6} alignOffset={-6} collisionPadding={12} className="z-50 outline-none">
            <BaseMenu.Popup className={menuPopupClass}>
              <Entries items={item.items} />
            </BaseMenu.Popup>
          </BaseMenu.Positioner>
        </BaseMenu.Portal>
      </BaseMenu.SubmenuRoot>
    );
  // The danger colour and the default one are equal in weight, so only one of them may be on the item.
  const cls = cn(menuItemClass, item.danger ? "text-bad" : "text-ink");
  if (item.href) {
    const anchor = item.external || /^[a-z]+:/i.test(item.href) ? <a href={item.href} /> : <Link href={item.href} />;
    return (
      <BaseMenu.LinkItem render={anchor} className={cls} label={item.label}>
        <Body item={item} />
      </BaseMenu.LinkItem>
    );
  }
  if (item.checked !== undefined)
    return (
      <BaseMenu.CheckboxItem checked={item.checked} onCheckedChange={() => item.onSelect?.()} closeOnClick disabled={item.disabled} className={cls} label={item.label}>
        <Body item={item} />
      </BaseMenu.CheckboxItem>
    );
  if (item.waits) return <WaitingItem item={item} className={cls} />;
  return (
    <BaseMenu.Item onClick={item.onSelect} disabled={item.disabled} className={cls} label={item.label}>
      <Body item={item} />
    </BaseMenu.Item>
  );
}

function Entries({ items }: { items: MenuEntry[] }) {
  return items.map((item, i) => <Entry key={typeof item === "string" ? `s${i}` : "heading" in item ? `h${i}` : "submenu" in item ? item.submenu : item.label} item={item} />);
}

export function Menu({ trigger, items, side = "bottom", align = "end", open, onOpenChange, className }: MenuProps) {
  const [own, setOwn] = useState(false);
  const change = (o: boolean) => {
    setOwn(o);
    onOpenChange?.(o);
  };
  return (
    <BaseMenu.Root open={open ?? own} onOpenChange={change}>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner side={side} align={align} sideOffset={6} collisionPadding={12} className="z-50 outline-none">
          <BaseMenu.Popup className={cn(menuPopupClass, className)}>
            <CloseMenu.Provider value={() => change(false)}>
              <Entries items={items} />
            </CloseMenu.Provider>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
