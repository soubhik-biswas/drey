"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, apiUrl, ApiError, errorText } from "@/client/api";
import { fileHref, formatDay, formatEnds } from "@/client/format";
import { usePageTitle } from "@/client/page-title";
import { AvatarStack, Banner, Button, Checkbox, EmptyState, Fab, Field, Icon, IconButton, InlinePanel, Input, Leave, LoadingRegion, Menu, Skeleton, cn, toast, useFloatFloor, type MenuEntry } from "@/components/ui";
import { useShortcutAbilities } from "@/components/shell/shortcut-store";
import { AlbumViewer } from "./AlbumViewer";
import { AlbumSharePanel } from "./AlbumSharePanel";
import { AddPhotosDialog } from "./AddPhotosDialog";
import { ArrangeGrid } from "./ArrangeGrid";
import { ContributeUploader } from "./ContributeUploader";
import { LatestAdds, PeopleAdding } from "./AlbumActivity";
import { MEDIA_GRID, MediaTile, Thumb } from "./MediaTile";
import { albumNameProblem, countLabel, rangeLabel, staysSentence, type AlbumDetail, type AlbumItem, type Contributor, type ViewerItem } from "./types";
import { OPEN_FILE } from "@/components/library/file-menu";

type Panel = null | "share" | "rename" | "delete" | "contribute";

const POLL_MS = 12_000;
const SIDE_GRID = "grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

const ownerUrls = {
  thumb: (i: AlbumItem) => apiUrl("/thumb", { bucket: i.bucketId, key: i.key }),
  file: (i: AlbumItem) => apiUrl("/download", { bucket: i.bucketId, key: i.key, inline: 1 }),
  preview: (i: AlbumItem) => apiUrl("/preview", { bucket: i.bucketId, key: i.key }),
  download: (i: AlbumItem) => apiUrl("/download", { bucket: i.bucketId, key: i.key }),
};

const memberUrls = (albumId: number) => ({
  thumb: (i: AlbumItem) => `/api/v1/albums/${albumId}/items/${i.id}/thumb`,
  file: (i: AlbumItem) => `/api/v1/albums/${albumId}/items/${i.id}/file`,
  preview: (i: AlbumItem) => `/api/v1/albums/${albumId}/items/${i.id}/preview`,
  download: (i: AlbumItem) => `/api/v1/albums/${albumId}/items/${i.id}/file?download=1`,
});

export function AlbumSkeleton() {
  return (
    <LoadingRegion label="Loading album">
      <div className="mb-6 flex items-end gap-6 max-sm:flex-col max-sm:items-stretch">
        <Skeleton className="h-[180px] w-[280px] rounded-lg max-sm:h-[160px] max-sm:w-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
      </div>
      <div className={MEDIA_GRID}>
        {Array.from({ length: 18 }, (_, n) => (
          <Skeleton key={n} className="aspect-square rounded-xs sm:rounded-sm" />
        ))}
      </div>
    </LoadingRegion>
  );
}

export function AlbumPage({ id }: { id: number }) {
  const router = useRouter();
  const [data, setData] = useState<AlbumDetail | null>(null);
  usePageTitle(data?.album.name);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const selectBarRef = useRef<HTMLDivElement>(null);
  useFloatFloor(selectBarRef, selecting);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [arranging, setArranging] = useState(false);
  const [removing, setRemoving] = useState<Contributor | null>(null);
  const [stopToo, setStopToo] = useState(false);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [arrived, setArrived] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [working, setWorking] = useState(false);
  const known = useRef<Set<number> | null>(null);

  const load = useCallback(
    async (silent = false) => {
      try {
        const r = await api<AlbumDetail>(`/albums/${id}`);
        const before = known.current;
        known.current = new Set(r.items.map((i) => i.id));
        if (before && silent) {
          const added = r.items.filter((i) => !before.has(i.id));
          if (added.length) {
            setFresh(new Set(added.map((i) => i.id)));
            const names = [...new Set(added.map((i) => i.addedBy).filter(Boolean))];
            setArrived(`${plural(added.length, "new photo")}${names.length ? ` from ${names.join(", ")}` : ""}.`);
          }
        }
        setData(r);
        setLoadError(null);
      } catch (e) {
        if (!silent) setLoadError({ status: e instanceof ApiError ? e.status : 0, message: errorText(e) });
      }
    },
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const live = !!data && (data.adding.live ?? data.adding.open);
  useEffect(() => {
    if (!live || arranging) return;
    const tick = () => document.visibilityState === "visible" && void load(true);
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [live, arranging, load]);

  const reload = useCallback(() => load(true), [load]);
  const items = useMemo(() => data?.items ?? [], [data]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const existing = useMemo(() => new Set(items.map((i) => `${i.bucketId}\0${i.key}`)), [items]);
  const closeViewer = useCallback(() => (setView(null), setPlaying(false)), []);
  const owner = data?.role !== "member";
  useShortcutAbilities({ arrange: data ? owner : undefined });
  const urls = useMemo(() => (owner ? ownerUrls : memberUrls(id)), [owner, id]);

  async function run(fn: () => Promise<void>) {
    setError("");
    setWorking(true);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setWorking(false);
    }
  }

  const reorder = (ids: number[], note?: string) =>
    run(async () => {
      await api(`/albums/${id}/order`, { body: { ids } });
      await load();
      if (note) toast.ok(note);
    });

  const move = (item: AlbumItem, to: "start" | "earlier" | "later" | "end") => {
    const ids = items.map((i) => i.id).filter((x) => x !== item.id);
    const at = items.findIndex((i) => i.id === item.id);
    const pos = to === "start" ? 0 : to === "end" ? ids.length : to === "earlier" ? Math.max(0, at - 1) : Math.min(ids.length, at + 1);
    ids.splice(pos, 0, item.id);
    void reorder(ids);
  };

  const setCover = (item: AlbumItem) =>
    run(async () => {
      await api(`/albums/${id}`, { method: "PATCH", body: { cover: item.id } });
      await load();
      toast.ok("Cover changed");
    });

  const setHidden = (hidden: boolean) =>
    run(async () => {
      await api(`/albums/${id}`, { method: "PATCH", body: { hidden } });
      await load();
      toast.ok(hidden ? "Hidden from Albums" : "Back in Albums", { description: hidden ? "Its photos still show everywhere else. Find it under More options on Albums." : undefined });
    });

  const setAddingOff = (off: boolean) =>
    run(async () => {
      await api(`/albums/${id}/adding`, { method: "PATCH", body: { off } });
      await load();
      toast.ok(off ? "Adding turned off" : "Adding turned on", { description: off ? "No one can add photos until you turn it back on." : undefined });
    });

  const restore = (c: Contributor) =>
    run(async () => {
      await api(`/albums/${id}/contributors/${c.id}`, { method: "PATCH", body: { stopped: false } });
      await load();
      toast.ok(`${c.name} can add photos again`);
    });

  const remove = (gone: AlbumItem[]) =>
    run(async () => {
      const before = items.map((i) => i.id);
      await api(`/albums/${id}/items/remove`, { body: { ids: gone.map((g) => g.id) } });
      if (view !== null && gone.some((g) => g.id === view)) {
        const left = items.filter((i) => i.id === view || !gone.some((g) => g.id === i.id));
        const at = left.findIndex((i) => i.id === view);
        setView((left[at + 1] ?? left[at - 1])?.id ?? null);
      }
      setSelected(new Set());
      setSelecting(false);
      await load();
      toast.undo(gone.length === 1 ? "Removed from the album" : `Removed ${gone.length.toLocaleString("en-GB")} from the album`, async () => {
        try {
          await api(`/albums/${id}/items`, { body: { items: gone.map((g) => ({ bucket: g.bucketId, key: g.key })) } });
          const r = await api<AlbumDetail>(`/albums/${id}`);
          const newId = new Map(r.items.map((i) => [`${i.bucketId}\0${i.key}`, i.id]));
          const oldKey = new Map(gone.map((g) => [g.id, `${g.bucketId}\0${g.key}`]));
          const order = before.map((x) => (oldKey.has(x) ? newId.get(oldKey.get(x)!) : x)).filter((x): x is number => x !== undefined);
          await api(`/albums/${id}/order`, { body: { ids: order } });
          await load();
        } catch (e) {
          toast.error("Couldn’t put them back", { description: errorText(e) });
        }
      });
    });

  const askRemove = (c: Contributor) => {
    setPanel(null);
    setStopToo(false);
    setError("");
    setRemoving(c);
  };

  const tileMenu = (item: AlbumItem): MenuEntry[] => {
    if (!owner) return [];
    const at = items.findIndex((i) => i.id === item.id);
    const by = item.contributorId ? data?.contributors.find((c) => c.id === item.contributorId) : undefined;
    return [
      { label: "Set as cover", icon: "image", onSelect: () => setCover(item), disabled: data?.album.cover?.id === item.id },
      { label: OPEN_FILE, icon: "external", href: fileHref(item.bucketName, item.key) },
      "separator",
      { label: "Move to start", icon: "arrow-l", onSelect: () => move(item, "start"), disabled: at === 0 },
      { label: "Move earlier", icon: "chev-l", onSelect: () => move(item, "earlier"), disabled: at === 0 },
      { label: "Move later", icon: "chev-r", onSelect: () => move(item, "later"), disabled: at === items.length - 1 },
      "separator",
      { label: "Remove from album", icon: "close", danger: true, onSelect: () => remove([item]) },
      ...(by ? [{ label: `Remove all of ${by.name}’s photos`, icon: "group" as const, danger: true, onSelect: () => askRemove(by) }] : []),
    ];
  };

  if (loadError && !data) {
    const missing = loadError.status === 404;
    return (
      <EmptyState
        pose="confused"
        drawKey="album-missing"
        title={missing ? "This album isn’t here" : "Couldn’t open this album"}
        description={missing ? "It may have been deleted, or it isn’t shared with you any more." : loadError.message}
        actions={
          missing ? (
            <Button size="sm" icon="album" href="/albums">
              All albums
            </Button>
          ) : (
            <Button size="sm" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void load().finally(() => setRetrying(false)))}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  if (!data) return <AlbumSkeleton />;

  const { album, links, canShare, adding, contributors, latest, people } = data;
  const active = links.filter((l) => l.state === "active");
  const range = rangeLabel(album.from, album.to);
  const facts = [countLabel(album), range, owner ? "files stay in their folders" : null].filter(Boolean).join(" · ");
  const viewing = view !== null ? items.findIndex((i) => i.id === view) : -1;
  const side = adding.open || contributors.length > 0 || latest.length > 0;
  const panelHasPrimary = panel !== null || removing !== null || picker || arranging;
  const addingConfigured = links.some((l) => l.allowAdd) || people.some((p) => p.canAdd);
  const primary: "share" | "add" | "contribute" | null = owner ? (canShare ? (adding.open ? "add" : "share") : "add") : data.canAdd ? "contribute" : null;
  const sharedWith = people.map((p) => ({ name: p.name ?? p.email ?? "Someone", seed: p.email ?? undefined }));
  const top = contributors.filter((c) => c.count > 0).slice(0, 5);

  const moreItems: MenuEntry[] = owner
    ? [
        ...(canShare && primary !== "share" ? [{ label: "Share", icon: "share" as const, onSelect: () => setPanel("share") }] : []),
        ...(primary !== "add" ? [{ label: "Add photos", icon: "plus" as const, onSelect: () => setPicker(true) }] : []),
        { label: "Rename", icon: "rename", onSelect: () => (setPanel("rename"), setName(album.name), setError("")) },
        ...(items.length ? [{ label: "Select photos", icon: "check" as const, onSelect: () => (setArranging(false), setSelecting(true)) }] : []),
        ...(items.length > 1 ? [{ label: "Arrange photos", icon: "move" as const, onSelect: () => (setSelecting(false), setPanel(null), setArranging(true)) }] : []),
        { label: album.hidden ? "Show in Albums" : "Hide from Albums", icon: album.hidden ? ("eye" as const) : ("eye-off" as const), onSelect: () => setHidden(!album.hidden) },
        ...(canShare && (addingConfigured || adding.off)
          ? [
              "separator" as const,
              adding.off
                ? { label: "Turn adding on", icon: "upload" as const, onSelect: () => setAddingOff(false) }
                : { label: "Turn off adding", icon: "close" as const, onSelect: () => setAddingOff(true) },
            ]
          : []),
        ...(canShare && top.length
          ? [
              { heading: "People adding" },
              ...top.map((c) => ({ label: `Remove ${c.name}’s photos`, icon: "group" as const, danger: true, onSelect: () => askRemove(c) })),
            ]
          : []),
        "separator",
        { label: "Delete album", icon: "trash", danger: true, onSelect: () => (setPanel("delete"), setError("")) },
      ]
    : [];

  const viewerMenu = (v: ViewerItem): MenuEntry[] => {
    const item = byId.get(v.id);
    return item ? tileMenu(item) : [];
  };

  const openPrimary = () => {
    if (primary === "share") setPanel(panel === "share" ? null : "share");
    else if (primary === "add") setPicker(true);
    else if (primary === "contribute") setPanel(panel === "contribute" ? null : "contribute");
  };
  const primaryLabel = primary === "share" ? "Share" : "Add photos";
  const primaryIcon = primary === "share" ? "share" : "plus";

  const grid = (
    <ul className={cn(side ? SIDE_GRID : MEDIA_GRID, "busy-dim")} aria-busy={working || undefined} aria-label={`${album.name}, ${countLabel(album)}`}>
      {items.map((i) => (
        <li key={i.id}>
          <MediaTile
            item={i}
            thumbSrc={urls.thumb(i)}
            onOpen={() => (setView(i.id), setPlaying(false))}
            selecting={selecting}
            selected={selected.has(i.id)}
            by={i.contributorId ? i.addedBy : null}
            fresh={fresh.has(i.id)}
            onToggle={() => {
              const s = new Set(selected);
              if (s.has(i.id)) s.delete(i.id);
              else s.add(i.id);
              setSelected(s);
            }}
            corner={owner ? <Menu trigger={<IconButton icon="more" label={`Options for ${i.name}`} dense variant="glass" />} items={tileMenu(i)} align="end" /> : undefined}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <header className="mb-6 flex items-end gap-6 max-sm:mb-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-4">
        <span className="h-[180px] w-[280px] shrink-0 overflow-hidden rounded-lg bg-sunken max-sm:h-[160px] max-sm:w-full">
          {album.cover ? (
            <Thumb item={album.cover} src={urls.thumb(album.cover)} />
          ) : (
            <span className="flex size-full items-center justify-center text-muted">
              <Icon name="album" size={32} />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-label tracking-[0.06em] text-muted uppercase">{owner ? "Album" : `Album shared by ${data.sharedBy ?? "the owner"}`}</p>
          <h1 className="mt-1 text-h1 tracking-[-0.02em] break-words text-ink max-sm:text-[22px] max-sm:leading-7">{album.name}</h1>
          <p className="mt-1 text-body text-muted">{facts}</p>
          {sharedWith.length > 0 &&
            (owner && canShare ? (
              <button
                type="button"
                onClick={() => setPanel("share")}
                className="hit-area mt-3 -ml-1 inline-flex items-center gap-2 rounded-md px-1 py-0.5 text-small text-muted hover:text-ink"
              >
                <AvatarStack people={sharedWith} max={3} />
                Shared with {sharedWith.length.toLocaleString("en-GB")}
              </button>
            ) : (
              <p className="mt-3 inline-flex items-center gap-2 text-small text-muted">
                <AvatarStack people={sharedWith} max={3} />
                Shared with {sharedWith.length.toLocaleString("en-GB")}
              </p>
            ))}
          {owner && active.length > 0 && (
            <p className="mt-2 flex items-center gap-2 text-small text-muted">
              <Icon name="link" size={16} />
              Shared by link · {formatEnds(Math.max(...active.map((l) => l.endsAt)))}
            </p>
          )}
        </div>
        {!arranging && (
          <div className="flex shrink-0 items-center gap-2 max-sm:flex-wrap">
            {items.length > 1 && (
              <Button icon="play" onClick={() => (setView(items[0].id), setPlaying(true))}>
                Slideshow
              </Button>
            )}
            {owner && canShare && primary !== "share" && (
              <Button icon="share" aria-expanded={panel === "share"} onClick={() => setPanel(panel === "share" ? null : "share")} className="max-md:hidden">
                Share
              </Button>
            )}
            {primary && (
              <Button
                variant={panelHasPrimary ? "default" : "primary"}
                icon={primaryIcon}
                aria-expanded={primary === "share" ? panel === "share" : primary === "contribute" ? panel === "contribute" : undefined}
                onClick={openPrimary}
                className="max-md:hidden"
              >
                {primaryLabel}
              </Button>
            )}
            {moreItems.length > 0 && <Menu trigger={<IconButton icon="more" label="More options" variant="outline" />} items={moreItems} align="end" />}
          </div>
        )}
      </header>

      <p className="sr-only" aria-live="polite">
        {arrived}
      </p>

      <Leave cut={!!panel}>
        {panel === "share" && canShare && (
          <AlbumSharePanel albumId={album.id} albumName={album.name} links={links} people={people} adding={adding} onChange={() => load()} onClose={() => setPanel(null)} />
        )}
      </Leave>

      <Leave cut={!!panel}>
        {panel === "contribute" && !owner && (
          <ContributeUploader base={`/albums/${album.id}/contribute`} albumName={album.name} onAdded={reload} onClose={() => setPanel(null)} />
        )}
      </Leave>

      <Leave cut={!!panel}>
        {panel === "rename" && (
          <InlinePanel title="Rename album" onClose={() => setPanel(null)} className="mb-5 max-w-[560px]">
            <form
              noValidate
              className="mt-4 flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const problem = albumNameProblem(name);
                if (problem) return setError(problem);
                setBusy(true);
                void run(async () => {
                  await api(`/albums/${id}`, { method: "PATCH", body: { name } });
                  await load();
                  setPanel(null);
                  toast.ok("Album renamed");
                }).finally(() => setBusy(false));
              }}
            >
              <Field label="Name" error={error || undefined}>
                <Input autoFocus required maxLength={120} value={name} onChange={(e) => (setName(e.target.value), setError(""))} />
              </Field>
              <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
                <Button type="button" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={busy}>
                  Rename
                </Button>
              </div>
            </form>
          </InlinePanel>
        )}
      </Leave>

      <Leave cut={!!panel}>
        {panel === "delete" && (
          <InlinePanel
            tone="bad"
            icon="trash"
            title={`Delete ${album.name}?`}
            description={`The album goes away${active.length || people.length ? " and the people and links you shared it with lose it" : ""}. ${staysSentence(album)}`.trim()}
            onClose={() => setPanel(null)}
            className="mb-5 max-w-[560px]"
            footer={
              <>
                <Button type="button" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  icon="trash"
                  loading={busy}
                  onClick={() => {
                    setBusy(true);
                    void run(async () => {
                      await api(`/albums/${id}`, { method: "DELETE" });
                      toast.ok(`Deleted ${album.name}`);
                      router.replace("/albums");
                    }).finally(() => setBusy(false));
                  }}
                >
                  Delete album
                </Button>
              </>
            }
          />
        )}
      </Leave>

      <Leave cut={!!panel}>
        {removing && (
          <InlinePanel
            tone="bad"
            icon="group"
            title={`Remove ${removing.name}’s ${plural(removing.count, "photo")}?`}
            description={`They leave the album.${adding.folder ? ` The files stay in ${adding.folder.bucketName} › ${adding.folder.prefix.replace(/\/$/, "")}.` : " The files stay in your storage."}`}
            onClose={() => setRemoving(null)}
            className="mb-5 max-w-[560px]"
            footer={
              <>
                <Button type="button" onClick={() => setRemoving(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  icon="close"
                  loading={busy}
                  onClick={() => {
                    const c = removing;
                    setBusy(true);
                    void run(async () => {
                      const r = await api<{ removed: number }>(`/albums/${id}/contributors/${c.id}/remove`, { body: { stop: stopToo } });
                      setRemoving(null);
                      await load();
                      toast.ok(`Removed ${plural(r.removed, "photo")} from ${c.name}`, { description: stopToo ? `${c.name} can’t add more until you let them.` : undefined });
                    }).finally(() => setBusy(false));
                  }}
                >
                  Remove photos
                </Button>
              </>
            }
          >
            <Checkbox checked={stopToo} onCheckedChange={setStopToo} label={`Also stop ${removing.name.split(" ")[0]} adding more`} description="You can let them add again from People adding." />
          </InlinePanel>
        )}
      </Leave>

      {error && panel !== "rename" && (
        <Banner tone="bad" title="That didn’t work" className="mb-4" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}

      {adding.open && !arranging && (
        <Banner tone="info" className="mb-4">
          {owner
            ? `People can add photos here${adding.linkUntil ? ` until ${formatDay(adding.linkUntil)}` : ""}. Each photo shows who added it.`
            : "You can add photos here. Each photo shows who added it."}
        </Banner>
      )}
      {owner && canShare && adding.off && addingConfigured && !arranging && (
        <Banner
          tone="warn"
          title="Adding is turned off"
          className="mb-4"
          action={
            <Button size="sm" icon="upload" loading={working} onClick={() => setAddingOff(false)}>
              Turn adding on
            </Button>
          }
        >
          People you shared with can look, but can’t add photos until you turn it back on.
        </Banner>
      )}

      {arranging ? (
        <ArrangeGrid
          items={items}
          thumbSrc={urls.thumb}
          onSave={async (ids) => {
            await api(`/albums/${id}/order`, { body: { ids } });
          }}
          onDone={() => {
            setArranging(false);
            void load();
          }}
        />
      ) : (
        <div className={cn(side && "grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]")}>
          <div className="min-w-0">
            {!items.length ? (
              <EmptyState
                pose="carrying"
                drawKey="album-empty"
                title="Nothing in this album yet"
                description={
                  owner
                    ? "Add photos and videos from any folder. They stay where they are; the album just points at them."
                    : data.canAdd
                      ? "Be the first to add photos. Everyone with the album sees them straight away."
                      : `${data.sharedBy ?? "The owner"} hasn’t added photos yet. Check back later.`
                }
                actions={
                  owner ? (
                    <Button size="sm" icon="plus" onClick={() => setPicker(true)}>
                      Add photos
                    </Button>
                  ) : data.canAdd ? (
                    <Button size="sm" icon="plus" onClick={() => setPanel("contribute")}>
                      Add photos
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              grid
            )}
          </div>
          {side && (
            <aside className="flex flex-col gap-4" aria-label="Who is adding">
              <PeopleAdding contributors={contributors} open={adding.open} onRemove={owner && canShare ? askRemove : undefined} onRestore={owner && canShare ? restore : undefined} />
              <LatestAdds latest={latest} />
            </aside>
          )}
        </div>
      )}

      <Leave>
        {selecting && (
          <div
            role="region"
            ref={selectBarRef}
            aria-label="Selection"
            className="fixed inset-x-3 bottom-[calc(var(--bottombar-space,0px)+12px+var(--safe-bottom))] z-30 flex items-center gap-2 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in motion-safe:group-data-[leaving]/leave:animate-leave md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:-translate-x-1/2"
          >
            <p className="mr-2 shrink-0 font-semibold max-sm:text-small" aria-live="polite">
              {selected.size ? `${selected.size.toLocaleString("en-GB")} selected` : "Tap photos to select"}
            </p>
            <span className="flex-1" />
            <button
              type="button"
              disabled={!selected.size || working}
              aria-busy={working || undefined}
              onClick={() => reorder([...items.filter((i) => selected.has(i.id)).map((i) => i.id)], "Moved to the start")}
              className="hit-area inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper hover:bg-paper/10 disabled:opacity-45"
            >
              <Icon name="arrow-l" size={16} />
              To start
            </button>
            <button
              type="button"
              disabled={!selected.size || working}
              aria-busy={working || undefined}
              onClick={() => remove(items.filter((i) => selected.has(i.id)))}
              className="hit-area inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper hover:bg-paper/10 disabled:opacity-45"
            >
              <Icon name="close" size={16} />
              Remove
            </button>
            <button
              type="button"
              onClick={() => (setSelecting(false), setSelected(new Set()))}
              aria-label="Stop selecting"
              title="Stop selecting"
              className="hit-area inline-flex size-9 shrink-0 items-center justify-center rounded-sm text-paper hover:bg-paper/10"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
      </Leave>

      {!selecting && !arranging && !panelHasPrimary && primary && <Fab icon={primaryIcon} label={primary === "share" ? "Share album" : "Add photos"} onClick={openPrimary} />}

      {owner && (
        <AddPhotosDialog
          open={picker}
          onOpenChange={setPicker}
          albumId={album.id}
          albumName={album.name}
          existing={existing}
          onAdded={(n) => {
            void load();
            toast.ok(n ? `Added ${n.toLocaleString("en-GB")} to ${album.name}` : "They were already in the album");
          }}
        />
      )}

      {viewing >= 0 && (
        <AlbumViewer
          title={album.name}
          items={items}
          index={viewing}
          playing={playing}
          onPlayingChange={setPlaying}
          onIndex={(n) => setView(items[n]?.id ?? null)}
          onClose={closeViewer}
          fileUrl={(v) => urls.file(byId.get(v.id)!)}
          previewUrl={(v) => urls.preview(byId.get(v.id)!)}
          thumbUrl={(v) => urls.thumb(byId.get(v.id)!)}
          downloadUrl={(v) => urls.download(byId.get(v.id)!)}
          menu={owner ? viewerMenu : undefined}
          archivedHint={owner ? "Open it in its folder to bring it back from Archive. That takes minutes to hours." : `${data.sharedBy ?? "The owner"} needs to bring it back from Archive before it opens.`}
        />
      )}
    </div>
  );
}
