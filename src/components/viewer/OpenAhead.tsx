"use client";

import { useEffect } from "react";
import { warmDetail } from "./detail-store";

const DWELL = 120;

// A tile's small picture already names its storage and file, so nothing else has to be known to ask ahead.
export function fileBehind(link: { pathname: string } | null, picture: string | null | undefined, origin: string): { bucketId: number; key: string } | null {
  if (!link || !picture) return null;
  try {
    const asked = new URL(picture, origin);
    if (!asked.pathname.endsWith("/thumb")) return null;
    const bucketId = Number(asked.searchParams.get("bucket"));
    const key = asked.searchParams.get("key");
    if (!Number.isInteger(bucketId) || bucketId <= 0 || !key) return null;
    return decodeURIComponent(link.pathname).endsWith(`/${key}`) ? { bucketId, key } : null;
  } catch {
    return null;
  }
}

function under(target: EventTarget | null) {
  const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href^="/v/"]') : null;
  const img = link?.querySelector("img");
  return fileBehind(link ?? null, img ? img.currentSrc || img.src : null, window.location.origin);
}

// The file's details are asked for as the pointer settles on a tile or presses it, so they are there when the viewer opens.
export function OpenAhead() {
  useEffect(() => {
    let timer = 0;
    const press = (e: Event) => {
      const file = under(e.target);
      if (file) warmDetail(file.bucketId, file.key);
    };
    const rest = (e: PointerEvent) => {
      window.clearTimeout(timer);
      if (e.pointerType !== "mouse") return;
      const file = under(e.target);
      if (file) timer = window.setTimeout(() => warmDetail(file.bucketId, file.key), DWELL);
    };
    document.addEventListener("pointerdown", press, { capture: true, passive: true });
    document.addEventListener("pointerover", rest, { passive: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", press, { capture: true });
      document.removeEventListener("pointerover", rest);
    };
  }, []);
  return null;
}
