"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiError, apiUrl, errorText, getLinkToken } from "@/client/api";
import { fileHref, folderHref, formatBytes, formatDay } from "@/client/format";
import { duration, gsap, reducedMotion } from "@/client/motion";
import { isStarShortcut, setStarred, starPending } from "@/client/stars";
import { KEYS } from "@/client/shortcuts";
import { FLIGHT, arriveFromTile, boxOf, flightFrom, flightId } from "@/client/flight";
import { isListId, listHref, placeIn, readList, renamedIn, saveList, type OpenedList } from "@/client/opened-list";
import {
  Banner,
  Button,
  EmptyState,
  Field,
  Icon,
  IconButton,
  InlinePanel,
  Input,
  Menu,
  Sheet,
  Skeleton,
  Spinner,
  cn,
  toast,
  useMediaQuery,
  type IconName,
  type MenuEntry,
} from "@/components/ui";
import { ShareDialog } from "./ShareDialog";
import { useShortcutAbilities } from "./shell/shortcut-store";
import { AddToAlbumDialog } from "./albums/AddToAlbumDialog";
import { AskAccessCard } from "./access/AskAccess";
import type { BrowserLinks } from "./Browser";
import { type Detail, canEditImage, clock, parentOf, previewMode, shownPath, stripOf, whereLabel } from "./viewer/detail";
import { storageState } from "./library/util";
import { noteViewer } from "./library/tile-flight";
import { copyPath } from "./library/copy-path";
import { fileMenu, folderPath, startFrom, type FileAction } from "./library/file-menu";
import { AudioPlayer, ImagePreview, NoPreview, PdfPreview, TEXT_LIMIT, TextPreview, VideoPreview, preloadNear } from "./viewer/previews";
import { InfoPanel } from "./viewer/InfoPanel";
import { MassDeleteGuard, useDeleteCheck } from "./cost/MassDeleteGuard";
import { Filmstrip } from "./viewer/Filmstrip";
import { StarGlyph, StarToggle } from "./library/Star";
import { ArchivedStage } from "./storage/ArchivedStage";
import { StorageSheet } from "./storage/StorageSheet";
import { BringBackDialog } from "./storage/BringBackDialog";
import { LockDialog } from "./storage/LockDialog";
import { TextEditor } from "./viewer/TextEditor";
import { ImageEditor, type ImageEditorHandle, type ImageSaved } from "./viewer/ImageEditor";
import { ZipPreview } from "./viewer/ZipPreview";

const KEY_OWNERS = "input, textarea, select, video, audio, [contenteditable], [role=dialog], [role=menu], [role=radiogroup], [role=tablist], [role=listbox], [role=slider]";

// The Navigation API knows whether the previous entry is ours; without it, trust a same-site referrer only.
function canGoBackInApp() {
  try {
    const nav = (window as { navigation?: { canGoBack?: boolean } }).navigation;
    if (typeof nav?.canGoBack === "boolean") return nav.canGoBack;
    return window.history.length > 1 && !!document.referrer && new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

const plainClick = (e: React.MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

// Back returns to wherever the file was opened from (Photos, Search, an album); a fresh tab falls back to the link's folder.
function backToOpener(router: ReturnType<typeof useRouter>) {
  return (e: React.MouseEvent) => {
    if (!plainClick(e) || !canGoBackInApp()) return;
    e.preventDefault();
    router.back();
  };
}

// Stepping between files replaces the entry, so Back leaves the viewer in one press however many files were seen.
function stepInPlace(router: ReturnType<typeof useRouter>) {
  return (e: React.MouseEvent) => {
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !plainClick(e) || a.origin !== window.location.origin || !a.pathname.startsWith("/v/")) return;
    e.preventDefault();
    router.replace(a.pathname + a.search);
  };
}

const folderOfViewer = (pathname: string) => (pathname.startsWith("/v/") ? pathname.replace(/^\/v\//, "/b/").replace(/\/[^/]*$/, "") : "/");

function BarButton({
  icon,
  glyph,
  label,
  onClick,
  href,
  pressed,
  pressedClass = "aria-pressed:text-link",
}: {
  icon?: IconName;
  glyph?: React.ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  pressed?: boolean;
  pressedClass?: string;
}) {
  const cls = cn(
    "inline-flex min-h-11 min-w-14 flex-col items-center justify-center gap-1 rounded-md px-2 text-[11px]/[14px] font-semibold text-ink hover:bg-sunken",
    pressedClass,
  );
  const inner = (
    <>
      {glyph ?? (icon && <Icon name={icon} size={22} />)}
      {label}
    </>
  );
  if (href)
    return (
      <a href={href} className={cls}>
        {inner}
      </a>
    );
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} className={cls}>
      {inner}
    </button>
  );
}

export function Viewer({ bucketId, fileKey, links, from }: { bucketId: number; fileKey: string; links?: BrowserLinks; from?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const l = links ?? { folder: folderHref, file: fileHref };
  const embedded = !!links;
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [panel, setPanel] = useState<null | "share" | "rename" | "delete" | "move" | "copy" | "storage" | "bring-back" | "lock">(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [failed, setFailed] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [historyAt, setHistoryAt] = useState(0);
  const [tagsAt, setTagsAt] = useState(0);
  const [albumOpen, setAlbumOpen] = useState(false);
  const deleteGuard = useDeleteCheck(panel === "delete" ? bucketId : undefined, [fileKey]);
  const [editing, setEditing] = useState(false);
  const imageEditor = useRef<ImageEditorHandle>(null);
  const wide = useMediaQuery("(min-width: 1024px)");
  const stageRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const moreDesk = useRef<HTMLButtonElement>(null);
  const morePhone = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const zoomed = useRef(false);
  const [bare, setBare] = useState(false);
  const phone = useMediaQuery("(max-width: 767px)");
  const [list, setList] = useState<OpenedList | null>(null);

  // Opened from Photos, Search or another list, next and previous walk that list; a tab without it walks the folder.
  useEffect(() => {
    setList(!links && isListId(from) ? readList(from) : null);
  }, [from, links]);

  const load = () =>
    api<Detail>(`/object?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`).then(
      (r) => (setD(r), setError(""), setDenied(false)),
      (err) => (setError(errorText(err)), setDenied(err instanceof ApiError && err.status === 403)),
    );

  useEffect(() => {
    setD(null);
    setPanel(null);
    setFailed(false);
    setEditing(false);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, fileKey]);

  const openKey = d?.key;

  // The Library's menu opens a file straight at its history or in the picture editor.
  useEffect(() => {
    if (!d) return;
    const ask = startFrom(window.location.hash, { history: d.role === "owner", edit: previewMode(d, false) === "image" && canEditImage(d) && !(d.lockedUntil && d.lockedUntil > Date.now()) });
    if (!ask) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (ask === "edit") setEditing(true);
    else (setHistoryAt(Date.now()), setInfoOpen(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  async function toggleStar(announce: boolean) {
    if (!d?.can.star || starPending(bucketId, d.key)) return;
    const on = !d.starred;
    const key = d.key;
    const mark = (v: boolean) => setD((cur) => (cur && cur.key === key ? { ...cur, starred: v } : cur));
    mark(on);
    try {
      await setStarred(bucketId, key, on);
      if (announce) toast.ok(on ? `Starred ${d.name}` : `Unstarred ${d.name}`);
    } catch (err) {
      mark(!on);
      toast.error(on ? `Couldn’t star ${d.name}` : `Couldn’t unstar ${d.name}`, { description: errorText(err) });
    }
  }
  const starKey = useRef<(e: KeyboardEvent) => void>(() => {});
  starKey.current = (e) => {
    if (!d?.can.star || panel || !isStarShortcut(e)) return;
    e.preventDefault();
    void toggleStar(true);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => starKey.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // The shortcut list leaves out the editing keys where this file can only be looked at.
  useShortcutAbilities({ change: d && !embedded ? d.can.modify && !(d.lockedUntil && d.lockedUntil > Date.now()) : undefined });
  const loadedKey = d?.key;
  useEffect(() => {
    if (!loadedKey || getLinkToken()) return;
    api("/opens", { body: { bucket: bucketId, key: loadedKey } }).catch(() => undefined);
  }, [bucketId, loadedKey]);

  const place = useMemo(() => (d ? placeIn(list, d.bucket.name, d.key) : null), [d, list]);
  const fileLink = (key: string) => (d ? l.file(d.bucket.name, key) : "");
  const step =
    place && list
      ? { prev: place.prev && listHref(place.prev, list.id), next: place.next && listHref(place.next, list.id) }
      : { prev: d?.prev ? fileLink(d.prev) : null, next: d?.next ? fileLink(d.next) : null };

  // In a list the files either side are the list's, so those are the ones made ready, not the folder's.
  const shown = useMemo(() => {
    if (!d || !place) return d;
    const near = [place.prev, place.next].flatMap((i) => (i && i.bucketId === d.bucket.id ? [{ key: i.key, thumb: i.thumb, preview: false, v: 0 }] : []));
    return { ...d, near };
  }, [d, place]);
  useEffect(() => {
    if (shown && shown.kind !== "image") preloadNear(shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, !!place]);

  useEffect(() => {
    if (!d || editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || panel !== null || (infoOpen && !wide)) return;
      if (e.target instanceof Element && e.target.closest(KEY_OWNERS)) return;
      if (e.key === KEYS.prev && step.prev) router.replace(step.prev);
      if (e.key === KEYS.next && step.next) router.replace(step.next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [d, router, step.prev, step.next, panel, infoOpen, wide, editing]);

  const flight = useRef<string | null>(null);
  flight.current = d ? flightId(d.bucket.name, d.key) : null;
  useLayoutEffect(() => () => noteViewer(stageRef.current, flight.current), []);

  // Opened from a tile, the picture grows out of it; from anywhere else it grows from the centre.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!d || !stage) return;
    const first = !opened.current;
    opened.current = true;
    const tl = gsap.timeline();
    const tile = first ? arriveFromTile(flightId(d.bucket.name, d.key)) : null;
    const fly = tile && !reducedMotion() ? flightFrom(tile, boxOf(stage)) : null;
    if (reducedMotion()) {
      tl.fromTo(stage, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none", clearProps: "opacity,visibility" });
    } else {
      if (fly) {
        tl.fromTo(stage, { x: fly.x, y: fly.y, scale: fly.scale }, { x: 0, y: 0, scale: 1, duration: FLIGHT.open, ease: "drey", clearProps: "transform" });
        tl.fromTo(stage, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none", clearProps: "opacity,visibility" }, 0);
      } else {
        tl.fromTo(
          stage,
          { autoAlpha: 0, scale: first ? 0.94 : 1 },
          { autoAlpha: 1, scale: 1, duration: first ? duration.sheet : duration.quick, ease: first ? "move" : "drey", clearProps: "transform,opacity,visibility" },
        );
      }
      const chrome = [chromeRef.current, barRef.current].filter(Boolean);
      if (first && chrome.length) tl.from(chrome, { autoAlpha: 0, duration: duration.quick, clearProps: "opacity,visibility" }, duration.instant);
    }
    return () => {
      tl.progress(1).kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.key]);

  // The panels open from the More options menu, so closing one hands focus back to whichever trigger is showing.
  function closePanel() {
    setPanel(null);
    [moreDesk.current, morePhone.current].find((el) => el?.offsetParent)?.focus();
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setActionError("");
    try {
      await fn();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const frame = embedded
    ? "relative flex h-[min(88dvh,900px)] min-h-[520px] flex-col overflow-hidden rounded-lg border border-line bg-paper"
    : "fixed inset-0 z-(--layer-viewer) flex flex-col bg-paper pt-safe px-safe";

  if (error) {
    const folderUrl = folderOfViewer(pathname);
    return (
      <div className={frame}>
        {!embedded && (
          <header className="flex h-(--topbar-height) shrink-0 items-center gap-2 border-b border-line px-4 max-md:px-2">
            <IconButton
              icon="arrow-l"
              label="Go back"
              href={folderUrl}
              onClick={backToOpener(router)}
            />
          </header>
        )}
        {denied && !embedded ? (
          <div className="flex flex-1 items-start justify-center overflow-y-auto p-6 max-sm:p-4">
            <AskAccessCard bucketId={bucketId} target={fileKey} targetName={fileKey.split("/").pop() || fileKey} />
          </div>
        ) : (
        <div className="flex flex-1 items-center justify-center overflow-y-auto p-6" role="alert">
          <EmptyState
            pose="confused"
            title="Couldn’t open this file"
            description={error}
            drawKey="viewer-error"
            actions={
              <Button variant="primary" icon="refresh" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        </div>
        )}
      </div>
    );
  }

  if (!d) {
    const name = fileKey.split("/").pop() || fileKey;
    return (
      <div className={frame}>
        <header className="flex h-(--topbar-height) shrink-0 items-center gap-2 border-b border-line px-4 max-md:h-auto max-md:min-h-16 max-md:px-2 max-md:py-2">
          {!embedded && <IconButton icon="arrow-l" label="Back" href={folderOfViewer(pathname)} onClick={backToOpener(router)} />}
          <div className="min-w-0 flex-1 px-1">
            <h1 className="m-0 ellipsis text-body font-semibold text-ink" title={name}>
              {name}
            </h1>
            <Skeleton className="mt-1 h-3 w-28" />
          </div>
        </header>
        <div className="relative flex min-h-0 flex-1 items-center justify-center p-6 max-md:p-0">
          <img
            key={fileKey}
            src={apiUrl("/thumb", { bucket: bucketId, key: fileKey })}
            alt=""
            aria-hidden
            className="size-full object-contain"
            onError={(e) => (e.currentTarget.hidden = true)}
          />
          <span className="absolute inset-x-0 top-1/2 mx-auto flex w-fit -translate-y-1/2 items-center gap-2 rounded-full bg-paper/85 px-3 py-1.5 text-body text-ink wait-in" role="status">
            <Spinner size={16} />
            Opening the file
          </span>
        </div>
      </div>
    );
  }

  const parent = parentOf(d.key);
  const mode = previewMode(d, failed);
  const url = d.viewUrl!;
  const imageEditable = mode === "image" && canEditImage(d);
  const editingImage = editing && imageEditable;
  const media = (mode === "image" || mode === "video") && !editingImage;
  const bodyPrimary =
    mode === "audio" ||
    mode === "none" ||
    (mode === "text" && d.size > TEXT_LIMIT) ||
    (mode === "archived" && d.restore === "archived" && d.role === "owner") ||
    panel === "rename" ||
    panel === "move" ||
    panel === "copy" ||
    mode === "zip" ||
    editingImage;
  const folderName = parent ? parent.replace(/\/$/, "").split("/").pop() : d.bucket.name;
  const folderBack = d.parentAccessible ? l.folder(d.bucket.name, parent) : !links ? "/shared" : null;
  const backHref = place && list ? list.href : folderBack;
  const backLabel = !embedded && canGoBackInApp() ? "Back" : place && list ? `Back to ${list.label}` : d.parentAccessible ? `Back to ${folderName}` : "Back to Shared with you";
  const position = place ? place.position : d.position;
  const strip =
    place && list
      ? place.strip.map((i) => ({ key: i.key, thumb: i.thumb, bucketId: i.bucketId, href: listHref(i, list.id) }))
      : stripOf(d).map((i) => ({ ...i, bucketId: d.bucket.id, href: fileLink(i.key) }));
  // The file keeps its place in the list it was opened from under its new name.
  const openAs = (key: string) => {
    if (!place || !list) return router.replace(fileLink(key));
    const next = renamedIn(list, d.bucket.name, d.key, key);
    saveList(next);
    setList(next);
    router.replace(listHref({ bucketName: d.bucket.name, key }, list.id));
  };
  const facts = [
    position ? `${position.index} of ${position.total}` : null,
    mode === "image" ? null : formatBytes(d.size),
    d.media?.duration ? clock(d.media.duration) : null,
  ].filter(Boolean);

  const lockedUntil = d.lockedUntil && d.lockedUntil > Date.now() ? d.lockedUntil : null;
  const coldMark = storageState(d.storageClass);
  const editorItems: MenuEntry[] = editingImage
    ? [
        { label: "Replace original", icon: "refresh", onSelect: () => imageEditor.current?.replace() },
        { label: "Reset changes", icon: "undo", onSelect: () => imageEditor.current?.reset() },
        "separator",
      ]
    : [];
  const inAlbums = !embedded && (d.kind === "image" || d.kind === "video");
  const run = (action: FileAction) => {
    switch (action) {
      case "history":
        return void (setHistoryAt(Date.now()), setInfoOpen(true));
      case "tags":
        return void (setTagsAt(Date.now()), setInfoOpen(true));
      case "album":
        return setAlbumOpen(true);
      case "copyPath":
        return void copyPath(shownPath(d));
      case "edit":
        return void (setPanel(null), setEditing(true));
      case "rename":
        return void (setPanel("rename"), setInput(d.name));
      case "move":
      case "copy":
        return void (setPanel(action), setInput(parent));
      case "store":
        return setPanel("storage");
      case "bringBack":
        return setPanel("bring-back");
      case "lock":
      case "delete":
        return setPanel(action);
      default:
        return;
    }
  };
  const moreItems: MenuEntry[] = [
    ...editorItems,
    ...fileMenu(
      {
        folder: false,
        starred: !!d.starred,
        locked: !!lockedUntil,
        archived: !!coldMark || d.restore !== "none",
        comingBack: d.restore === "restoring" || d.restore === "restored",
        media: d.kind === "image" || d.kind === "video",
        picture: imageEditable && !editingImage,
        asked: false,
      },
      { star: !!d.can.star, modify: d.can.modify, upload: d.can.modify, share: d.can.share, download: !!d.downloadUrl, owner: d.role === "owner", member: !embedded, keeping: d.can.keeping !== false },
      "viewer",
      { run },
    ),
  ];

  const imageSaved = (r: ImageSaved) => {
    setEditing(false);
    if (r.replaced) {
      toast.ok("Picture replaced");
      void load();
    } else {
      toast.ok(`Saved as ${r.key.split("/").pop()}`);
      router.push(l.file(d.bucket.name, r.key));
    }
  };

  const preview =
    mode === "archived" ? (
      <ArchivedStage
        bucketId={bucketId}
        fileKey={d.key}
        place={coldMark === "freeze" ? "freeze" : "archive"}
        restoring={d.restore === "restoring"}
        canModify={d.role === "owner"}
        canAsk={!embedded && d.role !== "owner"}
        where={whereLabel(d)}
        onBack={() => void load()}
      />
    ) : editingImage ? (
      <ImageEditor ref={imageEditor} d={d} onCancel={() => setEditing(false)} onSaved={imageSaved} />
    ) : mode === "image" ? (
      <ImagePreview
        key={`${d.key}:${d.stamp ?? d.lastModified}`}
        d={shown ?? d}
        onFail={() => setFailed(true)}
        onTap={phone ? () => setBare((b) => !b) : undefined}
        onZoom={(z) => (zoomed.current = z)}
      />
    ) : mode === "video" ? (
      <VideoPreview url={url} onFail={() => setFailed(true)} />
    ) : mode === "audio" ? (
      <AudioPlayer d={d} url={url} onFail={() => setFailed(true)} />
    ) : mode === "pdf" ? (
      <PdfPreview d={d} url={url} />
    ) : mode === "text" ? (
      d.size > TEXT_LIMIT ? (
        <TextPreview d={d} url={url} />
      ) : (
        <TextEditor d={d} readOnly={!d.can.modify || !!lockedUntil} onCopied={(key) => router.replace(l.file(d.bucket.name, key))} />
      )
    ) : mode === "zip" ? (
      <ZipPreview d={d} folderLink={l.folder} />
    ) : (
      <NoPreview d={d} reason={d.viewPaused ?? undefined} primary={panel !== "rename" && panel !== "move" && panel !== "copy"} />
    );

  const sideArrow = (dir: "prev" | "next") => {
    const to = dir === "prev" ? step.prev : step.next;
    const label = dir === "prev" ? "Previous file" : "Next file";
    const icon = dir === "prev" ? "chev-l" : "chev-r";
    return to ? (
      <IconButton icon={icon} label={label} shortcut={dir === "prev" ? "←" : "→"} variant="outline" href={to} className="z-10 shrink-0 max-md:hidden" />
    ) : (
      <span aria-hidden="true" className="size-10 shrink-0 max-md:hidden" />
    );
  };

  const showPanels = panel === "rename" || panel === "move" || panel === "copy" || panel === "delete" || !!actionError;
  const hideBars = bare && phone && mode === "image" && !editingImage && !showPanels;

  return (
    <div className={frame} onClickCapture={embedded ? undefined : stepInPlace(router)}>
      {hideBars && (
        <button type="button" className="sr-only" onClick={() => setBare(false)}>
          Show controls
        </button>
      )}
      <header
        ref={chromeRef}
        className={cn(
          "flex h-(--topbar-height) shrink-0 items-center gap-2 border-b border-line px-4 max-md:h-auto max-md:min-h-16 max-md:px-2 max-md:py-2",
          hideBars && "hidden",
        )}
      >
        {backHref && <IconButton icon="arrow-l" label={backLabel} href={backHref} onClick={embedded ? undefined : backToOpener(router)} />}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="m-0 ellipsis text-body font-semibold text-ink" title={d.name}>
            {d.name}
          </h1>
          <p className="ellipsis text-caption text-muted">
            {editingImage ? (
              "Editing · nothing changes until you save"
            ) : (
              <>
                <span className="max-md:hidden">
                  {whereLabel(d)}
                  {facts.length ? " · " : ""}
                </span>
                {facts.join(" · ")}
                {lockedUntil && <span> · Locked until {formatDay(lockedUntil)}</span>}
              </>
            )}
          </p>
        </div>
        {!media && !editingImage && (step.prev || step.next) && (
          <div className="flex items-center gap-1">
            {step.prev ? (
              <IconButton icon="chev-l" label="Previous file" shortcut="←" dense href={step.prev} />
            ) : (
              <IconButton icon="chev-l" label="Previous file" dense disabled />
            )}
            {step.next ? (
              <IconButton icon="chev-r" label="Next file" shortcut="→" dense href={step.next} />
            ) : (
              <IconButton icon="chev-r" label="Next file" dense disabled />
            )}
          </div>
        )}
        <div className="flex items-center gap-1 max-md:hidden">
          {d.can.star && <StarToggle starred={!!d.starred} onToggle={() => void toggleStar(false)} />}
          {d.downloadUrl && <IconButton icon="download" label="Download" href={d.downloadUrl} />}
          <IconButton icon="info" label="Details" aria-pressed={infoOpen} onClick={() => setInfoOpen((o) => !o)} />
          {moreItems.length > 0 && <Menu trigger={<IconButton ref={moreDesk} icon="more" label="More options" />} items={moreItems} />}
        </div>
        {d.can.share && (
          <Button variant={bodyPrimary ? "default" : "primary"} size="sm" icon="share" onClick={() => setPanel("share")} className="ml-1 max-md:hidden">
            Share
          </Button>
        )}
        {moreItems.length > 0 && (
          <div className="md:hidden">
            <Menu trigger={<IconButton ref={morePhone} icon="more" label="More options" />} items={moreItems} />
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {showPanels && (
            <div className="mx-auto w-full max-w-[560px] shrink-0 space-y-3 px-4 pt-4">
              {panel === "rename" && (
                <InlinePanel title="Rename" onClose={closePanel}>
                  <form
                    className="mt-4 flex flex-col gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      act(async () => {
                        const r = await api("/files/rename", { body: { bucket: bucketId, key: d.key, name: input } });
                        openAs(r.to[0]);
                      });
                    }}
                  >
                    <Field label="New name">
                      <Input autoFocus required value={input} onChange={(e) => setInput(e.target.value)} />
                    </Field>
                    <div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
                      <Button type="button" onClick={closePanel}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" loading={busy}>
                        Rename
                      </Button>
                    </div>
                  </form>
                </InlinePanel>
              )}
              {(panel === "move" || panel === "copy") && (
                <InlinePanel title={panel === "copy" ? "Copy to another folder" : "Move to another folder"} onClose={closePanel}>
                  <form
                    className="mt-4 flex flex-col gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      act(async () => {
                        if (panel === "copy") {
                          const dest = folderPath(input);
                          await api("/files/copy", { body: { bucket: bucketId, keys: [d.key], dest } });
                          toast.ok(`Copied ${d.name}`, { description: dest ? `To ${dest}` : `To the top level of ${d.bucket.name}` });
                          return closePanel();
                        }
                        const r = await api("/files/move", { body: { bucket: bucketId, keys: [d.key], dest: input } });
                        openAs(r.to[0]);
                      });
                    }}
                  >
                    <Field label="Folder" hint="The folder’s path in your storage, for example Photos/2026/. Leave it empty for the top level.">
                      <Input inputClassName="font-mono" autoFocus value={input} onChange={(e) => setInput(e.target.value)} />
                    </Field>
                    <div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
                      <Button type="button" onClick={closePanel}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" loading={busy}>
                        {panel === "copy" ? "Copy" : "Move"}
                      </Button>
                    </div>
                  </form>
                </InlinePanel>
              )}
              {panel === "delete" && (
                <InlinePanel
                  tone="bad"
                  icon="trash"
                  title={`Delete ${d.name}?`}
                  onClose={closePanel}
                  footer={
                    <>
                      <Button type="button" onClick={closePanel}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        icon="trash"
                        loading={busy || deleteGuard.loading}
                        disabled={!deleteGuard.ready}
                        onClick={() =>
                          act(async () => {
                            await api("/files/delete", { body: { bucket: bucketId, keys: [d.key], confirm: deleteGuard.confirm } });
                            router.replace(backHref ?? "/shared");
                          })
                        }
                      >
                        Delete
                      </Button>
                    </>
                  }
                >
                  {deleteGuard.needsConfirm || deleteGuard.error ? <MassDeleteGuard guard={deleteGuard} /> : undefined}
                </InlinePanel>
              )}
              {actionError && (
                <Banner tone="bad" title="That didn’t work" onDismiss={() => setActionError("")}>
                  {actionError}
                </Banner>
              )}
            </div>
          )}

          <div
            ref={stageRef}
            className={cn(
              "flex min-h-0 flex-1",
              media ? "items-center justify-center gap-6 overflow-hidden p-6 max-md:p-0" : editingImage ? "max-md:overflow-y-auto" : "overflow-y-auto",
            )}
            onTouchStart={(e) => {
              // A second finger means a pinch, and a zoomed picture is being dragged, so neither is a swipe to the next file.
              if (!media || mode !== "image" || e.touches.length !== 1 || zoomed.current) return void (swipe.current = null);
              swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchEnd={(e) => {
              const start = swipe.current;
              swipe.current = null;
              if (!start || zoomed.current) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
              const to = dx > 0 ? step.prev : step.next;
              if (to) router.replace(to);
            }}
          >
            {media && sideArrow("prev")}
            <div className={cn("flex min-w-0 flex-1", media ? "h-full min-h-0 items-center justify-center" : "min-h-full flex-col")}>{preview}</div>
            {media && sideArrow("next")}
          </div>

          {media && !hideBars && (step.prev || step.next) && <Filmstrip current={{ bucketId: d.bucket.id, key: d.key }} items={strip} />}
        </div>

        {wide && infoOpen && (
          <aside aria-label="Details" className="w-[360px] shrink-0 overflow-y-auto border-l border-line bg-surface p-4 motion-safe:animate-fade-in">
            <div className="mb-2 flex items-start gap-2">
              <p className="min-w-0 flex-1 pt-1.5 font-semibold break-words text-ink">{d.name}</p>
              <IconButton icon="close" label="Close details" dense onClick={() => setInfoOpen(false)} />
            </div>
            <InfoPanel d={d} showHistory={historyAt} showDetails={tagsAt} onShare={d.can.share ? () => setPanel("share") : undefined} />
          </aside>
        )}
      </div>

      {!editingImage && (
        <nav
          ref={barRef}
          aria-label="File actions"
          className={cn(
            "flex shrink-0 justify-around border-t border-line bg-surface px-2 pt-2 pb-[calc(12px+var(--safe-bottom))] md:hidden",
            embedded && "sticky bottom-0",
            hideBars && "hidden",
          )}
        >
          {d.can.share && <BarButton icon="share" label="Share" onClick={() => setPanel("share")} />}
          {imageEditable && !lockedUntil && <BarButton icon="crop" label="Edit" onClick={() => (setPanel(null), setEditing(true))} />}
          {d.can.star && (
            <BarButton
              glyph={<StarGlyph filled={!!d.starred} size={22} />}
              label="Star"
              pressed={!!d.starred}
              pressedClass="aria-pressed:text-brass-text"
              onClick={() => void toggleStar(false)}
            />
          )}
          {d.downloadUrl && <BarButton icon="download" label="Download" href={d.downloadUrl} />}
          <BarButton icon="info" label="Details" pressed={infoOpen} onClick={() => setInfoOpen((o) => !o)} />
          {d.can.modify && !lockedUntil && <BarButton icon="trash" label="Delete" onClick={() => setPanel("delete")} />}
        </nav>
      )}

      {!wide && (
        <Sheet open={infoOpen} onOpenChange={setInfoOpen} title={d.name} description="Details">
          <InfoPanel d={d} showHistory={historyAt} showDetails={tagsAt} onShare={d.can.share ? () => (setInfoOpen(false), setPanel("share")) : undefined} />
        </Sheet>
      )}
      {panel === "storage" && (
        <StorageSheet bucketId={bucketId} itemKey={d.key} onClose={() => setPanel(null)} onDone={() => void load()} onBringBack={() => setPanel("bring-back")} />
      )}
      {panel === "bring-back" && <BringBackDialog bucketId={bucketId} fileKey={d.key} where={whereLabel(d)} onClose={() => setPanel(null)} onDone={() => void load()} />}
      {panel === "lock" && <LockDialog bucketId={bucketId} fileKey={d.key} name={d.name} onClose={() => setPanel(null)} onDone={() => void load()} />}
      {panel === "share" && <ShareDialog bucketId={bucketId} target={d.key} targetName={d.name} onClose={() => setPanel(null)} />}
      {inAlbums && <AddToAlbumDialog open={albumOpen} onOpenChange={setAlbumOpen} items={[{ bucket: d.bucket.id, key: d.key }]} what={d.name} />}
    </div>
  );
}
