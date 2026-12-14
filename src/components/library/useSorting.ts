"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_SORTING, readSorting, writeSorting, type Sorting } from "./sorting";

function put(sorting: Sorting) {
  const search = writeSorting(location.search, sorting);
  if (search !== location.search) history.replaceState(null, "", `${location.pathname}${search}${location.hash}`);
}

// The order lives in the address, so a reload, Back and a copied address all show the same list.
export function useSorting(place: string): [Sorting, (next: Sorting) => void] {
  const [sorting, setSorting] = useState<Sorting>(DEFAULT_SORTING);
  const now = useRef(sorting);
  now.current = sorting;
  useEffect(() => {
    const asked = readSorting(location.search);
    if (asked) setSorting(asked);
    else put(now.current);
  }, [place]);
  const change = useCallback((next: Sorting) => {
    setSorting(next);
    put(next);
  }, []);
  return [sorting, change];
}
