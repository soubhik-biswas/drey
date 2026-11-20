"use client";

import { useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Banner, Button } from "@/components/ui";
import { isViewerPath } from "./nav";

function subscribe(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OfflineBanner() {
  const router = useRouter();
  const path = usePathname();
  const online = useOnline();
  if (online || isViewerPath(path)) return null;
  return (
    <Banner
      tone="warn"
      icon="offline"
      title="You’re offline."
      className="rounded-none! py-3! md:px-6 lg:px-8"
      action={
        <Button size="sm" type="button" icon="refresh" onClick={() => router.refresh()}>
          Try now
        </Button>
      }
    >
      Pages you already opened stay on screen. New changes load when you’re back.
    </Banner>
  );
}
