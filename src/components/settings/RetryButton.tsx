"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

// Waits for the retry to answer, so the button shows it is working and a second press does nothing.
export function RetryButton({ onRetry, children = "Try again" }: { onRetry: () => unknown; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      type="button"
      icon="refresh"
      loading={busy}
      onClick={() => {
        setBusy(true);
        void Promise.resolve(onRetry())
          .catch(() => {})
          .finally(() => setBusy(false));
      }}
    >
      {children}
    </Button>
  );
}
