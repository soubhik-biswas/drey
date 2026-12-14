"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { greeting, momentOf, type GreetingMoment } from "@/client/greeting";
import { riseIn } from "@/client/motion";
import { Banner, Button, EmptyState, IconButton, InlinePanel, LoadingRegion, Mascot, Menu, Skeleton, SkeletonLines, Switch, cn, toast } from "@/components/ui";
import { CoverStrip } from "./CoverStrip";
import { QuickActions } from "./QuickActions";
import { ContinueTile, MemoryTile, PinnedTile, StartTile, StorageTile, SuggestionTile, TileIcon } from "./HomeTiles";
import { homeRows, shownPieces } from "./layout";
import { TILE_INFO, type GridTileId, type HomeData, type Layout, type Opened, type Suggestion, type TileId } from "./types";

const GRID = "grid grid-flow-row-dense grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr]";

const TILE_SHAPES = ["h-56", "h-56", "h-56 lg:row-span-2 lg:h-[29rem]", "h-52", "h-52"];

function HomeTilesSkeleton({ label }: { label: string | null }) {
  return (
    <LoadingRegion label={label} className={GRID}>
      {TILE_SHAPES.map((shape, i) => (
        <div key={i} className={cn("rounded-lg border border-line bg-surface p-5 max-sm:p-4", shape)}>
          <Skeleton className="mb-4 h-4 w-32" />
          <SkeletonLines lines={i === 2 ? 2 : 3} offset={i} />
        </div>
      ))}
    </LoadingRegion>
  );
}

// The route's loading screen, drawn in the shape of the greeting, quick actions and tiles.
export function HomeSkeleton() {
  return (
    <LoadingRegion label="Loading Home" className="page-wide">
      <div className="mb-5 flex h-10 items-center md:mb-6 lg:h-[50px]">
        <Skeleton className="h-8 w-80 max-w-full lg:h-10" />
      </div>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] md:mb-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex min-h-16 items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
            <Skeleton className="size-9 shrink-0 rounded-[9px]" />
            <SkeletonLines lines={2} offset={i} className="flex-1" />
          </div>
        ))}
      </div>
      <HomeTilesSkeleton label={null} />
    </LoadingRegion>
  );
}

function Customise({
  tiles,
  layout,
  saving,
  error,
  onChange,
  onReset,
  onRetry,
  onClose,
}: {
  tiles: TileId[];
  layout: Layout;
  saving: boolean;
  error: string;
  onChange: (next: Layout) => void;
  onReset: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const order = layout.order.filter((t) => tiles.includes(t));
  const list = useRef<HTMLOListElement>(null);
  const move = (id: TileId, by: -1 | 1) => {
    const at = order.indexOf(id);
    const to = at + by;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    [next[at], next[to]] = [next[to], next[at]];
    onChange({ ...layout, order: next });
    // At the top or bottom the pressed button turns off, so keep focus on the row's other arrow.
    if (to === 0 || to === order.length - 1)
      requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(`[data-move="${id}:${by === -1 ? "down" : "up"}"]`)?.focus());
  };
  const toggle = (id: TileId, on: boolean) => onChange({ ...layout, hidden: on ? layout.hidden.filter((t) => t !== id) : [...layout.hidden, id] });

  return (
    <InlinePanel
      className="mb-5"
      title="Customise Home"
      description="Choose what shows on Home and in what order. It’s saved to your account, so Home looks the same on every device."
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto self-center text-small text-muted" aria-live="polite">
            {saving ? "Saving…" : error ? "" : layout.custom ? "Saved" : "Showing the standard layout"}
          </span>
          <Button type="button" variant="ghost" icon="undo" onClick={onReset} disabled={!layout.custom || saving}>
            Reset
          </Button>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <ol ref={list} aria-label="What shows on Home" className="grid">
        {order.map((id, n) => {
          const shown = !layout.hidden.includes(id);
          const info = TILE_INFO[id];
          return (
            <li key={id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
              <TileIcon id={id} />
              <span className="min-w-0 flex-1">
                <span className={cn("block font-semibold ellipsis", shown ? "text-ink" : "text-muted")}>{info.label}</span>
                <span className="block text-small text-muted max-sm:hidden">{info.description}</span>
              </span>
              <Switch checked={shown} onCheckedChange={(on) => toggle(id, on)} aria-label={`Show ${info.label}`} />
              <span className="flex shrink-0 items-center">
                <IconButton
                  icon="chev-d"
                  className="rotate-180"
                  label={`Move ${info.label} up`}
                  variant="ghost"
                  dense
                  data-move={`${id}:up`}
                  disabled={n === 0}
                  onClick={() => move(id, -1)}
                />
                <IconButton
                  icon="chev-d"
                  data-move={`${id}:down`}
                  label={`Move ${info.label} down`}
                  variant="ghost"
                  dense
                  disabled={n === order.length - 1}
                  onClick={() => move(id, 1)}
                />
              </span>
            </li>
          );
        })}
      </ol>
      {error && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={onRetry}>
              Try again
            </Button>
          }
        >
          Couldn’t save your Home layout. {error}
        </Banner>
      )}
    </InlinePanel>
  );
}

export function HomePage({ firstName, moment, initial, opens }: { firstName: string; moment: GreetingMoment; initial?: HomeData; opens?: Opened[] }) {
  const [hello, setHello] = useState(() => greeting(moment));
  const [data, setData] = useState<HomeData | null>(initial ?? null);
  const [error, setError] = useState("");
  const [customising, setCustomising] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [pending, setPending] = useState<Layout | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const arrived = useRef(!!initial);
  const saveSeq = useRef(0);

  useEffect(() => {
    setHello(greeting(momentOf(new Date())));
  }, []);

  const load = useCallback(() => {
    setError("");
    api<HomeData>("/home").then(setData, (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (!initial) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useLayoutEffect(() => {
    if (!data || arrived.current || !body.current) return;
    arrived.current = true;
    const t = riseIn(body.current.querySelectorAll("[data-home-grid] > *"), { stagger: 0.04 });
    return () => void t?.progress(1).kill();
  }, [data]);

  const save = useCallback(async (next: Layout, previous: Layout) => {
    const seq = ++saveSeq.current;
    setSaving(true);
    setSaveError("");
    setPending(next);
    try {
      const r = await api<{ layout: Layout }>("/home/layout", { method: "PUT", body: { order: next.order, hidden: next.hidden } });
      if (seq !== saveSeq.current) return;
      setData((d) => (d ? { ...d, layout: r.layout } : d));
      setPending(null);
    } catch (err) {
      if (seq !== saveSeq.current) return;
      setSaveError(errorText(err));
      setData((d) => (d ? { ...d, layout: previous } : d));
    } finally {
      if (seq === saveSeq.current) setSaving(false);
    }
  }, []);

  const change = (next: Layout) => {
    if (!data) return;
    const previous = data.layout;
    setData({ ...data, layout: { ...next, custom: true } });
    void save({ ...next, custom: true }, previous);
  };

  const reset = async () => {
    if (!data) return;
    const seq = ++saveSeq.current;
    setSaving(true);
    setSaveError("");
    setPending(null);
    try {
      const r = await api<{ layout: Layout }>("/home/layout", { method: "DELETE" });
      if (seq === saveSeq.current) setData((d) => (d ? { ...d, layout: r.layout } : d));
    } catch (err) {
      if (seq === saveSeq.current) setSaveError(errorText(err));
    } finally {
      if (seq === saveSeq.current) setSaving(false);
    }
  };

  const retrySave = () => {
    if (data && pending) change(pending);
  };

  const setSuggestion = (s: Suggestion | null) => setData((d) => (d ? { ...d, suggestion: s } : d));

  const hideStart = async () => {
    try {
      await api("/home/getting-started/hide", { method: "POST" });
      setData((d) => (d ? { ...d, started: null } : d));
    } catch (err) {
      toast.error("Couldn’t hide the list", { description: errorText(err) });
    }
  };

  // While the getting-started list shows, tiles with nothing in them stay out of the way.
  const starting = !!data?.started;
  const tile = (id: GridTileId) => {
    if (!data) return null;
    if (id === "continue") return <ContinueTile key={id} initial={opens} />;
    if (id === "pinned") return <PinnedTile key={id} quiet={starting} />;
    if (id === "memory") return <MemoryTile key={id} quiet={starting} />;
    if (id === "suggestion") return starting && !data.suggestion ? null : <SuggestionTile key={id} suggestion={data.suggestion} onChange={setSuggestion} />;
    return <StorageTile key={id} storage={data.storage} />;
  };

  const shown = data ? shownPieces(data) : [];
  const rows = data ? homeRows(shown, !!data.started) : [];
  const firstGrid = rows.findIndex((r) => "tiles" in r);

  return (
    <div className="page-wide">
      <div className="mb-5 flex items-center gap-4 md:mb-6">
        <h1 className="min-w-0 flex-1 font-hand text-[34px] leading-[40px] font-bold text-ink lg:text-[44px] lg:leading-[50px]">
          {hello.before}
          <span className="marker">{firstName}</span>
          {hello.after}
        </h1>
        <Mascot pose="hello" size={72} className="max-md:hidden" />
        <Menu
          align="end"
          trigger={<IconButton icon="more" label="More options for Home" variant="ghost" />}
          items={[{ label: "Customise Home", icon: "settings", onSelect: () => setCustomising(true), disabled: !data }]}
        />
      </div>

      {customising && data && (
        <Customise
          tiles={data.tiles}
          layout={data.layout}
          saving={saving}
          error={saveError}
          onChange={change}
          onReset={reset}
          onRetry={retrySave}
          onClose={() => setCustomising(false)}
        />
      )}

      {error && !data && (
        <Banner
          tone="bad"
          title="Couldn’t load Home"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!data && !error && <HomeTilesSkeleton label="Loading Home" />}

      {data && !rows.length && (
        <EmptyState
          pose="sleeping"
          drawKey="home-empty"
          title="Your Home is empty"
          description="Everything here is hidden. Turn some of it back on to see your recent files, pinned items and memories."
          actions={
            <Button type="button" icon="settings" onClick={() => setCustomising(true)}>
              Customise Home
            </Button>
          }
        />
      )}

      {data && rows.length > 0 && (
        <div ref={body}>
          {rows.map((row, n) => {
            if ("wide" in row) return row.wide === "actions" ? <QuickActions key="actions" canShare={!!data.can?.share} /> : data.cover && <CoverStrip key="cover" cover={data.cover} />;
            return (
              <div key={n === firstGrid ? "grid" : `grid-${n}`} data-home-grid className={cn(GRID, n < rows.length - 1 && "mb-4")}>
                {n === firstGrid && data.started && <StartTile steps={data.started} onHide={hideStart} />}
                {row.tiles.map(tile)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
