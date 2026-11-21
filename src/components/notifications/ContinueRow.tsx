"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { fileHref, formatDateTime, formatRelative } from "@/client/format";
import { riseIn } from "@/client/motion";
import { Button, FileIcon, Icon, Skeleton, cardClass, fileKind } from "@/components/ui";

type Opened = { bucketId: number; bucketName: string; key: string; name: string; size: number; kind: string; folder: string; thumb: boolean; openedAt: number };

function folderLabel(f: Opened) {
  const parts = f.folder.split("/").filter(Boolean);
  return parts.at(-1) ?? f.bucketName;
}

export function ContinueRow({ limit = 6 }: { limit?: number }) {
  const [files, setFiles] = useState<Opened[] | null>(null);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLUListElement>(null);

  const load = useCallback(() => {
    setError("");
    api<{ files: Opened[] }>(`/opens?limit=${limit}`).then(
      (r) => setFiles(r.files),
      (e) => setError(errorText(e)),
    );
  }, [limit]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!files?.length || !listRef.current) return;
    const t = riseIn(listRef.current.children, { max: limit });
    return () => void t?.progress(1).kill();
  }, [files, limit]);

  if (files && !files.length) return null;

  return (
    <section aria-labelledby="continue-title" className="flex flex-col gap-2.5">
      <h2 id="continue-title" className="text-h3 text-ink">
        Continue where you left off
      </h2>
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-small text-bad">
          <Icon name="error" size={16} />
          Couldn’t load what you opened lately. {error}
          <Button size="sm" variant="ghost" type="button" icon="refresh" onClick={load}>
            Try again
          </Button>
        </p>
      )}
      {!files && !error && (
        <div aria-busy="true" aria-label="Loading recent files" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cardClass({ padding: "sm", className: "flex items-center gap-3" })}>
              <Skeleton className="size-12 rounded-md" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
            </div>
          ))}
        </div>
      )}
      {files && files.length > 0 && (
        <ul
          ref={listRef}
          className="m-0 flex list-none snap-x snap-mandatory gap-3 overflow-x-auto p-0 pb-1 max-sm:-mx-4 max-sm:px-4 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3"
        >
          {files.map((f) => (
            <li key={`${f.bucketId}:${f.key}`} className="min-w-0 shrink-0 snap-start max-sm:w-[78%]">
              <Link
                href={fileHref(f.bucketName, f.key)}
                title={f.key}
                className={cardClass({ interactive: true, padding: "sm", className: "flex min-h-[72px] items-center gap-3 text-ink no-underline" })}
              >
                {f.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={apiUrl("/thumb", { bucket: f.bucketId, key: f.key })} alt="" loading="lazy" className="size-12 shrink-0 rounded-md bg-sunken object-cover" />
                ) : (
                  <FileIcon kind={fileKind(f.name)} />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold ellipsis">{f.name}</span>
                  <span className="block text-small text-muted ellipsis" title={formatDateTime(f.openedAt)}>
                    Opened {formatRelative(f.openedAt)} · {folderLabel(f)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
