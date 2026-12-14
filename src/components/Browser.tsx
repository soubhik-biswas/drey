"use client";

import { flag } from "@/lib/flags";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { api, apiUrl, ApiError, errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { keepUndo, tray } from "@/client/tray";
import { filesFromDrop } from "@/client/uploader";
import { downloadItems, saveToFolder } from "@/client/download";
import { isStarShortcut, setStarred, starPending } from "@/client/stars";
import { KEYS } from "@/client/shortcuts";
import { fileHref, folderHref } from "@/client/format";
import { fadeSwap, reducedMotion, reflow, removeRows, riseIn } from "@/client/motion";
import { Banner, Button, Fab, Icon, Leave, Sheet, cn, toast, useMediaQuery, type MenuEntry } from "@/components/ui";
import { ShareDialog } from "./ShareDialog";
import { useShortcutAbilities } from "./shell/shortcut-store";
import type { BrowserLinks, FileItem, Listing, Panel, ViewMode } from "./library/types";
import { listingSignature, nameOfKey, plural } from "./library/util";
import { pickColumn, sortFiles, sortFolders, type Column, type Sorting } from "./library/sorting";
import { useSorting } from "./library/useSorting";
import { eachFew, shareTarget, starChoice, starTargets, tagTargets, tickAll, tickState } from "./library/selection-actions";
import { TagSelectionDialog } from "./library/TagSelectionDialog";
import { carriesFiles, rangeBetween } from "./library/handling";
import { light, unlight, useHandling } from "./library/useHandling";
import { beingMoved, canCarry, canLandIn, movedBefore, moving } from "./library/moving";
import { LibraryHeader } from "./library/LibraryHeader";
import { EmptyFolder, LoadErrorState, LoadingFolder, UnreachableState } from "./library/FolderStates";
import { ListView } from "./library/ListView";
import { GridView } from "./library/GridView";
import { RecentCard } from "./library/RecentCard";
import { MemoriesCard } from "./photos/Memories";
import { SelectionBar } from "./library/SelectionBar";
import { trackCheck, useTrayWork } from "./library/useTrayWork";
import { useFirstRise } from "./library/useFirstRise";
import { MoveDialog, NewFolderPanel } from "./library/ActionPanels";
import { DeleteDialog } from "./library/DeleteDialog";
import { deletedNotice, withoutDeleted } from "./library/delete-words";
import { showsAtOnce } from "./library/known-listing";
import { FolderLookPanel } from "./library/FolderLookPanel";
import { DetailsPanel } from "./library/DetailsPanel";
import type { TagInfo } from "./tags/TagParts";
import { AddToAlbumDialog } from "./albums/AddToAlbumDialog";
import { AskAccessCard } from "./access/AskAccess";
import { ComingBackBanners, useFolderStorage } from "./storage/ComingBack";
import { StorageSheet } from "./storage/StorageSheet";
import { BringBackDialog } from "./storage/BringBackDialog";
import { LockDialog } from "./storage/LockDialog";
import { FolderBringBackDialog } from "./storage/FolderBringBackDialog";
import { AskMovePanel } from "./storage/AskOwner";

export type { BrowserLinks } from "./library/types";

const appLinks: BrowserLinks = { folder: folderHref, file: fileHref };

const FLIP_LIMIT = 200;

type Done = { notice?: string; focus?: string | null } | void;

function useViewMode(): [ViewMode, (v: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>("grid");
  useEffect(() => {
    try {
      const v = localStorage.getItem("drey-view");
      if (v === "grid" || v === "list") setMode(v);
    } catch {}
  }, []);
  return [
    mode,
    (v) => {
      setMode(v);
      try {
        localStorage.setItem("drey-view", v);
      } catch {}
    },
  ];
}

export function Browser({ bucketId, prefix, links = appLinks, rootPrefix = "" }: { bucketId: number; prefix: string; links?: BrowserLinks; rootPrefix?: string }) {
  const [data, setData] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useViewMode();
  const [sorting, setSorting] = useSorting(`${bucketId}/${prefix}`);
  const [dropInto, setDropInto] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ key: string; busy: boolean; error: string } | null>(null);
  const [said, setSaid] = useState("");
  const dragDepth = useRef(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [panelFolder, setPanelFolder] = useState<string | null>(null);
  const [detailsKey, setDetailsKey] = useState<string | null>(null);
  const [shareKind, setShareKind] = useState<"user" | "request">("user");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(false);
  const [recent, setRecent] = useState<FileItem[]>([]);
  const wide = useMediaQuery("(min-width: 1024px)");
  const [tagIndex, setTagIndex] = useState<{ tags: Map<number, TagInfo>; files: Record<string, number[]> } | null>(null);
  const [tagsFor, setTagsFor] = useState<string | null>(null);
  const [albumPicker, setAlbumPicker] = useState(false);
  const [tagMany, setTagMany] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);
  const panelsRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<{ el: HTMLElement | null; key: string | null }>({ el: null, key: null });
  const sheetKey = useRef<string | null>(null);
  const viewRef = useRef<{ bucketId: number; prefix: string } | null>(null);
  const loadSeq = useRef(0);

  useEffect(() => {
    viewRef.current = { bucketId, prefix };
    return () => {
      viewRef.current = null;
    };
  }, [bucketId, prefix]);
  const router = useRouter();

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      const seq = ++loadSeq.current;
      const url = `/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`;
      // What Drey already knows is shown at once; the storage is asked in the same breath and corrects it.
      if (!refresh)
        api<Listing>(`${url}&peek=1`).then(
          (known) => seq === loadSeq.current && showsAtOnce(known) && setData((d) => (d && d.bucket.id === bucketId && d.prefix === prefix ? d : known)),
          () => undefined,
        );
      try {
        const r = await api<Listing>(`${url}${refresh ? "&refresh=1" : ""}`);
        if (seq !== loadSeq.current) return;
        setData(r);
        setLoadError(null);
        return true;
      } catch (err) {
        if (seq !== loadSeq.current) return;
        setLoadError({ status: err instanceof ApiError ? err.status : 0, message: errorText(err) });
        return false;
      } finally {
        setLoading(false);
      }
    },
    [bucketId, prefix],
  );

  const latestLoad = useRef(load);

  const [found, setFound] = useState<Listing | null>(null);
  const waitingPreviews = data?.previews.waiting ?? 0;
  const previewsNote = useTrayWork(data, bucketId, prefix);
  useFirstRise(itemsRef, data ? `${data.bucket.id}:${data.prefix}` : null);
  const shownSignature = useMemo(() => (data ? listingSignature(data) : ""), [data]);

  // While previews are being made, the index is read again so tiles fill in where they are.
  useEffect(() => {
    if (!waitingPreviews) return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      const seq = loadSeq.current;
      const r = await api<Listing>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}&peek=1`).catch(() => null);
      if (r && seq === loadSeq.current) setData((d) => (d ? { ...r, checkedAt: d.checkedAt, error: d.error } : d));
    }, 8000);
    return () => window.clearInterval(timer);
  }, [waitingPreviews, bucketId, prefix]);

  // An open folder is compared with the storage once a minute; a change is offered, never applied by itself.
  useEffect(() => {
    if (!shownSignature) return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      const seq = loadSeq.current;
      const r = await api<Listing>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`).catch(() => null);
      if (!r || seq !== loadSeq.current) return;
      if (listingSignature(r) === shownSignature) setData((d) => (d ? { ...d, checkedAt: r.checkedAt } : d));
      else setFound(r);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [shownSignature, bucketId, prefix]);

  useEffect(() => setFound(null), [bucketId, prefix, shownSignature]);

  const [askedMoves, setAskedMoves] = useState<Set<string>>(() => new Set());
  const asksOwner = links === appLinks && !!data && data.role !== "owner" && data.can.modify;
  useShortcutAbilities({ change: data?.can.modify });
  const loadAsked = useCallback(() => {
    api<{ items: { key: string; kind: string }[] }>(`/move-requests?bucket=${bucketId}&open=1`).then(
      (r) => setAskedMoves(new Set(r.items.filter((i) => i.kind === "change").map((i) => i.key))),
      () => setAskedMoves(new Set()),
    );
  }, [bucketId]);
  useEffect(() => {
    if (asksOwner) loadAsked();
  }, [asksOwner, loadAsked]);

  const loadTags = useCallback(() => {
    api<{ tags: TagInfo[]; files: Record<string, number[]> }>(`/tags/folder?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`).then(
      (r) => setTagIndex({ tags: new Map(r.tags.map((t) => [t.id, t])), files: r.files }),
      () => setTagIndex(null),
    );
  }, [bucketId, prefix]);

  useEffect(() => {
    latestLoad.current = load;
    setSelected(new Set());
    setPanel(null);
    setRenaming(null);
    setDetailsKey(null);
    setTagsFor(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (data) loadTags();
  }, [data, loadTags]);

  const [recentAsked, setRecentAsked] = useState(0);
  const refreshRecent = useCallback(() => setRecentAsked((n) => n + 1), []);
  useEffect(() => {
    if (prefix) return setRecent([]);
    let live = true;
    api<{ files: FileItem[] }>(`/recent?bucket=${bucketId}`).then(
      (r) => {
        if (live) setRecent(r.files);
      },
      () => {
        if (live) setRecent([]);
      },
    );
    return () => {
      live = false;
    };
  }, [bucketId, prefix, recentAsked]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const off = uploads().onDone((job) => {
      if (job.bucketId === bucketId && (job.key ?? "").startsWith(prefix)) {
        clearTimeout(t);
        t = setTimeout(() => load(), 800);
      }
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, [bucketId, prefix, load]);

  // Row menus open these panels from far down the list, so bring them into view.
  useEffect(() => {
    if (panel !== "folder" && panel !== "look") return;
    const el = panelsRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    // Wait for the row menu to hand focus back before moving it.
    const t = setTimeout(() => el.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true }), 250);
    return () => clearTimeout(t);
  }, [panel]);

  const starOf = (key: string) => (key.endsWith("/") ? data?.folders.find((f) => f.key === key) : data?.files.find((f) => f.key === key))?.starred ?? false;

  const markStar = (key: string, on: boolean) =>
    setData((d) =>
      d
        ? {
            ...d,
            folders: d.folders.map((f) => (f.key === key ? { ...f, starred: on } : f)),
            files: d.files.map((f) => (f.key === key ? { ...f, starred: on } : f)),
          }
        : d,
    );

  async function toggleStar(key: string, announce = true) {
    if (!data?.can.star || starPending(bucketId, key)) return;
    const on = !starOf(key);
    const name = nameOfKey(key);
    markStar(key, on);
    try {
      await setStarred(bucketId, key, on);
      if (announce) toast.ok(on ? `Starred ${name}` : `Unstarred ${name}`);
    } catch (err) {
      markStar(key, !on);
      toast.error(on ? `Couldn’t star ${name}` : `Couldn’t unstar ${name}`, { description: errorText(err), action: { label: "Try again", onClick: () => void toggleStar(key, announce) } });
    }
  }

  async function starSelection(choice: "star" | "unstar") {
    const on = choice === "star";
    const keys = starTargets(selectedKeys, isStarred, choice).filter((key) => !starPending(bucketId, key));
    const failed: string[] = [];
    let reason: unknown;
    keys.forEach((key) => markStar(key, on));
    await eachFew(keys, 4, (key) => setStarred(bucketId, key, on).catch((err) => void (failed.push(key), (reason = err))));
    failed.forEach((key) => markStar(key, !on));
    const done = keys.length - failed.length;
    if (done) toast.ok(`${on ? "Starred" : "Unstarred"} ${plural(done, "item")}`);
    if (failed.length) toast.error(`Couldn’t ${on ? "star" : "unstar"} ${plural(failed.length, "item")}`, { description: errorText(reason), action: { label: "Try again", onClick: () => void starSelection(choice) } });
  }

  const starRef = useRef<(e: KeyboardEvent) => void>(() => {});
  starRef.current = (e) => {
    if (!data?.can.star || !isStarShortcut(e)) return;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>("[data-key]")?.dataset.key : undefined;
    const key = focused ?? (selected.size === 1 ? [...selected][0] : undefined);
    if (!key) return;
    e.preventDefault();
    void toggleStar(key);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => starRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const { status: cold, reload: reloadCold } = useFolderStorage(bucketId, prefix, data?.files);

  const files = useMemo(() => {
    const locks = new Map(cold?.locks.map((l) => [l.key, l.until]));
    const back = new Map(cold?.restores.map((r) => [r.key, r]));
    const list = (data?.files ?? [])
      .filter((f) => !mine || f.uploadedBy === data?.you)
      .map((f) => ({ ...f, lockedUntil: locks.get(f.key) ?? null, comingBack: back.get(f.key) ?? null }));
    return sortFiles(list, sorting);
  }, [data, sorting, mine, cold]);
  const folders = useMemo(() => sortFolders(data?.folders ?? [], sorting), [data, sorting]);

  const sizes = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of data?.folders ?? []) m.set(f.key, f.bytes);
    for (const f of data?.files ?? []) m.set(f.key, f.size);
    return m;
  }, [data]);

  const fileOf = useMemo(() => new Map(files.map((f) => [f.key, f])), [files]);
  const folderOf = useMemo(() => new Map((data?.folders ?? []).map((f) => [f.key, f])), [data]);
  const isStarred = (key: string) => (folderOf.get(key) ?? fileOf.get(key))?.starred ?? false;
  const media = useMemo(() => new Set((data?.files ?? []).filter((f) => f.kind === "image" || f.kind === "video").map((f) => f.key)), [data]);
  const order = useMemo(() => [...folders.map((f) => f.key), ...files.map((f) => f.key)], [folders, files]);
  const selectedKeys = useMemo(() => [...selected], [selected]);
  const selectedBytes = useMemo(() => selectedKeys.reduce((a, k) => a + (sizes.get(k) ?? 0), 0), [selectedKeys, sizes]);
  const single = selectedKeys.length === 1 ? selectedKeys[0] : null;
  const ticked = useMemo(() => tickState(order, selected), [order, selected]);
  const shown = useRef({ order, sorting, changeSort });
  useLayoutEffect(() => {
    shown.current = { order, sorting, changeSort };
  });
  const tickEverything = useCallback(() => setSelected((prev) => tickAll(shown.current.order, tickState(shown.current.order, prev))), []);
  const sortColumn = useCallback((column: Column) => shown.current.changeSort(pickColumn(shown.current.sorting, column)), []);
  // Actions from the folder header work on the folder you're in, not on what's selected.
  const target = panelFolder ?? single;
  const showDetails = !!detailsKey && single === detailsKey;
  if (showDetails) sheetKey.current = detailsKey;
  const albumRefs = links === appLinks ? selectedKeys.filter((k) => media.has(k)).map((key) => ({ bucket: bucketId, key })) : [];

  useEffect(() => {
    if (detailsKey && single !== detailsKey) setDetailsKey(null);
  }, [single, detailsKey]);

  useEffect(() => {
    if (!panel) setPanelFolder(null);
  }, [panel]);

  const toggle = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    anchor.current = key;
    setActionError("");
  }, []);

  const only = useCallback((key: string) => {
    setSelected(new Set([key]));
    setActionError("");
  }, []);

  const remember = useCallback((key: string | null) => {
    const a = document.activeElement;
    const el = a instanceof HTMLElement && a !== document.body && !a.closest('[role="menu"]') ? a : null;
    returnTo.current = { el, key };
  }, []);

  const restoreFocus = useCallback((focus?: string | null) => {
    const { el, key } = returnTo.current;
    returnTo.current = { el: null, key: null };
    requestAnimationFrame(() => {
      const rowOf = (k: string | null | undefined) => (k ? itemsRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`) : null);
      const target =
        (el?.isConnected ? el : null) ??
        rowOf(focus)?.querySelector<HTMLElement>("a[href]") ??
        rowOf(key)?.querySelector<HTMLElement>("[aria-haspopup]") ??
        rowOf(key)?.querySelector<HTMLElement>("a[href]") ??
        headingRef.current;
      target?.focus();
    });
  }, []);

  const openPanel = useCallback(
    (p: Exclude<Panel, null>, key: string | null = null, folder: string | null = null) => {
      remember(key);
      setPanelFolder(folder);
      setPanel(p);
    },
    [remember],
  );

  const closePanel = useCallback(() => {
    setPanel(null);
    restoreFocus();
  }, [restoreFocus]);

  const startRename = useCallback(
    (key: string) => {
      remember(key);
      setSelected(new Set());
      setPanel(null);
      setActionError("");
      setRenaming({ key, busy: false, error: "" });
    },
    [remember],
  );

  async function saveRename(key: string, name: string, leaving: boolean) {
    setRenaming({ key, busy: true, error: "" });
    try {
      const r = await api<{ to?: string[] }>("/files/rename", { body: { bucket: bucketId, key, name } });
      await latestLoad.current();
      setRenaming((cur) => (cur?.key === key ? null : cur));
      setSaid(`Renamed ${nameOfKey(key)} to ${name}`);
      const to = r.to?.[0];
      if (to && to !== key) {
        const title = `Renamed to ${nameOfKey(to)}`;
        keepUndo(tray(), title, () => void undoRename(to, nameOfKey(key)), { show: (once) => toast.undo(title, once), dismiss: toast.dismiss });
        refreshRecent();
      }
      // Someone who clicked away to finish keeps their focus where they put it.
      if (leaving) returnTo.current = { el: null, key: null };
      else restoreFocus(r.to?.[0]);
    } catch (err) {
      setRenaming((cur) => (cur?.key === key ? { key, busy: false, error: errorText(err) } : cur));
    }
  }

  async function undoRename(key: string, name: string) {
    try {
      await api("/files/rename", { body: { bucket: bucketId, key, name } });
      toast.ok(`Named ${name} again`);
      refreshRecent();
    } catch (err) {
      toast.error(`Couldn't rename it back to ${name}`, { description: errorText(err) });
    }
    void latestLoad.current();
  }

  function cancelRename(leaving: boolean) {
    const key = renaming?.key;
    setRenaming(null);
    if (leaving) returnTo.current = { el: null, key: null };
    else restoreFocus(key);
  }

  const renameRef = useRef({ save: saveRename, cancel: cancelRename });
  useLayoutEffect(() => {
    renameRef.current = { save: saveRename, cancel: cancelRename };
  });
  const renamingItem = useMemo(
    () =>
      renaming && {
        ...renaming,
        onSubmit: (name: string, leaving: boolean) => void renameRef.current.save(renaming.key, name, leaving),
        onCancel: (leaving: boolean) => renameRef.current.cancel(leaving),
      },
    [renaming],
  );

  const act = async (fn: () => Promise<Done>) => {
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const done = await fn();
      if (done?.notice) setNotice(done.notice);
      setPanel(null);
      setSelected(new Set());
      await load();
      restoreFocus(done?.focus);
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const flipTargets = () => [...(itemsRef.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? [])];

  const neighbourOf = (keys: string[]) => {
    const gone = new Set(keys);
    const all = flipTargets();
    const i = all.findIndex((el) => gone.has(el.dataset.key ?? ""));
    if (i < 0) return null;
    const stays = (el: HTMLElement) => !gone.has(el.dataset.key ?? "");
    return (all.slice(i).find(stays) ?? all.slice(0, i).reverse().find(stays))?.dataset.key ?? null;
  };

  const zipName = `${nameOfKey(prefix) || data?.bucket.name || "files"}.zip`;

  const downloadKeys = (keys: string[]) => {
    remember(keys[0] ?? null);
    return act(async () => {
      await downloadItems(bucketId, keys, zipName, setNotice);
    });
  };

  const askBack = async (key: string) => {
    setActionError("");
    setNotice("");
    try {
      await api("/move-requests", { body: { bucket: bucketId, key, kind: "bring_back" } });
      setNotice(`Asked the owner to bring back ${nameOfKey(key)}. Waiting for their OK; you’ll get a notification when they decide.`);
    } catch (err) {
      setActionError(errorText(err));
    }
  };

  const handlers = useRef({ download: downloadKeys, star: toggleStar, askBack });
  useLayoutEffect(() => {
    handlers.current.download = downloadKeys;
    handlers.current.star = toggleStar;
    handlers.current.askBack = askBack;
  });

  const rowMenu = useCallback(
    (key: string): MenuEntry[] => {
      if (!data) return [];
      const folder = key.endsWith("/");
      const bucketName = data.bucket.name;
      const entries: MenuEntry[] = [
        { label: "Open", icon: folder ? "folder-open" : "eye", href: folder ? links.folder(bucketName, key) : links.file(bucketName, key) },
        { label: "Details", icon: "info", onSelect: () => (only(key), setDetailsKey(key)) },
      ];
      const item = folder ? folderOf.get(key) : undefined;
      const file = folder ? undefined : fileOf.get(key);
      if (data.can.star) {
        const starred = (item ?? file)?.starred;
        entries.push({ label: starred ? "Unstar" : "Star", icon: "star", shortcut: "S", onSelect: () => void handlers.current.star(key) });
      }
      if (data.can.modify && !folder) entries.push({ label: "Tags", icon: "tag", onSelect: () => (only(key), setDetailsKey(key), setTagsFor(key)) });
      if (data.can.share) entries.push({ label: "Share", icon: "share", onSelect: () => (only(key), setShareKind("user"), openPanel("share", key)) });
      if (data.can.download) entries.push({ label: "Download", icon: "download", disabled: busy, onSelect: () => void handlers.current.download([key]) });
      const locked = !!file?.lockedUntil;
      const owner = data.role === "owner";
      const keeping: MenuEntry[] = [];
      if (data.can.upload && (!data.can.modify || locked)) entries.push({ label: "Copy", icon: "copy", onSelect: () => (only(key), openPanel("copy", key)) });
      if (data.can.modify && !locked) {
        entries.push(
          { label: "Move", icon: "move", onSelect: () => (only(key), openPanel("move", key)) },
          { label: "Copy", icon: "copy", onSelect: () => (only(key), openPanel("copy", key)) },
          { label: "Rename", icon: "rename", shortcut: KEYS.rename, onSelect: () => startRename(key) },
        );
        if (folder) entries.push({ label: "Colour and emoji", icon: "palette", onSelect: () => (setSelected(new Set()), openPanel("look", key, key)) });
        if (owner) keeping.push({ label: file?.archived ? "Change where it’s kept" : "Store for less", icon: "archive", onSelect: () => (only(key), openPanel("storage", key)) });
        else if (links === appLinks && !file?.archived)
          keeping.push(
            askedMoves.has(key)
              ? { label: "Waiting for the owner", icon: "hourglass", onSelect: () => (only(key), openPanel("ask-move", key)) }
              : { label: "Ask to store for less", icon: "archive", onSelect: () => (only(key), openPanel("ask-move", key)) },
          );
      }
      if (!owner && links === appLinks && file?.archived && !file.comingBack) {
        keeping.push({ label: "Ask the owner to bring it back", icon: "hand", onSelect: () => void handlers.current.askBack(key) });
      }
      if (owner && file?.archived && !file.comingBack) keeping.push({ label: "Bring back", icon: "restore", onSelect: () => (only(key), openPanel("bring-back", key)) });
      if (owner && file) keeping.push({ label: locked ? "Lock for longer" : "Lock until a date", icon: "locked", onSelect: () => (only(key), openPanel("lock", key)) });
      if (owner && folder) {
        keeping.push({ label: "Set a rule for this folder", icon: "clock", onSelect: () => (only(key), openPanel("rule", key)) });
        if (item?.archived) keeping.push({ label: "Bring back the whole folder", icon: "restore", onSelect: () => (only(key), openPanel("bring-back", key)) });
        keeping.push({ label: "Lock the whole folder", icon: "locked", onSelect: () => (only(key), openPanel("lock", key)) });
      }
      if (keeping.length === 1) entries.push(keeping[0]);
      else if (keeping.length) entries.push({ submenu: "Storage and protection", icon: "shield-check", items: keeping });
      if (data.can.modify && !locked) entries.push("separator", { label: "Delete", icon: "trash", danger: true, onSelect: () => (only(key), openPanel("delete", key)) });
      return entries;
    },
    [data, busy, links, only, openPanel, startRename, fileOf, folderOf, askedMoves],
  );

  const thumbUrl = useCallback((key: string) => apiUrl("/thumb", { bucket: bucketId, key }), [bucketId]);

  function addFiles(list: { file: File; path?: string }[], into = prefix) {
    if (!data?.can.upload || !list.length) return;
    uploads().add(list, bucketId, into);
  }

  useEffect(() => {
    if (dropInto === null || dropInto === prefix) return;
    const el = itemsRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(dropInto)}"]`);
    if (!el) return;
    light(el);
    return () => unlight(el);
  }, [dropInto, prefix]);

  function changeSort(v: Sorting) {
    const els = flipTargets();
    if (!els.length || els.length > FLIP_LIMIT) return setSorting(v);
    reflow(els, () => flushSync(() => setSorting(v)));
  }

  function changeView(v: ViewMode) {
    const el = itemsRef.current;
    if (!el || v === view) return setView(v);
    fadeSwap(el, () => flushSync(() => setView(v)));
  }

  function animateOut(keys: string[]) {
    const gone = new Set(keys);
    const all = flipTargets();
    const out = all.filter((el) => gone.has(el.dataset.key ?? ""));
    if (!out.length) return Promise.resolve();
    const rest = all.length > FLIP_LIMIT ? [] : all.filter((el) => !gone.has(el.dataset.key ?? ""));
    return new Promise<void>((resolve) => {
      removeRows(out, rest, () => {
        flushSync(() => setData((d) => (d ? { ...d, folders: d.folders.filter((f) => !gone.has(f.key)), files: d.files.filter((f) => !gone.has(f.key)) } : d)));
        resolve();
      });
    });
  }

  function animateBack(keys: string[], next: Listing) {
    const back = new Set(keys);
    const before = flipTargets();
    const apply = () => flushSync(() => setData(next));
    if (!before.length || before.length > FLIP_LIMIT) apply();
    else reflow(before, apply);
    riseIn(flipTargets().filter((el) => back.has(el.dataset.key ?? "")), { max: 10, stagger: 0.02 });
  }

  async function undoDelete(keys: string[], label: string) {
    const id = toast.busy(`Bringing back ${label}`);
    try {
      const r = await api<{ restored: string[]; files: number; missing: string[] }>("/deleted/undo", { body: { bucket: bucketId, keys } });
      toast.update(id, r.missing.length ? `Brought back ${plural(r.restored.length, "item")}` : `Brought back ${label}`, {
        tone: "ok",
        description: r.missing.length ? `${plural(r.missing.length, "item")} couldn't be undone. The owner can find them in Recently deleted.` : undefined,
      });
      const view = viewRef.current;
      if (view?.bucketId !== bucketId) return;
      const seq = ++loadSeq.current;
      const next = await api<Listing>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(view.prefix)}&refresh=1`).catch(() => null);
      if (seq !== loadSeq.current || viewRef.current?.bucketId !== bucketId || viewRef.current.prefix !== view.prefix) return;
      if (next) animateBack(r.restored, next);
      else if (view.prefix === prefix) void load(true);
      refreshRecent();
    } catch (err) {
      const retry = !(err instanceof ApiError) || err.status >= 500;
      toast.update(id, "Couldn't undo the delete", {
        tone: "bad",
        description: errorText(err),
        action: retry ? { label: "Try again", onClick: () => void undoDelete(keys, label) } : undefined,
        timeout: 8000,
      });
    }
  }

  const held = useSyncExternalStore(moving().subscribe, moving().get, moving().get);
  const running = useMemo(() => held.filter((m) => m.bucket === bucketId), [held, bucketId]);
  const freeToMove = (keys: string[], dest: string) => {
    const now = moving().get().filter((m) => m.bucket === bucketId);
    return canCarry(keys, now) && canLandIn(dest, now);
  };

  useLayoutEffect(() => {
    if (!running.length) return;
    const els = [...(itemsRef.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])].filter((el) => beingMoved(el.dataset.key ?? "", running));
    for (const el of els) {
      el.style.opacity = "0.4";
      el.setAttribute("aria-busy", "true");
    }
    return () => {
      for (const el of els) {
        el.style.opacity = "";
        el.removeAttribute("aria-busy");
      }
    };
  }, [running, data, files, view]);

  async function moveTo(asked: string[], dest: string, cameFrom: string | null) {
    if (!data) return;
    const back = cameFrom === null;
    // A path that has left the folder since it was picked would stop the move part way.
    const keys = back ? asked : asked.filter((k) => sizes.has(k));
    if (!keys.length) {
      toast.error("That isn’t here any more", { description: "Nothing was moved." });
      return void latestLoad.current();
    }
    const what = keys.length === 1 ? nameOfKey(keys[0]) : plural(keys.length, "item");
    const destName = dest ? nameOfKey(dest) : data.bucket.only ? "Library" : data.bucket.name;
    if (!freeToMove(keys, dest)) return void toast.error(`${what} ${keys.length === 1 ? "is" : "are"} still being moved`, { description: "Try again when that has finished." });
    const free = moving().hold(bucketId, keys, dest);
    const id = toast.busy(back ? `Putting ${what} back` : `Moving ${what} to ${destName}`);
    try {
      const r = await api<{ moved: number; to: string[] }>("/files/move", { body: { bucket: bucketId, keys, dest } });
      if (!back && viewRef.current?.bucketId === bucketId && viewRef.current.prefix === cameFrom) {
        await animateOut(keys);
        setSelected(new Set());
      }
      setRecent((list) => withoutDeleted(list, keys));
      const title = back ? `Put ${what} back` : `Moved ${what} to ${destName}`;
      if (back || !r.to.length) toast.update(id, title, { tone: "ok" });
      else
        keepUndo(tray(), title, () => void moveTo(r.to, cameFrom, null), {
          show: (once) => (toast.update(id, title, { tone: "ok", action: { label: "Undo", onClick: once } }), id),
          dismiss: toast.dismiss,
        });
    } catch (err) {
      const to = movedBefore(err);
      const part = `${to.length.toLocaleString()} of ${plural(keys.length, "item")}`;
      const bad = { tone: "bad", description: errorText(err), timeout: 8000 } as const;
      if (!to.length) toast.update(id, back ? `Couldn't put ${what} back` : `Couldn't move ${what}`, bad);
      else if (back) toast.update(id, `Put ${part} back, then stopped`, bad);
      else {
        const title = `Moved ${part} to ${destName}, then stopped`;
        keepUndo(tray(), title, () => void moveTo(to, cameFrom, null), {
          show: (once) => (toast.update(id, title, { ...bad, action: { label: "Undo", onClick: once } }), id),
          dismiss: toast.dismiss,
        });
      }
    } finally {
      free();
    }
    // The person may have opened another folder while this ran.
    void latestLoad.current();
    refreshRecent();
  }

  const handling = useHandling({
    zone: itemsRef,
    root: rootRef,
    from: prefix,
    canMove: !!data?.can.modify,
    selected,
    running,
    crumbDest: (href) =>
      data?.crumbs.find((c, i) => i < data.crumbs.length - 1 && c.accessible && c.prefix.length >= rootPrefix.length && links.folder(data.bucket.name, c.prefix) === href)?.prefix ?? null,
    onSelect: (keys) => setSelected(new Set(keys)),
    onRange: (key) => {
      const from = anchor.current;
      setSelected((prev) => new Set([...prev, ...rangeBetween(order, from, key, prev)]));
      anchor.current = key;
    },
    onToggle: toggle,
    onMove: (keys, dest) => void moveTo(keys, dest, prefix),
  });

  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keysRef.current = (e) => {
    const a = document.activeElement;
    if (e.defaultPrevented || !data || a?.matches("input:not([type='checkbox']), textarea, select, [contenteditable='true']")) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === KEYS.selectAll) {
      if (!order.length || !(a === document.body || itemsRef.current?.contains(a))) return;
      e.preventDefault();
      setSelected(new Set(order));
    } else if (e.key === "Escape" && selected.size && !panel && !document.querySelector("[role='menu'], [role='dialog'], [role='alertdialog']")) {
      e.preventDefault();
      setSelected(new Set());
      anchor.current = null;
    } else if (e.key === KEYS.rename && data.can.modify && !renaming) {
      const key = (a instanceof HTMLElement ? a.closest<HTMLElement>("[data-key]")?.dataset.key : undefined) ?? single;
      if (!key || files.find((f) => f.key === key)?.lockedUntil) return;
      e.preventDefault();
      startRename(key);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pickFiles = () => fileInput.current?.click();
  const pickFolder = () => folderInput.current?.click();
  const home = links === appLinks ? { href: "/library", label: "Back to your files" } : prefix !== rootPrefix ? { href: links.folder("", rootPrefix), label: "Back to the shared folder" } : undefined;

  if (loading && !data && !loadError) return <LoadingFolder />;
  if (loadError?.status === 403 && !data && links === appLinks) return <AskAccessCard bucketId={bucketId} target={prefix} targetName={nameOfKey(prefix) || "this storage"} />;
  if (loadError && !data) return <LoadErrorState status={loadError.status} message={loadError.message} onRetry={() => load(true)} home={home} />;
  if (!data) return null;

  const bucketName = data.bucket.name;
  const unreachable = !!data.error && !data.folders.length && !data.files.length;
  const isEmpty = !data.folders.length && !data.files.length && !data.error;
  const where = prefix ? nameOfKey(prefix) : bucketName;
  const firstSelected = single ?? selectedKeys[0] ?? null;
  const shareOne = shareTarget(selectedKeys, data.can);
  const starWay = starChoice(selectedKeys, isStarred, data.can);
  const tagKeys = tagTargets(selectedKeys, data.can);

  const downloadAll = () => {
    remember(null);
    return act(async () => {
      const keys = [...data.folders.map((f) => f.key), ...data.files.map((f) => f.key)];
      const saved = await saveToFolder(bucketId, keys, setNotice);
      if (!saved) await downloadItems(bucketId, keys, zipName, setNotice);
      return { notice: "Download finished." };
    });
  };

  // One request per item, so the toast can show real progress.
  async function copyTo(keys: string[], rawDest: string, fromDialog = false) {
    const trimmed = rawDest.trim().replace(/^\/+/, "");
    const dest = trimmed && !trimmed.endsWith("/") ? `${trimmed}/` : trimmed;
    const destName = dest ? nameOfKey(dest) : bucketName;
    const what = keys.length === 1 ? nameOfKey(keys[0]) : plural(keys.length, "item");
    const title = `Copying ${what} to ${destName}`;
    if (fromDialog) closePanel();
    setSelected(new Set());
    setActionError("");
    const id = toast.busy(title, { description: keys.length > 1 ? `1 of ${keys.length} · ${nameOfKey(keys[0])}` : undefined });
    let files = 0;
    let skipped = 0;
    for (let i = 0; i < keys.length; i++) {
      if (i) toast.update(id, title, { tone: "busy", description: `${i + 1} of ${keys.length} · ${nameOfKey(keys[i])}` });
      try {
        const r = await api<{ copied: number; skipped: string[] }>("/files/copy", { body: { bucket: bucketId, keys: [keys[i]], dest } });
        files += r.copied;
        skipped += r.skipped.length;
      } catch (err) {
        const rest = keys.slice(i);
        const after = keys.slice(i + 1);
        const code = err instanceof ApiError ? err.code : undefined;
        const status = err instanceof ApiError ? err.status : 0;
        const action =
          code === "archived"
            ? after.length
              ? { label: "Skip it", onClick: () => void copyTo(after, dest) }
              : undefined
            : status >= 400 && status < 500
              ? { label: "Pick a folder", onClick: () => (setSelected(new Set(rest)), openPanel("copy", rest[0] ?? null)) }
              : { label: "Try again", onClick: () => void copyTo(rest, dest) };
        toast.update(id, `Couldn't copy ${nameOfKey(keys[i])}`, {
          tone: "bad",
          description: `${errorText(err)}${i ? ` ${i} of ${keys.length} copied before this.` : ""}`,
          action,
          timeout: 12_000,
        });
        if (i) void latestLoad.current();
        return;
      }
    }
    const details = [keys.some((k) => k.endsWith("/")) ? plural(files, "file") : "", skipped ? `${plural(skipped, "file")} in Archive or Deep freeze left out` : ""];
    toast.update(id, `Copied ${what} to ${destName}`, {
      tone: "ok",
      description: details.filter(Boolean).join(" · ") || undefined,
      action: dest !== prefix ? { label: "Open", onClick: () => router.push(links.folder(bucketName, dest)) } : undefined,
    });
    // The person may have opened another folder while this ran.
    void latestLoad.current();
  }

  const showFab = data.can.upload && !isEmpty && !selectedKeys.length;
  const detailsFor = showDetails ? detailsKey : sheetKey.current;
  const detailsItem = detailsFor ? data.files.find((f) => f.key === detailsFor) : undefined;
  const detailsFolder = detailsFor ? data.folders.find((f) => f.key === detailsFor) : undefined;
  const details = detailsFor ? (
    <DetailsPanel
      key={detailsFor}
      bucketId={bucketId}
      itemKey={detailsFor}
      bucketName={bucketName}
      links={links}
      bare={!wide}
      thumbUrl={detailsItem?.thumb ? thumbUrl(detailsFor) : undefined}
      starred={(detailsItem ?? detailsFolder)?.starred ?? false}
      onStar={data.can.star && (detailsItem || detailsFolder) ? () => void toggleStar(detailsFor, false) : undefined}
      tagsOpen={tagsFor === detailsFor}
      onTagsChange={loadTags}
      onShare={
        data.can.share
          ? () => {
              if (!wide) setDetailsKey(null);
              openPanel("share", detailsFor);
            }
          : undefined
      }
    />
  ) : null;
  const bottomPad = selectedKeys.length
    ? "pb-[calc(11rem+var(--tray-height,0px))] md:pb-[calc(6rem+var(--tray-height,0px))]"
    : showFab
      ? "max-md:pb-[calc(6rem+var(--tray-height,0px))]"
      : undefined;

  return (
    <div
      ref={rootRef}
      className={bottomPad}
      onDragEnter={(e) => {
        if (carriesFiles(e.dataTransfer.types)) dragDepth.current++;
      }}
      onDragOver={(e) => {
        if (!data.can.upload || !carriesFiles(e.dataTransfer.types)) return;
        e.preventDefault();
        const folder = e.target instanceof Element && itemsRef.current?.contains(e.target) ? e.target.closest<HTMLElement>('[data-key$="/"]') : null;
        setDropInto(folder?.dataset.key ?? prefix);
      }}
      onDragLeave={(e) => {
        if (!carriesFiles(e.dataTransfer.types)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDropInto(null);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        const into = dropInto ?? prefix;
        dragDepth.current = 0;
        setDropInto(null);
        if (!data.can.upload) return;
        addFiles(await filesFromDrop(e.dataTransfer), into);
      }}
    >
      <div className={dropInto === prefix ? "rounded-lg bg-selected shadow-[0_0_0_8px_var(--selected),0_0_0_10px_var(--link)]" : undefined}>
        <LibraryHeader
          data={data}
          links={links}
          rootPrefix={rootPrefix}
          view={view}
          onView={changeView}
          sorting={sorting}
          onSort={changeSort}
          mine={mine}
          onMine={setMine}
          loading={loading}
          busy={busy}
          onRefresh={() => void trackCheck(() => load(true))}
          previewsNote={previewsNote}
          showUpload={!isEmpty}
          showShare={data.can.share && !selectedKeys.length}
          showDownloadAll={data.can.download && !data.can.share && (data.folders.length > 0 || data.files.length > 0)}
          onUploadFiles={pickFiles}
          onUploadFolder={pickFolder}
          onNewFolder={() => openPanel("folder")}
          onShare={() => (setShareKind("user"), openPanel("share"))}
          onDownloadAll={downloadAll}
          showRole={data.role !== "owner" && links === appLinks}
          folderActions={
            data.role === "owner" && data.prefix
              ? {
                  onRule: () => openPanel("rule", null, data.prefix),
                  onBringBack: data.archived ? () => openPanel("bring-back", null, data.prefix) : null,
                  onLock: () => openPanel("lock", null, data.prefix),
                }
              : null
          }
          organiseHref={
            links === appLinks && data.can.modify && flag("organise.cloud")
              ? `/organise?${new URLSearchParams({ bucket: String(bucketId), prefix: data.prefix, name: data.crumbs[data.crumbs.length - 1]?.name ?? data.bucket.name })}`
              : null
          }
          headingRef={headingRef}
        />
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])].map((file) => ({ file })));
            e.target.value = "";
          }}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          hidden
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
            e.target.value = "";
          }}
        />

        <div ref={panelsRef} className="mt-5 grid scroll-mt-4 gap-3 empty:hidden">
          {data.scanning && <Banner tone="info">Drey is still reading this storage. Folders fill in as they&apos;re read.</Banner>}
          {found && (
            <Banner
              tone="info"
              title="New files found"
              action={
                <Button type="button" size="sm" icon="refresh" onClick={() => (setData(found), setFound(null))}>
                  Refresh
                </Button>
              }
            >
              This folder changed in your storage since you opened it.
            </Banner>
          )}
          {data.error && !unreachable && data.bucket.reachable && (
            <Banner
              tone="warn"
              title="Showing the last index"
              action={
                <Button type="button" size="sm" icon="refresh" loading={loading} onClick={() => load(true)}>
                  Try again
                </Button>
              }
            >
              Your storage didn&apos;t answer just now: {data.error}
            </Banner>
          )}
          <ComingBackBanners bucketId={bucketId} status={cold} onChanged={() => void reloadCold()} fileHref={(key) => links.file(bucketName, key)} />
          {notice && (
            <Banner tone={busy ? "info" : "ok"} onDismiss={busy ? undefined : () => setNotice("")}>
              {notice}
            </Banner>
          )}
          {actionError && !panel && (
            <Banner tone="bad" onDismiss={() => setActionError("")}>
              {actionError}
            </Banner>
          )}

          <Leave show={panel === "folder"} cut={!!panel}>
            <NewFolderPanel
              where={where}
              busy={busy}
              error={actionError}
              onCancel={closePanel}
              onSubmit={(name) =>
                act(async () => {
                  const r = await api<{ key: string }>("/folders", { body: { bucket: bucketId, prefix, name } });
                  return { focus: r.key };
                })
              }
            />
          </Leave>
          <Leave cut={!!panel}>
            {panel === "look" && target?.endsWith("/") && (
              <FolderLookPanel
                key={target}
                bucketId={bucketId}
                folderKey={target}
                name={nameOfKey(target)}
                look={data.folders.find((f) => f.key === target)?.look ?? {}}
                onChange={(look) => setData((d) => d && { ...d, folders: d.folders.map((f) => (f.key === target ? { ...f, look } : f)) })}
                onClose={closePanel}
              />
            )}
          </Leave>
          {panel === "share" && (
            <ShareDialog
              bucketId={bucketId}
              target={single ?? prefix}
              targetName={single ? nameOfKey(single) : prefix ? nameOfKey(prefix) : bucketName}
              initialKind={shareKind}
              onClose={() => {
                setPanel(null);
                setShareKind("user");
                restoreFocus();
                void load();
              }}
            />
          )}
          <Leave cut={!!panel}>
            {panel === "ask-move" && target && (
              <AskMovePanel
                key={target}
                bucketId={bucketId}
                itemKey={target}
                name={nameOfKey(target)}
                onClose={closePanel}
                onCancelled={loadAsked}
                onDone={(text) => {
                  setPanel(null);
                  setSelected(new Set());
                  setNotice(text);
                  restoreFocus();
                  loadAsked();
                }}
              />
            )}
          </Leave>
          {(panel === "storage" || panel === "rule") && target && (
            <StorageSheet
              initialView={panel === "rule" ? "rule" : "move"}
              bucketId={bucketId}
              itemKey={target}
              onClose={closePanel}
              onDone={() => (setSelected(new Set()), void load(), void reloadCold())}
              onBringBack={target.endsWith("/") ? undefined : () => setPanel("bring-back")}
            />
          )}
          {panel === "bring-back" && target && !target.endsWith("/") && (
            <BringBackDialog bucketId={bucketId} fileKey={target} where={where} onClose={closePanel} onDone={() => (void load(), void reloadCold())} />
          )}
          {panel === "bring-back" && target?.endsWith("/") && (
            <FolderBringBackDialog bucketId={bucketId} folderKey={target} onClose={closePanel} onDone={() => (void load(), void reloadCold())} />
          )}
          {panel === "lock" && target && (
            <LockDialog bucketId={bucketId} fileKey={target} name={nameOfKey(target)} onClose={closePanel} onDone={() => (void load(), void reloadCold())} />
          )}
          {(unreachable || !data.bucket.reachable) && data.error && <UnreachableState data={data} loading={loading} onRetry={() => load(true)} full={unreachable} />}
        </div>

        <MoveDialog
          open={panel === "move" || panel === "copy"}
          mode={panel === "copy" ? "copy" : "move"}
          canMove={data.can.modify}
          onCopy={data.can.upload ? (dest) => void copyTo(selectedKeys, dest, true) : undefined}
          bucketId={bucketId}
          keys={selectedKeys}
          initial={prefix}
          busy={busy}
          error={panel === "move" || panel === "copy" ? actionError : ""}
          crumbs={data.crumbs}
          folders={data.folders}
          rootPrefix={rootPrefix}
          onCancel={closePanel}
          onSubmit={(dest) =>
            act(async () => {
              const keys = selectedKeys.filter((k) => sizes.has(k));
              if (!keys.length) throw new Error("That isn’t here any more. Nothing was moved.");
              if (!freeToMove(keys, dest)) throw new Error("Some of these are still being moved. Try again when that has finished.");
              const next = neighbourOf(keys);
              const what = keys.length === 1 ? nameOfKey(keys[0]) : plural(keys.length, "item");
              const destName = dest ? nameOfKey(dest) : data.bucket.only ? "Library" : data.bucket.name;
              const free = moving().hold(bucketId, keys, dest);
              try {
                const r = await api<{ moved: number; to: string[] }>("/files/move", { body: { bucket: bucketId, keys, dest } });
                setRecent((list) => withoutDeleted(list, keys));
                refreshRecent();
                const title = `Moved ${what} to ${destName}`;
                if (r.to.length) keepUndo(tray(), title, () => void moveTo(r.to, prefix, null), { show: (once) => toast.undo(title, once), dismiss: toast.dismiss });
                else toast.ok(title);
                return { focus: next };
              } catch (err) {
                const to = movedBefore(err);
                if (!to.length) throw err;
                const part = `${to.length.toLocaleString("en-GB")} of ${plural(keys.length, "item")}`;
                keepUndo(tray(), `Moved ${part} to ${destName}, then stopped`, () => void moveTo(to, prefix, null));
                void latestLoad.current();
                throw new Error(`Moved ${part}, then stopped. ${errorText(err)} Undo for the ones that moved is at the bottom of the screen.`);
              } finally {
                free();
              }
            })
          }
        />

        <DeleteDialog
          open={panel === "delete"}
          keys={selectedKeys}
          bucketId={bucketId}
          versioning={data.bucket.versioning}
          busy={busy}
          error={panel === "delete" ? actionError : ""}
          onCancel={closePanel}
          onConfirm={(confirm) =>
            act(async () => {
              const next = neighbourOf(selectedKeys);
              const keys = selectedKeys;
              const r = await api<{ deleted: number; recoverable: boolean; undo?: boolean; paused?: { files: number; early?: number; owner: string; told?: boolean } }>("/files/delete", {
                body: { bucket: bucketId, keys, confirm },
              });
              if (r.paused) {
                const early = r.paused.early ?? 0;
                const told = r.paused.told ? ", and you’ll get a notification" : "";
                return {
                  notice: early
                    ? `That’s more than usual, so Drey paused it for ${r.paused.owner} to OK. The first ${plural(early, "file")} went to Recently deleted; the other ${plural(r.paused.files - early, "file")} stay until ${r.paused.owner} decides${told}. Waiting for ${r.paused.owner}.`
                    : `That’s more than usual, so Drey paused it for ${r.paused.owner} to OK. Nothing has been deleted yet: the ${plural(r.paused.files, "file")} stay until ${r.paused.owner} decides${told}. Waiting for ${r.paused.owner}.`,
                  focus: keys[0],
                };
              }
              await animateOut(keys);
              setRecent((list) => withoutDeleted(list, keys));
              refreshRecent();
              const label = keys.length === 1 ? nameOfKey(keys[0]) : plural(keys.length, "item");
              if (!r.undo) {
                tray().add({ title: `Deleted ${label}`, state: "done", note: r.recoverable ? "Still in Recently deleted" : "Can't be undone here" });
                const said = deletedNotice(r.deleted, r.recoverable);
                toast.ok(said.title, { description: said.description });
                return { focus: next };
              }
              keepUndo(tray(), `Deleted ${label}`, () => void undoDelete(keys, label), {
                show: (once) => toast.undo("Moved to Recently deleted", once, { description: label }),
                dismiss: toast.dismiss,
              });
              return { focus: next };
            })
          }
        />

        {isEmpty && (
          <div className="mt-5">
            <EmptyFolder data={data} prefix={prefix} onUploadFiles={pickFiles} onUploadFolder={pickFolder} onInvite={() => openPanel("share")} />
          </div>
        )}

        {!prefix && links === appLinks && !isEmpty && <MemoriesCard className="mt-5" />}

        {!prefix && recent.length > 0 && !isEmpty && (
          <div className="mt-5">
            <RecentCard files={recent} bucketName={bucketName} links={links} />
          </div>
        )}

        <div className={showDetails && wide ? "mt-5 grid grid-cols-[minmax(0,1fr)_320px] items-start gap-5" : "mt-5"}>
          <div ref={itemsRef} className={cn("min-w-0", (data.folders.length > 0 || files.length > 0) && "md:min-h-[40vh]")} {...handling}>
            {(data.folders.length > 0 || files.length > 0) &&
              (view === "grid" ? (
                <GridView
                  bucketName={bucketName}
                  links={links}
                  folders={folders}
                  files={files}
                  selected={selected}
                  onToggle={toggle}
                  rowMenu={rowMenu}
                  thumbUrl={thumbUrl}
                  tagIndex={tagIndex}
                  renaming={renamingItem}
                />
              ) : (
                <ListView
                  bucketName={bucketName}
                  links={links}
                  folders={folders}
                  files={files}
                  selected={selected}
                  onToggle={toggle}
                  rowMenu={rowMenu}
                  thumbUrl={thumbUrl}
                  tagIndex={tagIndex}
                  renaming={renamingItem}
                  sorting={sorting}
                  onSortColumn={sortColumn}
                  ticked={ticked}
                  onTickAll={tickEverything}
                />
              ))}
            {data.files.some((f) => f.archived) && (
              <p className="mt-3 flex items-start gap-2 text-small text-muted">
                <Icon name="archive" size={16} className="mt-px shrink-0 text-archive" />
                Files in Archive or Deep freeze need to be brought back before they open. That takes minutes to hours and costs a little extra with your storage provider.
              </p>
            )}
          </div>
          {showDetails && wide && <div className="sticky top-[calc(var(--topbar-height)+16px)] min-w-0">{details}</div>}
        </div>
      </div>

      <Sheet open={showDetails && !wide} onOpenChange={(o) => !o && setDetailsKey(null)} title={detailsFor ? nameOfKey(detailsFor) : "Details"}>
        {!wide && details}
      </Sheet>

      {dropInto !== null && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 bottom-[calc(28px+var(--safe-bottom))] z-30 flex justify-center px-4">
          <span className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-3 text-body font-semibold text-paper shadow-xl motion-safe:animate-rise-in">
            <Icon name="upload" size={18} />
            Drop to upload to {dropInto === prefix ? where : nameOfKey(dropInto)}
          </span>
        </div>
      )}

      <Leave show={selectedKeys.length > 0}>
        <SelectionBar
          count={selectedKeys.length}
          bytes={selectedBytes}
          busy={busy}
          onShare={shareOne ? () => openPanel("share", shareOne) : undefined}
          onDownload={data.can.download ? () => void downloadKeys(selectedKeys) : undefined}
          onStar={starWay ? () => void starSelection(starWay) : undefined}
          starred={starWay === "unstar"}
          onTag={tagKeys.length ? () => setTagMany(true) : undefined}
          onAddToAlbum={albumRefs.length ? () => setAlbumPicker(true) : undefined}
          onMove={data.can.modify ? () => openPanel("move", firstSelected) : undefined}
          onCopy={data.can.upload ? () => openPanel("copy", firstSelected) : undefined}
          onRename={data.can.modify && single ? () => startRename(single) : undefined}
          onDelete={data.can.modify ? () => openPanel("delete", firstSelected) : undefined}
          onDetails={single ? () => setDetailsKey(showDetails ? null : single) : undefined}
          detailsOn={showDetails}
          onClear={() => {
            returnTo.current = { el: null, key: null };
            setSelected(new Set());
            restoreFocus(firstSelected);
          }}
        />
      </Leave>

      <p role="status" className="sr-only">
        {said}
      </p>

      {showFab && <Fab icon="upload" label="Upload files" onClick={pickFiles} />}
      {tagKeys.length > 0 && (
        <TagSelectionDialog open={tagMany} onOpenChange={setTagMany} bucketId={bucketId} prefix={prefix} keys={tagKeys} folders={selectedKeys.length - tagKeys.length} onChanged={loadTags} />
      )}
      {albumRefs.length > 0 && (
        <AddToAlbumDialog
          open={albumPicker}
          onOpenChange={setAlbumPicker}
          onAdded={() => setSelected(new Set())}
          items={albumRefs}
          what={albumRefs.length === 1 ? nameOfKey(albumRefs[0].key) : `${albumRefs.length.toLocaleString("en-GB")} photos and videos`}
        />
      )}
    </div>
  );
}
