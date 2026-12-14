"use client";

import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ApiError, api, apiUrl, errorText } from "@/client/api";
import { offerTrayDock } from "@/client/tray-place";
import { Banner, Button, Chip, Icon, InlinePanel, LoadingRegion, Segmented, Skeleton, cn } from "@/components/ui";
import { previewUrl, type Detail } from "./detail";

export type ImageEditorHandle = { replace(): void; reset(): void };
export type ImageSaved = { key: string; replaced: boolean };

type Rect = { x: number; y: number; w: number; h: number };
type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
type Adjust = { brightness: number; contrast: number; warmth: number };
type Info = { etag: string; versioning: boolean; copy: boolean; reason: string | null };

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, warmth: 0 };
const SHAPES = [
  { id: "free", label: "Free", ratio: null },
  { id: "original", label: "Original", ratio: "original" },
  { id: "square", label: "Square", ratio: 1 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "story", label: "Story 9:16", ratio: 9 / 16 },
] as const;
type ShapeId = (typeof SHAPES)[number]["id"];
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<Handle, string> = {
  nw: "left-0 top-0 cursor-nwse-resize",
  n: "left-1/2 top-0 cursor-ns-resize",
  ne: "left-full top-0 cursor-nesw-resize",
  e: "left-full top-1/2 cursor-ew-resize",
  se: "left-full top-full cursor-nwse-resize",
  s: "left-1/2 top-full cursor-ns-resize",
  sw: "left-0 top-full cursor-nesw-resize",
  w: "left-0 top-1/2 cursor-ew-resize",
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function fitShape(rf: number): Rect {
  let w = Math.min(1, rf);
  let h = w / rf;
  if (h > 1) ((h = 1), (w = rf));
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

function resize(start: Rect, handle: Handle, dx: number, dy: number, rf: number | null, minW: number, minH: number): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (handle.includes("w")) left = clamp(left + dx, 0, right - minW);
  if (handle.includes("e")) right = clamp(right + dx, left + minW, 1);
  if (handle.includes("n")) top = clamp(top + dy, 0, bottom - minH);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + minH, 1);
  if (!rf) return { x: left, y: top, w: right - left, h: bottom - top };
  const horizontal = /[ew]/.test(handle);
  const vertical = /[ns]/.test(handle);
  let w = right - left;
  let h = bottom - top;
  if (horizontal && !vertical) h = w / rf;
  else if (vertical && !horizontal) w = h * rf;
  else ((w = Math.max(w, h * rf)), (h = w / rf));
  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  const maxW = handle.includes("e") ? 1 - start.x : handle.includes("w") ? start.x + start.w : 2 * Math.min(cx, 1 - cx);
  const maxH = handle.includes("s") ? 1 - start.y : handle.includes("n") ? start.y + start.h : 2 * Math.min(cy, 1 - cy);
  const scale = Math.min(1, maxW / w, maxH / h);
  w *= scale;
  h *= scale;
  const x = handle.includes("w") ? start.x + start.w - w : handle.includes("e") ? start.x : cx - w / 2;
  const y = handle.includes("n") ? start.y + start.h - h : handle.includes("s") ? start.y : cy - h / 2;
  return { x, y, w, h };
}

function signed(n: number) {
  return n > 0 ? `+${n}` : String(n);
}

function colourMatrix(a: Adjust) {
  const b = 1 + a.brightness / 200;
  const c = 1 + a.contrast / 200;
  const k = a.warmth / 400;
  const gain = b * c;
  const off = 0.5 * (1 - c);
  return [(1 + k) * gain, 0, 0, 0, (1 + k) * off, 0, gain, 0, 0, off, 0, 0, (1 - k) * gain, 0, (1 - k) * off, 0, 0, 0, 1, 0]
    .map((n) => +n.toFixed(4))
    .join(" ");
}

export const ImageEditor = forwardRef<ImageEditorHandle, { d: Detail; onCancel: () => void; onSaved: (r: ImageSaved) => void }>(function ImageEditor(
  { d, onCancel, onSaved },
  ref,
) {
  const filterId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [info, setInfo] = useState<Info | null>(null);
  const [infoError, setInfoError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [imgError, setImgError] = useState(false);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [tab, setTab] = useState<"crop" | "adjust">("crop");
  const [rotate, setRotate] = useState<0 | 90 | 180 | 270>(0);
  const [flipH, setFlipH] = useState(false);
  const [crop, setCrop] = useState<Rect>(FULL);
  const [shape, setShape] = useState<ShapeId>("free");
  const [adjust, setAdjust] = useState<Adjust>(NO_ADJUST);
  const [busy, setBusy] = useState<null | "copy" | "replace">(null);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Rect; handle: Handle | "move" } | null>(null);

  const src = d.previewable ? previewUrl(d) : d.viewUrl!;
  const turned = rotate === 90 || rotate === 270;
  const tw = natural ? (turned ? natural.h : natural.w) : 1;
  const th = natural ? (turned ? natural.w : natural.h) : 1;
  const scale = natural && box.w && box.h ? Math.min(box.w / tw, box.h / th) : 0;
  const dw = tw * scale;
  const dh = th * scale;
  const ratioOf = (id: ShapeId, w = tw, h = th) => {
    const s = SHAPES.find((x) => x.id === id)!;
    if (s.ratio === null) return null;
    return s.ratio === "original" ? 1 : s.ratio * (h / w);
  };
  const rf = ratioOf(shape);
  const changed =
    rotate !== 0 ||
    flipH ||
    crop.x > 0.0005 ||
    crop.y > 0.0005 ||
    crop.w < 0.9995 ||
    crop.h < 0.9995 ||
    adjust.brightness !== 0 ||
    adjust.contrast !== 0 ||
    adjust.warmth !== 0;

  useEffect(() => {
    let live = true;
    setInfoError("");
    api<Info>(`/edit/image?bucket=${d.bucket.id}&key=${encodeURIComponent(d.key)}`).then(
      (r) => live && setInfo(r),
      (e) => live && setInfoError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [d.bucket.id, d.key, attempt]);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!changed) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [changed]);

  const reset = () => {
    setRotate(0);
    setFlipH(false);
    setCrop(FULL);
    setShape("free");
    setAdjust(NO_ADJUST);
    setError(null);
    setConfirmReplace(false);
  };

  useImperativeHandle(ref, () => ({ replace: () => (setError(null), setConfirmReplace(true)), reset }));

  const pickShape = (id: ShapeId) => {
    setShape(id);
    const r = ratioOf(id);
    if (r) setCrop(fitShape(r));
  };

  const turn = () => {
    // Flipping happens after turning, so a flipped picture turns the other way round.
    const next = ((rotate + (flipH ? 270 : 90)) % 360) as 0 | 90 | 180 | 270;
    setRotate(next);
    const r = ratioOf(shape, th, tw);
    setCrop((c) => (r ? fitShape(r) : { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w }));
  };

  const flip = () => {
    setFlipH((f) => !f);
    setCrop((c) => ({ ...c, x: 1 - c.x - c.w }));
  };

  const onDown = (e: React.PointerEvent, handle: Handle | "move") => {
    if (!dw || !dh) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: crop, handle };
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = (e.clientX - g.x) / dw;
    const dy = (e.clientY - g.y) / dh;
    if (g.handle === "move") setCrop({ ...g.start, x: clamp(g.start.x + dx, 0, 1 - g.start.w), y: clamp(g.start.y + dy, 0, 1 - g.start.h) });
    else setCrop(resize(g.start, g.handle, dx, dy, rf, 24 / dw, 24 / dh));
  };
  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = 0.01;
    const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const k = keys[e.key];
    if (!k) return;
    e.preventDefault();
    if (e.shiftKey) setCrop((c) => resize(c, "se", k[0], k[1], rf, 24 / (dw || 1), 24 / (dh || 1)));
    else setCrop((c) => ({ ...c, x: clamp(c.x + k[0], 0, 1 - c.w), y: clamp(c.y + k[1], 0, 1 - c.h) }));
  };

  async function save(mode: "copy" | "replace") {
    setBusy(mode);
    setError(null);
    try {
      const r = await api<{ key: string; replaced: boolean }>("/edit/image", {
        body: { bucket: d.bucket.id, key: d.key, mode, baseEtag: info?.etag, rotate, flipH, crop, adjust },
      });
      onSaved(r);
    } catch (e) {
      setError({ text: errorText(e), conflict: e instanceof ApiError && e.code === "edit_conflict" });
      setConfirmReplace(false);
    } finally {
      setBusy(null);
    }
  }

  const imgStyle: React.CSSProperties = {
    width: turned ? dh : dw,
    height: turned ? dw : dh,
    transform: `translate(-50%, -50%) scaleX(${flipH ? -1 : 1}) rotate(${rotate}deg)`,
    filter: `url(#${filterId})`,
  };

  const rectStyle: React.CSSProperties = { left: crop.x * dw, top: crop.y * dh, width: crop.w * dw, height: crop.h * dh };

  const slider = (key: keyof Adjust, label: string) => (
    <div className="py-2.5">
      <div className="flex items-center">
        <label htmlFor={`${filterId}-${key}`} className="flex-1 text-body text-ink">
          {label}
        </label>
        <span className="text-small text-muted tnum">{signed(adjust[key])}</span>
      </div>
      <input
        id={`${filterId}-${key}`}
        type="range"
        min={-100}
        max={100}
        step={1}
        value={adjust[key]}
        onChange={(e) => setAdjust((a) => ({ ...a, [key]: Number(e.target.value) }))}
        onDoubleClick={() => setAdjust((a) => ({ ...a, [key]: 0 }))}
        className="mt-1 h-11 w-full accent-action enabled:cursor-pointer"
      />
    </div>
  );

  const blocked = info?.reason ?? null;
  const copyAllowed = info?.copy !== false;

  return (
    <div className="flex min-h-0 w-full flex-1 max-md:flex-col">
      <svg aria-hidden="true" className="absolute size-0">
        <filter id={filterId} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={colourMatrix(adjust)} />
        </filter>
      </svg>
      <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-sunken p-8 max-md:h-[52dvh] max-md:flex-none max-md:p-6">
        <div ref={stage} className="relative flex h-full w-full items-center justify-center">
          {imgError ? (
            <p className="max-w-[360px] text-center text-body text-muted" role="alert">
              This picture couldn’t be shown for editing. Download it to edit it in another app.
            </p>
          ) : (
            <div className="relative" style={{ width: dw || undefined, height: dh || undefined }}>
              <div className="absolute inset-0 overflow-hidden rounded-xs">
                <img
                  src={src}
                  alt={`${d.name}, being edited`}
                  draggable={false}
                  onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  onError={() => setImgError(true)}
                  className={cn("absolute top-1/2 left-1/2 max-w-none select-none", !natural && "invisible")}
                  style={imgStyle}
                />
                {natural && tab === "crop" && (
                  <span aria-hidden="true" className="pointer-events-none absolute shadow-[0_0_0_9999px_var(--color-scrim)]" style={rectStyle} />
                )}
              </div>
              {natural && tab === "crop" && (
                <div
                  role="group"
                  tabIndex={0}
                  aria-label="Crop area. Arrow keys move it; Shift and arrow keys change its size."
                  onKeyDown={onKey}
                  onPointerDown={(e) => onDown(e, "move")}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={onUp}
                  className="absolute cursor-move touch-none border-2 border-[#fff] outline-none focus-visible:border-focus"
                  style={rectStyle}
                >
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-[#fff]/60" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-[#fff]/60" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-[#fff]/60" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-[#fff]/60" />
                  {HANDLES.map((h) => (
                    <span
                      key={h}
                      aria-hidden="true"
                      onPointerDown={(e) => onDown(e, h)}
                      onPointerMove={onMove}
                      onPointerUp={onUp}
                      onPointerCancel={onUp}
                      className={cn("absolute grid size-11 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center", HANDLE_POS[h])}
                    >
                      <span
                        className={cn(
                          "block border-2 border-[#fff] bg-[#fff]/20 shadow-sm",
                          h.length === 2 ? "size-4 rounded-[3px]" : h === "e" || h === "w" ? "h-5 w-1.5 rounded-full" : "h-1.5 w-5 rounded-full",
                        )}
                      />
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {!natural && !imgError && (
            <LoadingRegion label="Loading the picture" className="absolute inset-0 flex items-center justify-center">
              <span className="block h-full max-w-full overflow-hidden rounded-xs border border-line" style={{ aspectRatio: d.media?.width && d.media.height ? `${d.media.width} / ${d.media.height}` : "4 / 3" }}>
                <Skeleton className="size-full" />
              </span>
            </LoadingRegion>
          )}
        </div>
      </div>

      <div className="flex w-[320px] shrink-0 flex-col overflow-y-auto border-l border-line bg-surface p-5 max-md:w-full max-md:border-t max-md:border-l-0 max-md:p-4 max-md:pb-[calc(16px+var(--safe-bottom))]">
        <Segmented<"crop" | "adjust">
          aria-label="Edit tools"
          value={tab}
          onValueChange={setTab}
          className="w-full [&>*]:flex-1"
          options={[
            { value: "crop", label: "Crop", icon: "crop" },
            { value: "adjust", label: "Adjust", icon: "wand" },
          ]}
        />

        {tab === "crop" ? (
          <>
            <p className="mt-5 mb-2 text-label tracking-[0.06em] text-muted uppercase">Shape</p>
            <div className="flex flex-wrap gap-2">
              {SHAPES.map((s) => (
                <Chip key={s.id} selected={shape === s.id} onClick={() => pickShape(s.id)}>
                  {s.label}
                </Chip>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" type="button" icon="rotate" onClick={turn}>
                Rotate
              </Button>
              <Button size="sm" type="button" aria-pressed={flipH} onClick={flip}>
                Flip
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-5 mb-1 text-label tracking-[0.06em] text-muted uppercase">Light</p>
            {slider("brightness", "Brightness")}
            {slider("contrast", "Contrast")}
            {slider("warmth", "Warmth")}
          </>
        )}

        <div className="mt-auto pt-6">
          {infoError && (
            <Banner
              tone="bad"
              className="mb-3"
              action={
                <Button size="sm" type="button" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </Button>
              }
            >
              {infoError}
            </Banner>
          )}
          {blocked && (
            <Banner tone="warn" className="mb-3">
              {blocked}
            </Banner>
          )}
          {error && (
            <Banner
              tone={error.conflict ? "warn" : "bad"}
              title={error.conflict ? "The picture changed somewhere else" : "Couldn’t save"}
              className="mb-3"
              onDismiss={() => setError(null)}
            >
              {error.conflict ? "Someone saved a newer version after you opened it. Your edit can still be saved as a copy." : error.text}
            </Banner>
          )}
          {confirmReplace && info && (
            <InlinePanel
              title="Replace the original?"
              description={
                info.versioning
                  ? "The current picture stays in its history, so you can bring it back."
                  : "History is off for this storage, so the current picture can’t be brought back."
              }
              onClose={() => setConfirmReplace(false)}
              className="mb-3"
              footer={
                <>
                  <Button size="sm" type="button" onClick={() => setConfirmReplace(false)}>
                    Keep it
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant={info.versioning ? "default" : "danger"}
                    loading={busy === "replace"}
                    disabled={!changed || !!blocked || !!busy}
                    onClick={() => void save("replace")}
                  >
                    {busy === "replace" ? "Replacing" : "Replace original"}
                  </Button>
                </>
              }
            >
              {!changed && <p className="mt-2 text-small text-muted">Make a change first.</p>}
            </InlinePanel>
          )}
          <div className="flex gap-2 max-md:flex-col-reverse">
            <Button type="button" onClick={onCancel} disabled={!!busy} className="max-md:w-full">
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              icon={copyAllowed ? "copy" : "refresh"}
              loading={busy === "copy"}
              disabled={!changed || !info || !!blocked || !!busy || !natural}
              onClick={() => (copyAllowed ? void save("copy") : (setError(null), setConfirmReplace(true)))}
              className="flex-1 max-md:w-full"
            >
              {copyAllowed ? (busy === "copy" ? "Saving a copy" : "Save as a copy") : "Replace original"}
            </Button>
          </div>
          <p className="mt-2.5 flex items-start gap-1.5 text-caption text-muted">
            <Icon name="info" size={16} className="shrink-0" />
            {!copyAllowed
              ? "You can change this picture but not add files beside it, so edits replace the original."
              : changed
                ? "Your original stays untouched. Replace it from More options."
                : "Crop, turn or adjust the light, then save a copy."}
          </p>
          <div ref={offerTrayDock} />
        </div>
      </div>
    </div>
  );
});
