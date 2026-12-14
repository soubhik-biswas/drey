"use client";

import { useEffect, useRef } from "react";
import { tray } from "@/client/tray";
import type { Listing } from "./types";

const PREVIEWS = "previews";
const SCAN = "scan";
const CHECK = "check";
const bare = (p: string) => p.replace(/\/+$/, "");

export function useTrayWork(data: Listing | null, bucketId: number, prefix: string) {
  const where = `${bucketId}:${prefix}`;
  const current = data && bare(data.prefix) === bare(prefix) ? data : null;
  const loaded = !!current;
  const waiting = current?.previews.waiting ?? 0;
  const total = current?.previews.total ?? 0;
  const scanning = current?.scanning ?? false;
  const making = useRef<string | null>(null);

  useEffect(() => {
    const t = tray();
    if (waiting > 0) {
      making.current = where;
      t.put({ id: PREVIEWS, title: "Making previews", state: "running", progress: { done: Math.max(0, total - waiting), total } });
    } else if (loaded && making.current === where) {
      making.current = null;
      t.put({ id: PREVIEWS, title: "Previews are ready", state: "done", announce: true });
    }
  }, [waiting, total, where, loaded]);

  useEffect(() => {
    const t = tray();
    if (scanning) t.put({ id: SCAN, title: "Reading your storage", state: "running" });
    else t.remove(SCAN);
  }, [scanning, where]);

  // Leaving a folder ends what this page knows about its work.
  useEffect(
    () => () => {
      const t = tray();
      t.remove(SCAN);
      if (making.current) t.remove(PREVIEWS);
      making.current = null;
    },
    [where],
  );
}

export async function trackCheck(run: () => Promise<boolean | undefined>) {
  const t = tray();
  t.put({ id: CHECK, title: "Checking this folder", state: "running" });
  const ok = await run();
  if (ok === undefined) t.remove(CHECK);
  else t.put({ id: CHECK, title: ok ? "Folder checked" : "Couldn't check this folder", state: ok ? "done" : "failed", announce: true });
}
