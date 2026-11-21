"use client";

import { useEffect, useState } from "react";
import { Button, Card, PageHeader } from "@/components/ui";
import { NotificationList } from "@/components/notifications/NotificationList";
import { MarkAllRead, NOTIFICATION_SETTINGS_HREF } from "@/components/notifications/NotificationBell";
import { useUnread } from "@/components/notifications/store";

export default function NotificationsPage() {
  const unread = useUnread();
  const [listKey, setListKey] = useState(0);
  useEffect(() => {
    const bump = () => setListKey((k) => k + 1);
    window.addEventListener("drey-notifications-read", bump);
    return () => window.removeEventListener("drey-notifications-read", bump);
  }, []);
  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread. Open one to mark it read.` : "You’re all caught up."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MarkAllRead unread={unread} />
            <Button href={NOTIFICATION_SETTINGS_HREF} icon="settings" size="sm">
              Notification settings
            </Button>
          </div>
        }
      />
      <Card padding="none" className="overflow-hidden">
        <NotificationList key={listKey} />
      </Card>
    </div>
  );
}
