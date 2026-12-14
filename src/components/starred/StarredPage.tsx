"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, errorText } from "@/client/api";
import { folderHref } from "@/client/format";
import { fadeSwap, reflow, removeRows } from "@/client/motion";
import { isStarShortcut, setStarred, starPending } from "@/client/stars";
import { Banner, Button, EmptyState, LoadingRegion, PageHeader, PageHeaderSkeleton, Segmented, Select, TableSkeleton, TileGridSkeleton, toast, type MenuEntry } from "@/components/ui";
import { rememberOpened } from "@/client/opened-list";
import { itemHref, itemId, StarredGrid, StarredList, type StarredItem } from "./StarredItems";

type View = "grid" | "list";
type Sort = "starred" | "name" | "modified";

const VIEW_KEY = "drey-view";

function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>("grid");
  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "grid" || v === "list") setView(v);
    } catch {}
  }, []);
  return [
    view,
    (v) => {
      setView(v);
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch {}
    },
  ];
}

const LIST_GRID = "grid grid-cols-[minmax(0,1fr)_200px_110px_130px_40px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_40px]";

function StarredItemsSkeleton({ view, label }: { view: View; label: string | null }) {
  if (view === "list")
    return (
      <TableSkeleton
        label={label}
        grid={LIST_GRID}
        columns={[{ icon: true, lines: 2 }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }]}
      />
    );
  return <TileGridSkeleton label={label} grid="grid-cols-3 gap-1 md:grid-cols-4 md:gap-3 lg:grid-cols-6 lg:gap-4" tile="rounded-xs md:rounded-md" caption={2} />;
}

export function StarredSkeleton() {
  return (
    <LoadingRegion label="Loading starred files">
      <PageHeaderSkeleton description />
      <StarredItemsSkeleton view="grid" label={null} />
    </LoadingRegion>
  );
}

export function StarredPage({ role }: { role: "owner" | "guest" }) {
  const [items, setItems] = useState<StarredItem[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useView();
  const [sort, setSort] = useState<Sort>("starred");
  const itemsRef = useRef<HTMLDivElement>(null);
  const leaving = useRef(new Set<string>());

  const load = () => {
    setLoading(true);
    api<{ items: StarredItem[] }>("/stars").then(
      (r) => (setError(""), setItems(r.items), setLoading(false)),
      (e) => (setError(errorText(e)), setLoading(false)),
    );
  };
  useEffect(load, []);

  const sorted = useMemo(() => {
    const list = [...(items ?? [])];
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    if (sort === "modified") list.sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0));
    if (sort === "starred") list.sort((a, b) => b.starredAt - a.starredAt);
    return list;
  }, [items, sort]);

  const targets = () => [...(itemsRef.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? [])];

  function changeSort(v: Sort) {
    const els = targets();
    if (!els.length || els.length > 200) return setSort(v);
    reflow(els, () => flushSync(() => setSort(v)));
  }

  function changeView(v: View) {
    const el = itemsRef.current;
    if (!el || v === view) return setView(v);
    fadeSwap(el, () => flushSync(() => setView(v)));
  }

  async function restar(item: StarredItem) {
    if (starPending(item.bucket.id, item.key)) return;
    try {
      await setStarred(item.bucket.id, item.key, true);
      leaving.current.delete(itemId(item));
      setItems((cur) => (cur && !cur.some((i) => itemId(i) === itemId(item)) ? [...cur, item] : cur));
      toast.ok(`Starred ${item.name} again`);
    } catch (err) {
      toast.error(`Couldn’t star ${item.name}`, { description: errorText(err), action: { label: "Try again", onClick: () => void restar(item) } });
    }
  }

  async function unstar(item: StarredItem) {
    const id = itemId(item);
    if (leaving.current.has(id) || starPending(item.bucket.id, item.key)) return;
    try {
      await setStarred(item.bucket.id, item.key, false);
    } catch (err) {
      toast.error(`Couldn’t unstar ${item.name}`, { description: errorText(err), action: { label: "Try again", onClick: () => void unstar(item) } });
      return;
    }
    leaving.current.add(id);
    const all = targets();
    const gone = all.filter((el) => el.dataset.flipId === id);
    const drop = () => flushSync(() => setItems((cur) => cur?.filter((i) => itemId(i) !== id) ?? cur));
    if (gone.length) removeRows(gone, all.length > 200 ? [] : all.filter((el) => el.dataset.flipId !== id), drop);
    else drop();
    toast.undo(`Unstarred ${item.name}`, () => void restar(item));
  }

  const unstarRef = useRef<(e: KeyboardEvent) => void>(() => {});
  unstarRef.current = (e) => {
    if (!isStarShortcut(e) || !(document.activeElement instanceof HTMLElement)) return;
    const id = document.activeElement.closest<HTMLElement>("[data-star]")?.dataset.star;
    const item = id ? items?.find((i) => itemId(i) === id) : undefined;
    if (!item) return;
    e.preventDefault();
    void unstar(item);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => unstarRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const noteOpened = rememberOpened("starred", "Starred", () =>
    sorted.filter((i) => i.type === "file").map((i) => ({ bucketId: i.bucket.id, bucketName: i.bucket.name, key: i.key, thumb: !!i.thumb })),
  );

  const menu = (i: StarredItem): MenuEntry[] => [
    { label: "Open", icon: i.type === "folder" ? "folder-open" : "eye", href: itemHref(i) },
    ...(i.parentAccessible ? [{ label: "Show in folder", icon: "folder" as const, href: folderHref(i.bucket.name, i.parent) }] : []),
    "separator",
    { label: "Unstar", icon: "star", shortcut: "S", onSelect: () => unstar(i), waits: true },
  ];

  const home = role === "owner" ? { href: "/library", label: "Go to Library" } : { href: "/shared", label: "Go to Shared with you" };
  const hasItems = !!items?.length;

  return (
    <div>
      <PageHeader
        title="Starred"
        description={
          <>
            <span className="pointer-coarse:hidden">Press S on anything to star it.</span>
            <span className="pointer-fine:hidden">Choose Star from a file’s menu to keep it here.</span>
          </>
        }
        actions={
          hasItems && (
            <>
              <Select size="sm" aria-label="Sort" value={sort} onChange={(e) => changeSort(e.target.value as Sort)}>
                <option value="starred">Recently starred</option>
                <option value="name">Name</option>
                <option value="modified">Last change</option>
              </Select>
              <Segmented
                aria-label="View"
                iconOnly
                value={view}
                onValueChange={changeView}
                options={[
                  { value: "grid", label: "Grid", icon: "grid" },
                  { value: "list", label: "List", icon: "list" },
                ]}
              />
            </>
          )
        }
      />

      {error && (
        <Banner
          tone="bad"
          title="Couldn’t load your starred things"
          className="mb-4"
          action={
            <Button size="sm" type="button" icon="refresh" loading={loading} onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {loading && !items && !error && <StarredItemsSkeleton view={view} label="Loading starred files" />}

      {items && !items.length && (
        <EmptyState
          pose="searching"
          drawKey="starred"
          title="Nothing starred yet"
          description="Star the files and folders you come back to, and they wait for you here. Stars are just for you."
          actions={
            <Button size="sm" icon={role === "owner" ? "files" : "shared"} href={home.href}>
              {home.label}
            </Button>
          }
        />
      )}

      {hasItems && (
        <div ref={itemsRef} className="min-w-0" onClickCapture={noteOpened}>
          {view === "grid" ? <StarredGrid items={sorted} menu={menu} /> : <StarredList items={sorted} menu={menu} />}
        </div>
      )}
    </div>
  );
}
