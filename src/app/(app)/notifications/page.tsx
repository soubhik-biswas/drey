"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Card, PageHeader, SkeletonRows } from "@/components/ui";
import { NotificationCentre, type CentreTab } from "@/components/notifications/NotificationCentre";
import { MarkAllRead, NOTIFICATION_SETTINGS_HREF } from "@/components/notifications/NotificationBell";
import { useRequests, useUnread } from "@/components/notifications/store";

function Centre() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [listKey, setListKey] = useState(0);
  const tab: CentreTab = params.get("tab") === "requests" ? "requests" : "all";
  useEffect(() => {
    const bump = () => setListKey((k) => k + 1);
    window.addEventListener("drey-notifications-read", bump);
    return () => window.removeEventListener("drey-notifications-read", bump);
  }, []);
  return (
    <NotificationCentre
      key={listKey}
      tab={tab}
      onTabChange={(next) => router.replace(next === "requests" ? `${path}?tab=requests` : path, { scroll: false })}
    />
  );
}

export default function NotificationsPage() {
  const unread = useUnread();
  const requests = useRequests();
  const waiting = requests ? ` ${requests === 1 ? "1 person is" : `${requests} people are`} waiting for an answer.` : "";
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
      <PageHeader
        title="Notifications"
        description={((unread ? `${unread} unread. Open one to mark it read.` : "") + waiting).trim() || undefined}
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
        <Suspense fallback={<SkeletonRows rows={6} label="Loading notifications" />}>
          <Centre />
        </Suspense>
      </Card>
    </div>
  );
}
