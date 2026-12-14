"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Icon, LoadingRegion, Skeleton, cn } from "@/components/ui";

export type Place = { bucketId: number; bucketName: string; prefix: string };

export const placeText = (p: Place) => `${p.bucketName}/${p.prefix}`.replace(/\/$/, "");

type At = Place & { root: string };

const rowClass =
  "flex min-h-10 w-full items-center gap-2.5 rounded-sm border-0 bg-transparent px-2 text-left text-body text-ink hover:bg-sunken disabled:opacity-60 pointer-coarse:min-h-11";

const parentOf = (prefix: string) => {
  const trimmed = prefix.replace(/\/$/, "");
  const cut = trimmed.lastIndexOf("/");
  return cut < 0 ? "" : trimmed.slice(0, cut + 1);
};

const lastName = (p: Place) => (p.prefix ? p.prefix.replace(/\/$/, "").split("/").pop()! : p.bucketName);

export function WherePicker({ value, onPick, onClose }: { value: Place | null; onPick: (p: Place | null) => void; onClose: () => void }) {
  const [roots, setRoots] = useState<Place[] | null>(null);
  const [at, setAt] = useState<At | null>(null);
  const [folders, setFolders] = useState<{ prefix: string; name: string }[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [folderAttempt, setFolderAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError("");
    api<{ places: Place[] }>("/smart-folders/places").then(
      (r) => {
        if (!live) return;
        setRoots(r.places);
        const start = value && r.places.find((p) => p.bucketId === value.bucketId && value.prefix.startsWith(p.prefix));
        if (start && value) setAt({ ...value, root: start.prefix });
        else if (r.places.length === 1) setAt({ ...r.places[0], root: r.places[0].prefix });
      },
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
    // The starting point is read once when the picker opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (!at) return;
    let live = true;
    setFolders(null);
    setError("");
    api<{ folders: { prefix: string; name: string }[] }>(`/smart-folders/places?bucket=${at.bucketId}&prefix=${encodeURIComponent(at.prefix)}`).then(
      (r) => live && setFolders(r.folders),
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [at, folderAttempt]);

  const up = () => {
    if (!at) return;
    if (at.prefix === at.root) setAt(roots && roots.length > 1 ? null : at);
    else setAt({ ...at, prefix: parentOf(at.prefix) });
  };
  const canGoUp = !!at && (at.prefix !== at.root || (roots?.length ?? 0) > 1);

  return (
    <div className="mt-1 mb-2 w-full rounded-md border border-line bg-paper p-2 motion-safe:animate-rise-in">
      <div className="flex items-center gap-2 px-1 pb-1.5">
        {canGoUp && (
          <Button type="button" size="sm" variant="ghost" icon="chev-l" onClick={up}>
            Back
          </Button>
        )}
        <p className="min-w-0 flex-1 font-mono text-small text-muted ellipsis" aria-live="polite">
          {at ? placeText(at) : "Pick a place"}
        </p>
      </div>

      <ul aria-label="Places" className="max-h-64 overflow-y-auto overscroll-contain">
        {!at && (
          <li>
            <button type="button" className={cn(rowClass, !value && "bg-selected font-semibold")} aria-pressed={!value} onClick={() => onPick(null)}>
              <Icon name="globe" size={16} className="text-muted" />
              <span className="min-w-0 flex-1">Anywhere</span>
              {!value && <Icon name="check" size={16} className="text-link" />}
            </button>
          </li>
        )}
        {!at &&
          roots?.map((r) => (
            <li key={`${r.bucketId}:${r.prefix}`}>
              <button type="button" className={rowClass} onClick={() => setAt({ ...r, root: r.prefix })}>
                <Icon name={r.prefix ? "folder" : "drive"} size={16} className="text-muted" />
                <span className="min-w-0 flex-1 font-mono text-small ellipsis">{placeText(r)}</span>
                <Icon name="chev-r" size={16} className="text-muted" />
              </button>
            </li>
          ))}
        {at &&
          folders?.map((f) => (
            <li key={f.prefix}>
              <button type="button" className={rowClass} onClick={() => setAt({ ...at, prefix: f.prefix })}>
                <Icon name="folder" size={16} className="text-muted" />
                <span className="min-w-0 flex-1 ellipsis">{f.name}</span>
                <Icon name="chev-r" size={16} className="text-muted" />
              </button>
            </li>
          ))}
      </ul>

      {!error && ((!at && !roots) || (at && !folders)) && (
        <LoadingRegion label="Loading folders" className="grid gap-1">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full rounded-sm pointer-coarse:h-10" />
          ))}
        </LoadingRegion>
      )}
      {!error && !at && roots && !roots.length && <p className="px-2 py-2 text-small text-muted">No folders are shared with you yet.</p>}
      {!error && at && folders && !folders.length && <p className="px-2 py-2 text-small text-muted">No folders inside {lastName(at)}.</p>}
      {error && (
        <Banner
          tone="bad"
          className="mt-2"
          action={
            <Button type="button" size="sm" onClick={() => (at ? setFolderAttempt : setAttempt)((a) => a + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      <div className="mt-1.5 flex flex-wrap justify-end gap-2">
        {at && (roots?.length ?? 0) <= 1 && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onPick(null)}>
            Anywhere
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {at && (
          <Button type="button" size="sm" icon="check" onClick={() => onPick({ bucketId: at.bucketId, bucketName: at.bucketName, prefix: at.prefix })}>
            Use {lastName(at)}
          </Button>
        )}
      </div>
    </div>
  );
}
