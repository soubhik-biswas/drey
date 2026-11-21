"use client";

import { useState } from "react";
import { Tabs, cn } from "@/components/ui";
import { NotificationList } from "./NotificationList";
import { RequestList } from "./RequestList";
import { useRequests } from "./store";

export type CentreTab = "all" | "requests";

export function NotificationCentre({
  compact = false,
  onNavigate,
  tab: controlled,
  onTabChange,
  bodyClassName,
}: {
  compact?: boolean;
  onNavigate?: () => void;
  tab?: CentreTab;
  onTabChange?: (tab: CentreTab) => void;
  bodyClassName?: string;
}) {
  const requests = useRequests();
  const [own, setOwn] = useState<CentreTab>("all");
  const tab = controlled ?? own;
  const change = (t: CentreTab) => (onTabChange ? onTabChange(t) : setOwn(t));

  if (requests === null) {
    return (
      <div className={cn(compact && "border-t border-line", bodyClassName)}>
        <NotificationList compact={compact} onNavigate={onNavigate} />
      </div>
    );
  }

  return (
    <>
      <Tabs<CentreTab>
        aria-label="Notifications"
        value={tab}
        onValueChange={change}
        listClassName={cn(compact ? "px-3" : "px-2")}
        items={[
          { value: "all", label: "All" },
          { value: "requests", label: "Requests", count: requests > 0 ? requests : undefined },
        ]}
      />
      <div role="tabpanel" aria-label={tab === "all" ? "All notifications" : "Access requests"} className={bodyClassName}>
        {tab === "all" ? <NotificationList compact={compact} onNavigate={onNavigate} /> : <RequestList compact={compact} onNavigate={onNavigate} />}
      </div>
    </>
  );
}
