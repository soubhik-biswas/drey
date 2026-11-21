"use client";

import { usePathname } from "next/navigation";
import { Icon, Kbd } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { UploadButton } from "./UploadButton";
import { openPalette, useShortcutLabel } from "./palette-store";
import { isViewerPath, type Me } from "./nav";

export function TopBar({ me }: { me: Me }) {
  const path = usePathname();
  const shortcut = useShortcutLabel();
  if (isViewerPath(path)) return null;
  return (
    <header className="sticky top-0 z-20 flex h-(--topbar-height) shrink-0 items-center gap-3 border-b border-line bg-paper px-5 max-md:hidden lg:px-6">
      <button
        type="button"
        onClick={openPalette}
        aria-keyshortcuts="Meta+K Control+K"
        className="flex h-10 w-[360px] min-w-0 items-center gap-2.5 rounded-[12px] border border-transparent bg-sunken px-3.5 text-left text-body text-muted transition-[border-color] duration-(--duration-quick) ease-drey hover:border-line-strong lg:w-[440px]"
      >
        <Icon name="search" size={16} />
        <span className="min-w-0 flex-1 ellipsis">Search files or go to a page</span>
        <Kbd className="max-lg:hidden">{shortcut}</Kbd>
      </button>
      <span className="flex-1" />
      <span className="lg:hidden">
        <UploadButton variant="bar-sm" />
      </span>
      <span className="max-lg:hidden">
        <UploadButton variant="bar" />
      </span>
      <NotificationBell />
      <AccountMenu me={me} />
    </header>
  );
}
