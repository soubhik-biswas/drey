"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { plural } from "@/components/library/util";
import { ShareDialog } from "@/components/ShareDialog";
import { useUploadFlow } from "@/components/shell/UploadButton";
import { Banner, Button, FileIcon, Icon, InlinePanel, LoadingRegion, SectionTitle, Skeleton, cn, type IconName } from "@/components/ui";

const SHARE_PANEL = "home-share-folder";
const PLACES_SHOWN = 6;

const cardClass =
  "flex min-h-16 w-full items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-left text-ink no-underline transition-[background-color,translate] duration-(--duration-quick) ease-drey lift-strip hover:not-disabled:bg-sunken motion-safe:hover:not-disabled:-translate-y-0.5 motion-safe:active:not-disabled:translate-y-0 disabled:opacity-55 aria-expanded:bg-sunken";

const TONE = {
  files: "bg-group-files-tint text-group-files",
  photos: "bg-group-photos-tint text-group-photos",
  sharing: "bg-group-sharing-tint text-group-sharing",
};

function CardBody({ icon, tone, title, note }: { icon: IconName; tone: keyof typeof TONE; title: string; note: string }) {
  return (
    <>
      <span aria-hidden="true" className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-[9px]", TONE[tone])}>
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        <span className="block text-small text-muted">{note}</span>
      </span>
    </>
  );
}

type Picked = { bucketId: number; target: string; targetName: string };
type Place = { id: number; name: string; folders: { key: string; name: string; items: number }[] };

function ShareFolderPanel({ onPick, onClose }: { onPick: (f: Picked) => void; onClose: () => void }) {
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    setPlaces(null);
    const read = async () => {
      const { buckets } = await api<{ buckets: { id: number; name: string }[] }>("/buckets");
      return Promise.all(
        buckets.slice(0, PLACES_SHOWN).map(async (b) => {
          // peek=1 reads what Drey already knows, so opening this list never costs a storage request.
          const l = await api<{ folders: Place["folders"] }>(`/list?bucket=${b.id}&prefix=&peek=1`);
          return { id: b.id, name: b.name, folders: l.folders };
        }),
      );
    };
    read().then(setPlaces, (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const filled = places?.filter((p) => p.folders.length) ?? [];

  return (
    <div id={SHARE_PANEL} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <InlinePanel className="mt-3" title="Share a folder" description="Choose the folder. Next you pick who gets it and for how long." onClose={onClose}>
        {error ? (
          <Banner
            tone="bad"
            action={
              <Button type="button" size="sm" icon="refresh" onClick={load}>
                Try again
              </Button>
            }
          >
            Couldn’t load your folders. {error}
          </Banner>
        ) : !places ? (
          <LoadingRegion label="Loading your folders" className="grid gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-11 w-full rounded-md" />
            ))}
          </LoadingRegion>
        ) : !filled.length ? (
          <p className="text-body text-muted">
            There are no folders yet. Make one in the <Link href="/library">Library</Link>, then share it from here.
          </p>
        ) : (
          <div className="grid max-h-80 gap-4 overflow-y-auto">
            {filled.map((p) => (
              <div key={p.id}>
                {filled.length > 1 && <SectionTitle className="mb-1.5">{p.name}</SectionTitle>}
                <ul aria-label={filled.length > 1 ? `Folders in ${p.name}` : "Folders"} className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
                  {p.folders.map((f) => (
                    <li key={f.key}>
                      <button
                        type="button"
                        onClick={() => onPick({ bucketId: p.id, target: f.key, targetName: f.name })}
                        className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1 text-left text-ink hover:bg-sunken"
                      >
                        <FileIcon kind="folder" size="sm" />
                        <span className="min-w-0 flex-1 font-medium ellipsis">{f.name}</span>
                        <span className="shrink-0 text-small text-muted">{plural(f.items, "item")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {places && filled.length > 0 && (
          <p className="mt-3 text-small text-muted">
            For a folder inside another, open it in the <Link href="/library">Library</Link> and choose Share.
          </p>
        )}
      </InlinePanel>
    </div>
  );
}

export function QuickActions({ canShare }: { canShare: boolean }) {
  const { ready, online, start, flow } = useUploadFlow();
  const [choosing, setChoosing] = useState(false);
  const [sharing, setSharing] = useState<Picked | null>(null);
  const shareCard = useRef<HTMLButtonElement>(null);

  return (
    <section aria-label="Quick actions" className="mb-5 md:mb-6">
      {flow}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        {ready && (
          <li>
            <button type="button" className={cardClass} onClick={start} disabled={!online} title={online ? undefined : "You’re offline"}>
              <CardBody icon="upload" tone="files" title="Upload" note="Add files from this device" />
            </button>
          </li>
        )}
        <li>
          <Link href="/albums?new=1" className={cardClass}>
            <CardBody icon="album" tone="photos" title="New album" note="Gather photos from any folder" />
          </Link>
        </li>
        {canShare && (
          <li>
            <button ref={shareCard} type="button" className={cardClass} aria-expanded={choosing} aria-controls={choosing ? SHARE_PANEL : undefined} onClick={() => setChoosing(!choosing)}>
              <CardBody icon="share" tone="sharing" title="Share a folder" note="With a person or by link" />
            </button>
          </li>
        )}
      </ul>
      {choosing && (
        <ShareFolderPanel
          onPick={(f) => {
            setChoosing(false);
            setSharing(f);
          }}
          onClose={() => {
            setChoosing(false);
            shareCard.current?.focus();
          }}
        />
      )}
      {sharing && (
        <ShareDialog
          bucketId={sharing.bucketId}
          target={sharing.target}
          targetName={sharing.targetName}
          onClose={() => {
            setSharing(null);
            shareCard.current?.focus();
          }}
        />
      )}
    </section>
  );
}
