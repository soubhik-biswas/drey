"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { errorText } from "@/client/api";
import { Button, Icon, Sheet, iconButtonClass, toast, useMediaQuery } from "@/components/ui";
import { NotificationCentre } from "./NotificationCentre";
import { markAllNotificationsRead, useUnread, useUnreadPolling } from "./store";

export const NOTIFICATIONS_HREF = "/notifications";
export const NOTIFICATION_SETTINGS_HREF = "/account#notifications";

function countLabel(n: number) {
  return n > 99 ? "99+" : String(n);
}

function BellFace({ unread }: { unread: number }) {
  return (
    <>
      <Icon name="bell" size={18} />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-paper bg-action px-1 text-[10px] leading-none font-semibold text-on-action tnum"
        >
          {countLabel(unread)}
        </span>
      )}
    </>
  );
}

export function MarkAllRead({ unread }: { unread: number }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      icon="check"
      disabled={unread === 0}
      loading={busy}
      onClick={() => {
        setBusy(true);
        markAllNotificationsRead()
          .then(() => window.dispatchEvent(new Event("drey-notifications-read")))
          .catch((e) => toast.error("Couldn’t mark them read", { description: errorText(e) }))
          .finally(() => setBusy(false));
      }}
    >
      Mark all read
    </Button>
  );
}

function PanelFooter({ onNavigate }: { onNavigate: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-2 py-1.5">
      <Link href={NOTIFICATIONS_HREF} onClick={onNavigate} className="hit-area inline-flex min-h-9 items-center rounded-sm px-2 text-small font-semibold">
        See all
      </Link>
      <Link href={NOTIFICATION_SETTINGS_HREF} onClick={onNavigate} className="hit-area inline-flex min-h-9 items-center gap-1.5 rounded-sm px-2 text-small text-muted">
        <Icon name="settings" size={16} />
        Notification settings
      </Link>
    </div>
  );
}

export function NotificationBell() {
  useUnreadPolling();
  const unread = useUnread();
  const [open, setOpen] = useState(false);
  const [listKey, setListKey] = useState(0);
  const wide = useMediaQuery("(min-width: 768px)");
  const path = usePathname();

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const bump = () => setListKey((k) => k + 1);
    window.addEventListener("drey-notifications-read", bump);
    return () => window.removeEventListener("drey-notifications-read", bump);
  }, []);

  const label = unread ? `Notifications, ${unread} unread` : "Notifications";
  const close = () => setOpen(false);
  const changeOpen = (o: boolean) => {
    setOpen(o);
    if (o) setListKey((k) => k + 1);
  };
  const buttonClass = iconButtonClass({ className: "relative" });

  if (!wide) {
    return (
      <>
        <button type="button" aria-label={label} aria-haspopup="dialog" className={buttonClass} onClick={() => changeOpen(true)}>
          <BellFace unread={unread} />
        </button>
        <Sheet
          open={open}
          onOpenChange={changeOpen}
          title="Notifications"
          footer={
            <>
              <Button href={NOTIFICATION_SETTINGS_HREF} variant="ghost" icon="settings" onClick={close}>
                Notification settings
              </Button>
              <Button href={NOTIFICATIONS_HREF} onClick={close}>
                See all
              </Button>
            </>
          }
        >
          <div className="-mx-5">
            <div className="flex justify-end px-4 pb-1">
              <MarkAllRead unread={unread} />
            </div>
            <NotificationCentre key={listKey} compact onNavigate={close} />
          </div>
        </Sheet>
      </>
    );
  }

  return (
    <BasePopover.Root open={open} onOpenChange={changeOpen}>
      <BasePopover.Trigger render={<button type="button" aria-label={label} className={buttonClass} />}>
        <BellFace unread={unread} />
      </BasePopover.Trigger>
      <BasePopover.Portal>
        <BasePopover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={12} className="z-50">
          <BasePopover.Popup className="flex max-h-[min(640px,calc(100dvh-96px))] w-[min(420px,calc(100vw-24px))] origin-(--transform-origin) flex-col overflow-hidden rounded-lg border border-line bg-surface text-ink shadow-lg outline-none transition-[opacity,scale] duration-(--duration-base) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:scale-[.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit">
            <div className="flex items-center gap-2 py-2.5 pr-2 pl-4">
              <BasePopover.Title className="flex-1 text-body-lg font-semibold">Notifications</BasePopover.Title>
              <MarkAllRead unread={unread} />
            </div>
            <NotificationCentre key={listKey} compact onNavigate={close} bodyClassName="min-h-0 flex-1 overflow-y-auto" />
            <PanelFooter onNavigate={close} />
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
