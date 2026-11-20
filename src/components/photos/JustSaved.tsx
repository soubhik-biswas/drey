"use client";

import { useEffect, useMemo, useState } from "react";
import type { UploadJob } from "@/client/uploader";
import { FileIcon, SectionTitle } from "@/components/ui";

const MAX = 8;

export function JustSaved({ jobs }: { jobs: UploadJob[] }) {
  const done = jobs.filter((j) => j.status === "done").slice(-MAX).reverse();
  const ids = done.map((j) => j.id).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recent = useMemo(() => done, [ids]);
  const waiting = Math.max(0, Math.min(MAX - recent.length, jobs.filter((j) => ["queued", "starting", "uploading"].includes(j.status)).length));
  const [urls, setUrls] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    const made = new Map<string, string>();
    for (const j of recent) if (j.file.type.startsWith("image/")) made.set(j.id, URL.createObjectURL(j.file));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [recent]);

  if (!recent.length) return null;
  return (
    <section aria-label="Just saved" className="mt-6">
      <SectionTitle className="mb-2">Just saved</SectionTitle>
      <ul className="grid grid-cols-4 gap-0.5 sm:gap-1">
        {recent.map((j) => {
          const url = urls.get(j.id);
          return (
            <li key={j.id} className="aspect-square overflow-hidden rounded-xs bg-sunken" title={j.file.name}>
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={j.file.name} className="size-full object-cover motion-safe:animate-fade-in" />
              ) : (
                <span className="flex size-full items-center justify-center">
                  <FileIcon kind={j.file.type.startsWith("video/") ? "video" : "file"} size="sm" />
                  <span className="sr-only">{j.file.name}</span>
                </span>
              )}
            </li>
          );
        })}
        {Array.from({ length: waiting }, (_, n) => (
          <li key={`w${n}`} aria-hidden="true" className="aspect-square rounded-xs bg-sunken opacity-60" />
        ))}
      </ul>
    </section>
  );
}
