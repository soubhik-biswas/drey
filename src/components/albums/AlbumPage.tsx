"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, apiUrl, ApiError, errorText } from "@/client/api";
import { fileHref, formatEnds } from "@/client/format";
import { Banner, Button, EmptyState, Fab, Field, Icon, IconButton, InlinePanel, Input, Menu, Skeleton, toast, type MenuEntry } from "@/components/ui";
import { AlbumViewer } from "./AlbumViewer";
import { AlbumSharePanel } from "./AlbumSharePanel";
import { AddPhotosDialog } from "./AddPhotosDialog";
import { MEDIA_GRID, MediaTile, Thumb } from "./MediaTile";
import { countLabel, rangeLabel, type AlbumDetail, type AlbumItem, type ViewerItem } from "./types";

type Panel = null | "share" | "rename" | "delete";

const thumbOf = (i: AlbumItem) => apiUrl("/thumb", { bucket: i.bucketId, key: i.key });
const fileOf = (i: AlbumItem) => apiUrl("/download", { bucket: i.bucketId, key: i.key, inline: 1 });
const previewOf = (i: AlbumItem) => apiUrl("/preview", { bucket: i.bucketId, key: i.key });
const downloadOf = (i: AlbumItem) => apiUrl("/download", { bucket: i.bucketId, key: i.key });

export function AlbumPage({ id }: { id: number }) {
  const router = useRouter();
  const [data, setData] = useState<AlbumDetail | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    try {
      const r = await api<AlbumDetail>(`/albums/${id}`);
      setData(r);
      setLoadError(null);
    } catch (e) {
      setLoadError({ status: e instanceof ApiError ? e.status : 0, message: errorText(e) });
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const existing = useMemo(() => new Set(items.map((i) => `${i.bucketId}\0${i.key}`)), [items]);
  const closeViewer = useCallback(() => (setView(null), setPlaying(false)), []);

  async function run(fn: () => Promise<void>) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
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
          const fresh = await api<AlbumDetail>(`/albums/${id}`);
          const newId = new Map(fresh.items.map((i) => [`${i.bucketId}\0${i.key}`, i.id]));
          const oldKey = new Map(gone.map((g) => [g.id, `${g.bucketId}\0${g.key}`]));
          const order = before.map((x) => (oldKey.has(x) ? newId.get(oldKey.get(x)!) : x)).filter((x): x is number => x !== undefined);
          await api(`/albums/${id}/order`, { body: { ids: order } });
          await load();
        } catch (e) {
          toast.error("Couldn’t put them back", { description: errorText(e) });
        }
      });
    });

  const tileMenu = (item: AlbumItem): MenuEntry[] => {
    const at = items.findIndex((i) => i.id === item.id);
    return [
      { label: "Set as cover", icon: "image", onSelect: () => setCover(item), disabled: data?.album.cover?.id === item.id },
      { label: "Open in its folder", icon: "folder-open", href: fileHref(item.bucketName, item.key) },
      "separator",
      { label: "Move to start", icon: "arrow-l", onSelect: () => move(item, "start"), disabled: at === 0 },
      { label: "Move earlier", icon: "chev-l", onSelect: () => move(item, "earlier"), disabled: at === 0 },
      { label: "Move later", icon: "chev-r", onSelect: () => move(item, "later"), disabled: at === items.length - 1 },
      "separator",
      { label: "Remove from album", icon: "close", danger: true, onSelect: () => remove([item]) },
    ];
  };

  if (loadError && !data) {
    const missing = loadError.status === 404;
    return (
      <EmptyState
        pose="confused"
        drawKey="album-missing"
        title={missing ? "This album isn’t here" : "Couldn’t open this album"}
        description={missing ? "It may have been deleted. Your photos are still in their folders." : loadError.message}
        actions={
          missing ? (
            <Button size="sm" icon="album" href="/albums">
              All albums
            </Button>
          ) : (
            <Button size="sm" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  if (!data) {
    return (
      <div role="status" aria-label="Loading album">
        <div className="mb-6 flex items-end gap-6 max-sm:flex-col max-sm:items-stretch">
          <Skeleton className="h-[180px] w-[280px] rounded-lg max-sm:h-[160px] max-sm:w-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-3.5 w-80" />
          </div>
        </div>
        <div className={MEDIA_GRID}>
          {Array.from({ length: 18 }, (_, n) => (
            <span key={n} aria-hidden="true" className="block aspect-square rounded-xs bg-sunken sm:rounded-sm" />
          ))}
        </div>
      </div>
    );
  }

  const { album, links, canShare } = data;
  const active = links.filter((l) => l.state === "active");
  const range = rangeLabel(album.from, album.to);
  const facts = [countLabel(album), range, "files stay in their folders"].filter(Boolean).join(" · ");
  const primaryShare = canShare && panel !== "share";
  const viewing = view !== null ? items.findIndex((i) => i.id === view) : -1;

  const moreItems: MenuEntry[] = [
    { label: "Add photos", icon: "plus", onSelect: () => setPicker(true) },
    { label: "Rename", icon: "rename", onSelect: () => (setPanel("rename"), setName(album.name), setError("")) },
    ...(items.length ? [{ label: "Select photos", icon: "check" as const, onSelect: () => setSelecting(true) }] : []),
    "separator",
    { label: "Delete album", icon: "trash", danger: true, onSelect: () => (setPanel("delete"), setError("")) },
  ];

  const viewerMenu = (v: ViewerItem): MenuEntry[] => {
    const item = byId.get(v.id);
    return item ? tileMenu(item) : [];
  };

  return (
    <div>
      <header className="mb-6 flex items-end gap-6 max-sm:mb-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-4">
        <span className="h-[180px] w-[280px] shrink-0 overflow-hidden rounded-lg bg-sunken max-sm:h-[160px] max-sm:w-full">
          {album.cover ? (
            <Thumb item={album.cover} src={thumbOf(album.cover)} />
          ) : (
            <span className="flex size-full items-center justify-center text-muted">
              <Icon name="album" size={32} />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-label tracking-[0.06em] text-muted uppercase">Album</p>
          <h1 className="mt-1 text-h1 tracking-[-0.02em] break-words text-ink max-sm:text-[22px] max-sm:leading-7">{album.name}</h1>
          <p className="mt-1 text-body text-muted">{facts}</p>
          {active.length > 0 && (
            <p className="mt-2 flex items-center gap-2 text-small text-muted">
              <Icon name="link" size={16} />
              Shared by link · {formatEnds(Math.max(...active.map((l) => l.endsAt)))}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 max-sm:flex-wrap">
          {items.length > 1 && (
            <Button icon="play" onClick={() => (setView(items[0].id), setPlaying(true))}>
              Slideshow
            </Button>
          )}
          {canShare ? (
            <Button variant={primaryShare ? "primary" : "default"} icon="share" aria-expanded={panel === "share"} onClick={() => setPanel(panel === "share" ? null : "share")} className="max-md:hidden">
              Share
            </Button>
          ) : (
            <Button variant="primary" icon="plus" onClick={() => setPicker(true)} className="max-md:hidden">
              Add photos
            </Button>
          )}
          <Menu trigger={<IconButton icon="more" label="More options" variant="outline" />} items={moreItems} align="end" />
        </div>
      </header>

      {panel === "share" && canShare && <AlbumSharePanel albumId={album.id} albumName={album.name} links={links} onChange={load} onClose={() => setPanel(null)} />}

      {panel === "rename" && (
        <InlinePanel title="Rename album" onClose={() => setPanel(null)} className="mb-5 max-w-[560px]">
          <form
            className="mt-4 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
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
              <Input autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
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

      {panel === "delete" && (
        <InlinePanel
          tone="bad"
          icon="trash"
          title={`Delete ${album.name}?`}
          description={`The album goes away${active.length ? " and its links stop working" : ""}. The ${countLabel(album).toLowerCase()} stay in their folders.`}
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

      {error && panel !== "rename" && (
        <Banner tone="bad" title="That didn’t work" className="mb-4" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}

      {!items.length ? (
        <EmptyState
          pose="carrying"
          drawKey="album-empty"
          title="Nothing in this album yet"
          description="Add photos and videos from any folder. They stay where they are; the album just points at them."
          actions={
            <Button size="sm" icon="plus" onClick={() => setPicker(true)}>
              Add photos
            </Button>
          }
        />
      ) : (
        <ul className={MEDIA_GRID} aria-label={`${album.name}, ${countLabel(album)}`}>
          {items.map((i) => (
            <li key={i.id}>
              <MediaTile
                item={i}
                thumbSrc={thumbOf(i)}
                onOpen={() => (setView(i.id), setPlaying(false))}
                selecting={selecting}
                selected={selected.has(i.id)}
                onToggle={() => {
                  const s = new Set(selected);
                  if (s.has(i.id)) s.delete(i.id);
                  else s.add(i.id);
                  setSelected(s);
                }}
                corner={<Menu trigger={<IconButton icon="more" label={`Options for ${i.name}`} dense variant="outline" />} items={tileMenu(i)} align="end" />}
              />
            </li>
          ))}
        </ul>
      )}

      {selecting && (
        <div
          role="region"
          aria-label="Selection"
          className="fixed inset-x-3 bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom))] z-30 flex items-center gap-2 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:-translate-x-1/2"
        >
          <p className="mr-2 shrink-0 font-semibold max-sm:text-small" aria-live="polite">
            {selected.size ? `${selected.size.toLocaleString("en-GB")} selected` : "Tap photos to select"}
          </p>
          <span className="flex-1" />
          <button
            type="button"
            disabled={!selected.size}
            onClick={() => reorder([...items.filter((i) => selected.has(i.id)).map((i) => i.id)], "Moved to the start")}
            className="hit-area inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper hover:bg-paper/10 disabled:opacity-45"
          >
            <Icon name="arrow-l" size={16} />
            To start
          </button>
          <button
            type="button"
            disabled={!selected.size}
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

      {!selecting && (canShare ? <Fab icon="share" label="Share album" onClick={() => setPanel(panel === "share" ? null : "share")} /> : <Fab icon="plus" label="Add photos" onClick={() => setPicker(true)} />)}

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

      {viewing >= 0 && (
        <AlbumViewer
          title={album.name}
          items={items}
          index={viewing}
          playing={playing}
          onPlayingChange={setPlaying}
          onIndex={(n) => setView(items[n]?.id ?? null)}
          onClose={closeViewer}
          fileUrl={(v) => fileOf(byId.get(v.id)!)}
          previewUrl={(v) => previewOf(byId.get(v.id)!)}
          downloadUrl={(v) => downloadOf(byId.get(v.id)!)}
          menu={viewerMenu}
          archivedHint="Open it in its folder to bring it back from Archive. That takes minutes to hours."
        />
      )}
    </div>
  );
}
