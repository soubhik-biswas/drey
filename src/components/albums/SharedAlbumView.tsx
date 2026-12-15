"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatDay, formatEnds } from "@/client/format";
import { usePageTitle } from "@/client/page-title";
import { Banner, Button, EmptyState, Fab, Field, IconButton, Input, LoadingRegion, Lockup, Mascot, Skeleton, cn, type MascotPose } from "@/components/ui";
import { AlbumViewer } from "./AlbumViewer";
import { MEDIA_GRID, MediaTile } from "./MediaTile";
import { ContributeUploader } from "./ContributeUploader";
import { LatestAdds, PeopleAdding } from "./AlbumActivity";
import { countLabel, rangeLabel, type Contributor, type LatestAdd, type ViewerItem } from "./types";

const POLL_MS = 12_000;
const SIDE_GRID = "grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6";

type Info = {
  state: "active" | "paused" | "ended" | "stopped" | "unknown";
  albumName?: string;
  ownerName?: string | null;
  endsAt?: number;
  needsPassword?: boolean;
  unlocked?: boolean;
  allowDownload?: boolean;
  from?: number | null;
  to?: number | null;
  items?: ViewerItem[];
  canAdd?: boolean;
  me?: { id: number; name: string; stopped: boolean } | null;
  contributors?: Contributor[];
  latest?: LatestAdd[];
};

function Note({ pose, title, children }: { pose: MascotPose; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="paper-dots min-h-dvh">
      <header className="flex h-[72px] items-center px-8 pt-safe max-sm:px-4">
        <Lockup height={30} />
      </header>
      <main className="mx-auto max-w-[480px] px-6 pt-12 pb-16 max-sm:px-4 max-sm:pt-6">
        <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">
          <div className="flex flex-col items-center text-center">
            <Mascot pose={pose} size={96} drawKey={`album-link-${pose}`} />
            <h1 className="mt-2 text-h2 text-ink">{title}</h1>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function SharedAlbumView({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  usePageTitle(info?.albumName);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [pwError, setPwError] = useState("");
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [arrived, setArrived] = useState("");
  const known = useRef<Set<number> | null>(null);

  const base = `/album-links/${encodeURIComponent(token)}`;
  const load = useCallback(
    (silent = false) => {
      if (!silent) setError("");
      return api<Info>(base).then(
        (r) => {
          const before = known.current;
          if (r.items) known.current = new Set(r.items.map((i) => i.id));
          const added = before && silent ? (r.items ?? []).filter((i) => !before.has(i.id)) : [];
          if (added.length) {
            setFresh(new Set(added.map((i) => i.id)));
            const names = [...new Set(added.map((i) => i.addedBy).filter(Boolean))];
            setArrived(`${added.length.toLocaleString("en-GB")} new${names.length ? ` from ${names.join(", ")}` : ""}.`);
          }
          setInfo(r);
        },
        (e) => {
          if (silent) return;
          setError(errorText(e));
          setBlocked(e instanceof ApiError && e.code === "address_blocked");
        },
      );
    },
    [base],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const live = !!info?.unlocked && (!!info.canAdd || !!info.contributors?.length);
  useEffect(() => {
    if (!live) return;
    const tick = () => document.visibilityState === "visible" && void load(true);
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [live, load]);

  const reload = useCallback(() => void load(true), [load]);

  const items = useMemo(() => info?.items ?? [], [info]);
  const url = useCallback((i: ViewerItem, what: "thumb" | "preview" | "file", download = false) => `/api/v1${base}/items/${i.id}/${what}${download ? "?download=1" : ""}`, [base]);
  const closeViewer = useCallback(() => (setView(null), setPlaying(false)), []);

  if (error && !info && blocked) {
    return (
      <Note pose="guarding" title="This album isn’t open to you">
        <p className="mt-2 text-center text-body-lg text-muted">{error}</p>
      </Note>
    );
  }

  if (error && !info) {
    return (
      <Note pose="confused" title="Couldn’t open this album">
        <p className="mt-2 text-center text-body-lg text-muted">{error}</p>
        <Button variant="primary" size="lg" block icon="refresh" className="mt-5" onClick={() => void load()}>
          Try again
        </Button>
      </Note>
    );
  }

  if (!info) {
    return (
      <div className="min-h-dvh">
        <header className="flex h-16 items-center border-b border-line bg-surface px-8 max-sm:px-4">
          <Lockup height={26} />
        </header>
        <main className="mx-auto max-w-[1312px] px-16 py-8 max-lg:px-8 max-sm:px-4">
          <LoadingRegion label="Opening the album">
            <Skeleton className="h-8 w-72 max-w-full" />
            <Skeleton className="mt-3 mb-6 h-3.5 w-96 max-sm:w-full" />
            <div className={MEDIA_GRID}>
              {Array.from({ length: 18 }, (_, n) => (
                <Skeleton key={n} className="aspect-square rounded-xs sm:rounded-sm" />
              ))}
            </div>
          </LoadingRegion>
        </main>
      </div>
    );
  }

  const owner = info.ownerName ?? "The owner";

  if (info.state !== "active") {
    const unknown = info.state === "unknown";
    const title = unknown
      ? "This link doesn’t work"
      : info.state === "paused"
        ? "This album is paused"
        : info.state === "stopped"
          ? "This album isn’t shared any more"
          : `This link ended on ${formatDay(info.endsAt!)}`;
    const body = unknown
      ? "Check that you copied the whole address."
      : info.state === "paused"
        ? `${owner} paused sharing “${info.albumName}” for now. Try again later, or ask them about it.`
        : `${owner} shared “${info.albumName}” with this link. Ask them for a new one.`;
    return (
      <Note pose={unknown ? "confused" : info.state === "paused" ? "sleeping" : "goodbye"} title={title}>
        <p className="mt-2 text-center text-body-lg text-muted">{body}</p>
        {info.state === "paused" && (
          <Button size="lg" block icon="refresh" className="mt-5" onClick={() => void load()}>
            Check again
          </Button>
        )}
      </Note>
    );
  }

  if (!info.unlocked) {
    return (
      <Note pose="locked" title="This album has a password">
        <p className="mt-1.5 text-center text-body-lg text-muted">
          {owner} shared <b className="font-semibold text-ink">{info.albumName}</b> with a password. They can tell you what it is.
        </p>
        <p className="mt-2 text-center text-small text-muted">{formatEnds(info.endsAt!)}</p>
        <form
          className="mt-5 flex flex-col"
          onSubmit={async (e) => {
            e.preventDefault();
            setPwError("");
            setUnlocking(true);
            try {
              await api(`${base}/unlock`, { body: { password } });
              await load();
            } catch (err) {
              setPwError(errorText(err));
            } finally {
              setUnlocking(false);
            }
          }}
        >
          <Field label="Password" error={pwError || undefined}>
            <Input
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
              autoComplete="off"
              end={<IconButton dense variant="ghost" icon={show ? "eye-off" : "eye"} label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} />}
            />
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={unlocking} className="mt-4">
            {unlocking ? "Opening" : "Open album"}
          </Button>
        </form>
      </Note>
    );
  }

  const photos = items.filter((i) => i.kind === "image").length;
  const range = rangeLabel(info.from ?? null, info.to ?? null);
  const facts = [countLabel({ photos, videos: items.length - photos }), range].filter(Boolean).join(" · ");
  const viewing = view !== null ? items.findIndex((i) => i.id === view) : -1;
  const contributors = info.contributors ?? [];
  const latest = info.latest ?? [];
  const side = !!info.canAdd || contributors.length > 0;
  const canAdd = !!info.canAdd;

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface px-8 pt-safe max-sm:px-4">
        <Lockup height={26} />
        <span className="ellipsis text-small text-muted max-sm:hidden">Shared by {owner}</span>
        <span className="flex-1" />
        <span className="text-caption text-muted">{formatEnds(info.endsAt!)}</span>
      </header>
      <main className="mx-auto max-w-[1312px] px-16 py-8 max-lg:px-8 max-sm:px-4 max-sm:py-5 pb-safe">
        <div className="mb-5 flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-small text-muted sm:hidden">Shared by {owner}</p>
            <h1 className="text-h1 tracking-[-0.02em] break-words text-ink max-sm:text-[22px] max-sm:leading-7">{info.albumName}</h1>
            <p className="mt-1 text-body text-muted">{facts}</p>
          </div>
          {items.length > 1 && (
            <Button variant={canAdd ? "default" : "primary"} icon="play" onClick={() => (setView(items[0].id), setPlaying(true))}>
              Slideshow
            </Button>
          )}
          {canAdd && (
            <Button variant={adding ? "default" : "primary"} icon="plus" aria-expanded={adding} onClick={() => setAdding(!adding)} className="max-md:hidden">
              Add photos
            </Button>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {arrived}
        </p>
        {adding && canAdd && (
          <ContributeUploader
            base={base}
            albumName={info.albumName ?? "the album"}
            me={info.me && !info.me.stopped ? { name: info.me.name } : null}
            onJoined={() => void load(true)}
            onAdded={reload}
            onClose={() => setAdding(false)}
          />
        )}
        {canAdd && !adding && (
          <Banner tone="info" className="mb-4">
            {owner} lets people add photos here until {formatDay(info.endsAt!)}. Each photo shows who added it.
          </Banner>
        )}
        {info.me?.stopped && (
          <Banner tone="warn" className="mb-4">
            {owner} stopped new photos from you in this album. What you can see stays the same.
          </Banner>
        )}
        {!info.allowDownload && (
          <Banner tone="info" title="View only" className="mb-4">
            {owner} turned off downloads for this album, so you can look but not save the originals.
          </Banner>
        )}
        <div className={cn(side && "grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]")}>
          <div className="min-w-0">
            {!items.length ? (
              <EmptyState
                pose="sleeping"
                drawKey="album-link-empty"
                title="Nothing here yet"
                description={canAdd ? "Be the first to add photos. Everyone with the link sees them straight away." : `${owner} hasn’t added photos to this album yet. Check back later.`}
                actions={
                  canAdd && !adding ? (
                    <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
                      Add photos
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className={side ? SIDE_GRID : MEDIA_GRID} aria-label={`${info.albumName}, ${facts}`}>
                {items.map((i) => (
                  <li key={i.id}>
                    <MediaTile item={i} thumbSrc={url(i, "thumb")} by={i.contributorId ? i.addedBy : null} fresh={fresh.has(i.id)} onOpen={() => (setView(i.id), setPlaying(false))} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          {side && (
            <aside className="flex flex-col gap-4" aria-label="Who is adding">
              <PeopleAdding contributors={contributors} open={canAdd} />
              <LatestAdds latest={latest} />
            </aside>
          )}
        </div>
      </main>
      {canAdd && !adding && <Fab icon="plus" label="Add photos" onClick={() => setAdding(true)} />}
      {viewing >= 0 && (
        <AlbumViewer
          title={info.albumName ?? "Album"}
          items={items}
          index={viewing}
          playing={playing}
          onPlayingChange={setPlaying}
          onIndex={(n) => setView(items[n]?.id ?? null)}
          onClose={closeViewer}
          fileUrl={(i) => url(i, "file")}
          previewUrl={(i) => url(i, "preview")}
          thumbUrl={(i) => url(i, "thumb")}
          downloadUrl={info.allowDownload ? (i) => url(i, "file", true) : undefined}
          archivedHint={`${owner} needs to bring it back from Archive before it opens.`}
        />
      )}
    </div>
  );
}
