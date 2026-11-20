"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, apiUrl, ApiError, errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { filesFromDrop } from "@/client/uploader";
import { downloadItems, saveToFolder } from "@/client/download";
import { fileHref, folderHref } from "@/client/format";
import { fadeSwap, reducedMotion, reflow, removeRows } from "@/client/motion";
import { Banner, Button, Fab, Icon, type MenuEntry } from "@/components/ui";
import { ShareDialog } from "./ShareDialog";
import type { BrowserLinks, FileItem, Listing, Panel, Sort, ViewMode } from "./library/types";
import { nameOfKey } from "./library/util";
import { LibraryHeader } from "./library/LibraryHeader";
import { EmptyFolder, LoadErrorState, LoadingFolder, UnreachableState } from "./library/FolderStates";
import { ListView } from "./library/ListView";
import { GridView } from "./library/GridView";
import { RecentCard } from "./library/RecentCard";
import { SelectionBar } from "./library/SelectionBar";
import { DeletePanel, MoveDialog, NewFolderPanel, RenamePanel } from "./library/ActionPanels";
import { DetailsPanel } from "./library/DetailsPanel";

export type { BrowserLinks } from "./library/types";

const appLinks: BrowserLinks = { folder: folderHref, file: fileHref };

const FLIP_LIMIT = 200;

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
  const [sort, setSort] = useState<Sort>("name");
  const [dropping, setDropping] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [input, setInput] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(false);
  const [recent, setRecent] = useState<FileItem[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const panelsRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const r = await api<Listing>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}${refresh ? "&refresh=1" : ""}`);
        setData(r);
        setLoadError(null);
      } catch (err) {
        setLoadError({ status: err instanceof ApiError ? err.status : 0, message: errorText(err) });
      } finally {
        setLoading(false);
      }
    },
    [bucketId, prefix],
  );

  useEffect(() => {
    setSelected(new Set());
    setPanel(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (prefix) return setRecent([]);
    api<{ files: FileItem[] }>(`/recent?bucket=${bucketId}`).then(
      (r) => setRecent(r.files),
      () => setRecent([]),
    );
  }, [bucketId, prefix]);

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
    if (panel !== "folder" && panel !== "rename" && panel !== "delete") return;
    const el = panelsRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    // Wait for the row menu to hand focus back before moving it.
    const t = setTimeout(() => el.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true }), 250);
    return () => clearTimeout(t);
  }, [panel]);

  const files = useMemo(() => {
    const list = [...(data?.files ?? [])].filter((f) => !mine || f.uploadedBy === data?.you);
    if (sort === "size") list.sort((a, b) => b.size - a.size);
    if (sort === "modified") list.sort((a, b) => b.lastModified - a.lastModified);
    return list;
  }, [data, sort, mine]);

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
    setActionError("");
  };

  const selectedKeys = [...selected];
  const selectedBytes =
    selectedKeys.reduce((a, k) => a + (data?.files.find((f) => f.key === k)?.size ?? data?.folders.find((f) => f.key === k)?.bytes ?? 0), 0) ?? 0;
  const single = selectedKeys.length === 1 ? selectedKeys[0] : null;

  function addFiles(list: { file: File; path?: string }[]) {
    if (!data?.can.upload || !list.length) return;
    uploads().add(list, bucketId, prefix);
  }

  async function act(fn: () => Promise<string | void>) {
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      setPanel(null);
      setSelected(new Set());
      await load();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const flipTargets = () => [...(itemsRef.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? [])];

  function changeSort(v: Sort) {
    const els = flipTargets();
    if (!els.length || els.length > FLIP_LIMIT) return setSort(v);
    reflow(els, () => flushSync(() => setSort(v)));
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

  const pickFiles = () => fileInput.current?.click();
  const pickFolder = () => folderInput.current?.click();
  const closePanel = () => setPanel(null);

  if (loading && !data && !loadError) return <LoadingFolder />;
  if (loadError && !data) return <LoadErrorState status={loadError.status} message={loadError.message} onRetry={() => load(true)} />;
  if (!data) return null;

  const bucketName = data.bucket.name;
  const unreachable = !!data.error && !data.folders.length && !data.files.length;
  const isEmpty = !data.folders.length && !data.files.length && !data.error;
  const zipName = `${nameOfKey(prefix) || bucketName}.zip`;
  const thumbUrl = (key: string) => apiUrl("/thumb", { bucket: bucketId, key });
  const where = prefix ? nameOfKey(prefix) : bucketName;

  const downloadKeys = (keys: string[]) =>
    act(async () => {
      await downloadItems(bucketId, keys, zipName, setNotice);
    });

  const downloadAll = () =>
    act(async () => {
      const keys = [...data.folders.map((f) => f.key), ...data.files.map((f) => f.key)];
      const saved = await saveToFolder(bucketId, keys, setNotice);
      if (!saved) await downloadItems(bucketId, keys, zipName, setNotice);
      return "Download finished.";
    });

  const only = (key: string) => {
    setSelected(new Set([key]));
    setActionError("");
  };

  const rowMenu = (key: string, name: string): MenuEntry[] => {
    const folder = key.endsWith("/");
    const entries: MenuEntry[] = [
      { label: "Open", icon: folder ? "folder-open" : "eye", href: folder ? links.folder(bucketName, key) : links.file(bucketName, key) },
      { label: "Select and show details", icon: "info", onSelect: () => only(key) },
    ];
    if (data.can.share) entries.push({ label: "Share", icon: "share", onSelect: () => (only(key), setPanel("share")) });
    if (data.can.download) entries.push({ label: "Download", icon: "download", disabled: busy, onSelect: () => downloadKeys([key]) });
    if (data.can.modify) {
      entries.push(
        { label: "Move", icon: "move", onSelect: () => (only(key), setPanel("move"), setInput(prefix)) },
        { label: "Rename", icon: "rename", onSelect: () => (only(key), setPanel("rename"), setInput(name)) },
        "separator",
        { label: "Delete", icon: "trash", danger: true, onSelect: () => (only(key), setPanel("delete")) },
      );
    }
    return entries;
  };

  const showFab = data.can.upload && !isEmpty && !selectedKeys.length;
  const singleItem = single ? data.files.find((f) => f.key === single) : undefined;

  return (
    <div
      className={selectedKeys.length ? "pb-44 md:pb-24" : showFab ? "max-md:pb-24" : undefined}
      onDragOver={(e) => {
        if (!data.can.upload) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDropping(false);
        if (!data.can.upload) return;
        addFiles(await filesFromDrop(e.dataTransfer));
      }}
    >
      <div className={dropping ? "rounded-lg outline-2 outline-offset-8 outline-link outline-dashed" : undefined}>
        <LibraryHeader
          data={data}
          links={links}
          rootPrefix={rootPrefix}
          view={view}
          onView={changeView}
          sort={sort}
          onSort={changeSort}
          mine={mine}
          onMine={setMine}
          loading={loading}
          busy={busy}
          onRefresh={() => load(true)}
          showUpload={!isEmpty}
          showShare={data.can.share && !selectedKeys.length}
          showDownloadAll={data.can.download && !data.can.share && (data.folders.length > 0 || data.files.length > 0)}
          onUploadFiles={pickFiles}
          onUploadFolder={pickFolder}
          onNewFolder={() => (setPanel("folder"), setInput(""))}
          onShare={() => setPanel("share")}
          onDownloadAll={downloadAll}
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

          {panel === "folder" && (
            <NewFolderPanel
              where={where}
              value={input}
              onChange={setInput}
              busy={busy}
              error={actionError}
              onCancel={closePanel}
              onSubmit={() =>
                act(async () => {
                  await api("/folders", { body: { bucket: bucketId, prefix, name: input } });
                })
              }
            />
          )}
          {panel === "rename" && single && (
            <RenamePanel
              current={nameOfKey(single)}
              value={input}
              onChange={setInput}
              busy={busy}
              error={actionError}
              onCancel={closePanel}
              onSubmit={() =>
                act(async () => {
                  await api("/files/rename", { body: { bucket: bucketId, key: single, name: input } });
                })
              }
            />
          )}
          {panel === "delete" && (
            <DeletePanel
              keys={selectedKeys}
              versioning={data.bucket.versioning}
              busy={busy}
              error={actionError}
              onCancel={closePanel}
              onConfirm={() =>
                act(async () => {
                  const r = await api("/files/delete", { body: { bucket: bucketId, keys: selectedKeys } });
                  await animateOut(selectedKeys);
                  return `Deleted ${r.deleted} file(s).${r.recoverable ? " You can bring them back from Recently deleted." : ""}`;
                })
              }
            />
          )}
          {panel === "share" && (
            <ShareDialog
              bucketId={bucketId}
              target={single ?? prefix}
              targetName={single ? nameOfKey(single) : prefix ? nameOfKey(prefix) : bucketName}
              onClose={() => (setPanel(null), load())}
            />
          )}
          {(unreachable || !data.bucket.reachable) && data.error && <UnreachableState data={data} loading={loading} onRetry={() => load(true)} full={unreachable} />}
        </div>

        <MoveDialog
          open={panel === "move"}
          keys={selectedKeys}
          value={input}
          onChange={setInput}
          busy={busy}
          error={panel === "move" ? actionError : ""}
          crumbs={data.crumbs}
          folders={data.folders}
          rootPrefix={rootPrefix}
          onCancel={closePanel}
          onSubmit={() =>
            act(async () => {
              const r = await api("/files/move", { body: { bucket: bucketId, keys: selectedKeys, dest: input } });
              return `Moved ${r.moved} file(s).`;
            })
          }
        />

        {isEmpty && (
          <div className="mt-5">
            <EmptyFolder data={data} prefix={prefix} onUploadFiles={pickFiles} onUploadFolder={pickFolder} onInvite={() => setPanel("share")} />
          </div>
        )}

        {!prefix && recent.length > 0 && !isEmpty && (
          <div className="mt-5">
            <RecentCard files={recent} bucketName={bucketName} links={links} />
          </div>
        )}

        <div className={single ? "mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]" : "mt-5"}>
          <div ref={itemsRef} className="min-w-0">
            {(data.folders.length > 0 || files.length > 0) &&
              (view === "grid" ? (
                <GridView
                  bucketName={bucketName}
                  links={links}
                  folders={data.folders}
                  files={files}
                  selected={selected}
                  onToggle={toggle}
                  rowMenu={rowMenu}
                  thumbUrl={thumbUrl}
                />
              ) : (
                <ListView
                  bucketName={bucketName}
                  links={links}
                  folders={data.folders}
                  files={files}
                  selected={selected}
                  onToggle={toggle}
                  rowMenu={rowMenu}
                  thumbUrl={thumbUrl}
                />
              ))}
            {data.files.some((f) => f.archived) && (
              <p className="mt-3 flex items-start gap-2 text-small text-muted">
                <Icon name="archive" size={16} className="mt-px shrink-0 text-archive" />
                Files in Archive or Deep freeze need to be brought back before they open. That takes minutes to hours and costs a little extra with Amazon.
              </p>
            )}
          </div>
          {single && (
            <div className="min-w-0 lg:sticky lg:top-[calc(var(--topbar-height)+16px)]">
              <DetailsPanel
                bucketId={bucketId}
                itemKey={single}
                bucketName={bucketName}
                links={links}
                thumbUrl={singleItem?.thumb ? thumbUrl(single) : undefined}
                onShare={data.can.share ? () => setPanel("share") : undefined}
              />
            </div>
          )}
        </div>
      </div>

      {dropping && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 bottom-[calc(28px+var(--safe-bottom))] z-30 flex justify-center px-4">
          <span className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-3 text-body font-semibold text-paper shadow-xl motion-safe:animate-rise-in">
            <Icon name="upload" size={18} />
            Drop to upload to {where}
          </span>
        </div>
      )}

      {selectedKeys.length > 0 && (
        <SelectionBar
          count={selectedKeys.length}
          bytes={selectedBytes}
          busy={busy}
          onShare={data.can.share && single ? () => setPanel("share") : undefined}
          onDownload={data.can.download ? () => downloadKeys(selectedKeys) : undefined}
          onMove={data.can.modify ? () => (setPanel("move"), setInput(prefix)) : undefined}
          onRename={data.can.modify && single ? () => (setPanel("rename"), setInput(nameOfKey(single))) : undefined}
          onDelete={data.can.modify ? () => setPanel("delete") : undefined}
          onClear={() => setSelected(new Set())}
        />
      )}

      {showFab && <Fab icon="upload" label="Upload files" onClick={pickFiles} />}
    </div>
  );
}
