"use client";

import { ErrorView } from "@/components/shell/ErrorView";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView chrome error={error} reset={reset} />;
}
