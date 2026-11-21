"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import type { NavSearch } from "./nav";

function Reader({ children }: { children: (search: NavSearch) => React.ReactNode }) {
  const search = useSearchParams();
  return <>{children(search)}</>;
}

// Reading the query needs a Suspense boundary; until it resolves the nav renders without it.
export function WithNavSearch({ children }: { children: (search: NavSearch) => React.ReactNode }) {
  return (
    <Suspense fallback={children(null)}>
      <Reader>{children}</Reader>
    </Suspense>
  );
}
