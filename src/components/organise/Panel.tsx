"use client";

import { useEffect, useRef, useState } from "react";
import type { Failure } from "@/lib/organise/runner";
import { WORDS, confirmText, count, doneNote, plural, seconds } from "@/lib/organise/summary";
import { createReel, reelType, REEL_PIXELS, type Reel, type ReelFile, type ReelInput } from "@/client/organise/reel";
import type { ScenePalette } from "@/client/organise/scene";
import type { View } from "@/client/organise/stage";
import type { Organiser } from "./useOrganiser";

type Act = { label: string; run: () => void };
export type PanelCopy = { title: string; hand?: boolean; text?: string; bar?: number; big?: [string, string][]; list?: Failure[]; note?: string; a1?: Act; a2?: Act };

const LIST_MAX = 40;
const frac = (done: number, total: number) => (total ? Math.min(1, done / total) : 0);

export function panelCopy(o: Organiser, view: View, ui: { reelOn: boolean; openReel: () => void; openConfirm: () => void }): PanelCopy {
  const w = WORDS[o.mode];
  const move = o.mode === "move";
  const undoLabel = move ? "Put everything back" : "Remove the copies";
  const name = o.folderName;
  if (view === "reading") {
    const r = o.reading;
    const cancel = { label: "Cancel", run: o.home };
    if (r.making) return { title: `Making ${count(r.n)} of ${count(r.total)} sample files`, text: "They are saved in this browser's own storage, so the move and the undo are real.", bar: frac(r.n, r.total), a2: cancel };
    return {
      title: r.total ? `Reading ${count(r.n)} of ${count(r.total)}` : "Reading the folder",
      text: o.origin?.kind === "drey" ? "Looking at names, sizes and dates in your storage." : "Looking at names, dates and pictures. Nothing leaves this computer.",
      bar: r.frac,
      a2: cancel,
    };
  }
  if (view === "applying") {
    return {
      title: `${w.doing} ${count(o.work.done)} of ${count(o.work.total)}`,
      text: "Keep this tab open. If a name is taken, the file is saved as “name (1).jpg”, never over the old one.",
      bar: frac(o.work.done, o.work.total),
    };
  }
  if (view === "undoing") {
    return { title: move ? `Putting ${count(o.work.done)} of ${count(o.work.total)} back` : `Removing ${count(o.work.done)} of ${count(o.work.total)} copies`, text: "Keep this tab open.", bar: frac(o.work.done, o.work.total) };
  }
  if (view === "done") {
    const r = o.outcome;
    const left = r?.failed.length ?? 0;
    return {
      title: "All tidy.",
      hand: true,
      big: [
        [count(r?.moved ?? 0), `${r?.moved === 1 ? "file" : "files"} ${w.done}`],
        [count(r?.folders ?? 0), r?.folders === 1 ? "folder" : "folders"],
        [seconds(r?.ms ?? 0), "time taken"],
      ],
      note: doneNote(r?.renamed ?? 0, r?.duplicates ?? 0) + (left ? ` ${plural(left, "file")} ${left === 1 ? "was" : "were"} left where ${left === 1 ? "it was" : "they were"}.` : ""),
      a1: ui.reelOn ? { label: "Make a 9:16 reel", run: ui.openReel } : undefined,
      a2: o.run ? { label: undoLabel, run: ui.openConfirm } : undefined,
    };
  }
  if (view === "undone") {
    const u = o.undone;
    const kept = u?.kept ?? [];
    const again = { label: "Sort it again", run: () => void o.rescan() };
    const other = { label: "Choose another folder", run: o.home };
    const removed = `${plural(u?.foldersRemoved ?? 0, "empty folder")} removed.`;
    if (kept.length) return { title: `${count(u?.back ?? 0)} put back. ${count(kept.length)} could not be.`, text: removed, list: kept, a1: again, a2: other };
    return { title: move ? "Everything is back where it was." : "The copies are gone.", hand: true, text: removed, a1: again, a2: other };
  }
  const t = o.trouble;
  if (t === "access") {
    const state = o.work.kind === "undo" ? "back" : w.done;
    return {
      title: "Access to this folder was switched off",
      text: `${count(o.work.done)} of ${count(o.work.total)} files are ${state}. Nothing is lost; the rest are waiting.`,
      bar: frac(o.work.done, o.work.total),
      a1: { label: "Allow access again", run: () => void o.allow() },
      a2: { label: "Stop here", run: () => void o.stopHere() },
    };
  }
  if (t === "failed") {
    const failed = o.outcome?.failed ?? [];
    const n = failed.length;
    return {
      title: `${count(o.outcome?.moved ?? 0)} ${w.done}. ${count(n)} could not be.`,
      text: n === 1 ? "This one is still where it was." : `These ${count(n)} are still where they were.`,
      list: failed,
      a1: { label: n === 1 ? "Try it again" : `Try these ${count(n)} again`, run: () => void o.retry() },
      a2: { label: n === 1 ? "Leave it" : "Leave them", run: o.leaveFailed },
    };
  }
  if (t === "resume") {
    return {
      title: `This tab closed during the ${o.mode}`,
      text: o.restored ? `We finished putting ${plural(o.restored, "file")} back, so nothing is half-moved.` : "No file had been moved yet, so nothing is half-moved.",
      a1: { label: "Resume", run: () => void o.apply() },
      a2: { label: "Leave it as it was", run: o.leaveAsItWas },
    };
  }
  if (t === "locked") {
    return {
      title: `This tab closed during the ${o.mode}`,
      text: `Some files in “${name}” are part way. Nothing is lost; allow access and they go back where they were.`,
      a1: { label: "Allow access again", run: () => void o.allow() },
      a2: { label: "Not now", run: o.home },
    };
  }
  return {
    title: "This folder is empty",
    text: `There is nothing to sort in “${name}”.`,
    a1: { label: "Choose another folder", run: o.home },
    a2: { label: "Try with sample photos", run: () => void o.sample() },
  };
}

function ReelBox({ input, palette, onClose }: { input: () => ReelInput | null; palette: ScenePalette; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const download = useRef<HTMLButtonElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const reel = useRef<Reel | null>(null);
  const [recording, setRecording] = useState(false);
  const [file, setFile] = useState<ReelFile | null>(null);
  const [can, setCan] = useState(true);

  useEffect(() => {
    setCan(!!reelType());
    download.current?.focus({ preventScroll: true });
    const given = input();
    if (!canvas.current || !given) return;
    const r = createReel(canvas.current, given);
    reel.current = r;
    return () => {
      r.destroy();
      reel.current = null;
    };
    // Built once, from what the stage shows when the reel opens.
  }, []);

  useEffect(() => reel.current?.setPalette(palette), [palette]);
  useEffect(() => {
    if (file) link.current?.click();
  }, [file]);

  const record = async () => {
    if (!reel.current || recording) return;
    setRecording(true);
    const made = await reel.current.record();
    setRecording(false);
    if (made) setFile(made);
  };

  return (
    <div className="so-reel" data-so="reel">
      <canvas ref={canvas} width={REEL_PIXELS.width} height={REEL_PIXELS.height} aria-hidden="true" />
      <div className="so-reel-side">
        <p className="so-ptext" data-so="reel-note">
          {recording ? "Recording one loop, about 7 seconds…" : can ? "Vertical 9:16, about 7 seconds. File names never appear in it." : "Saving the video needs a current Chrome, Edge or Firefox."}
        </p>
        <button ref={download} type="button" className="so-btn" data-so="reel-dl" data-primary="true" disabled={!can || recording} onClick={() => void record()}>
          {recording ? "Recording…" : "Download"}
        </button>
        {file && (
          <a ref={link} className="so-btn" data-so="reel-a" href={file.url} download={file.name}>
            Save the reel
          </a>
        )}
        <button type="button" className="so-btn" data-so="reel-close" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Confirm({ o, onClose }: { o: Organiser; onClose: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => yes.current?.focus({ preventScroll: true }), []);
  return (
    <div className="so-confirm" data-so="confirm">
      <p data-so="confirm-text">{confirmText(o.mode, o.outcome?.moved ?? 0, o.outcome?.foldersMade ?? 0)}</p>
      <div className="so-actions">
        <button ref={yes} type="button" className="so-btn" data-so="undo-yes" onClick={() => void o.undo()}>
          {o.mode === "move" ? "Put everything back" : "Remove the copies"}
        </button>
        <button type="button" className="so-btn" data-so="undo-no" onClick={onClose}>
          Keep it tidy
        </button>
      </div>
    </div>
  );
}

type Props = {
  o: Organiser;
  view: View;
  copy: PanelCopy;
  confirm: boolean;
  reel: boolean;
  signedIn: boolean;
  palette: ScenePalette;
  reelInput: () => ReelInput | null;
  onCloseConfirm: () => void;
  onCloseReel: () => void;
};

export function Panel({ o, view, copy, confirm, reel, signedIn, palette, reelInput, onCloseConfirm, onCloseReel }: Props) {
  const plain = !confirm && !reel;
  const shown = copy.list?.slice(0, LIST_MAX);
  const hidden = (copy.list?.length ?? 0) - (shown?.length ?? 0);
  return (
    <div className="so-panel" data-so="panel">
      <h2 className="so-ptitle" data-so="p-title" data-hand={!!copy.hand}>
        {copy.title}
      </h2>
      {copy.text && (
        <p className="so-ptext" data-so="p-text">
          {copy.text}
        </p>
      )}
      {o.message && (
        <p className="so-msg" role="alert">
          {o.message}
        </p>
      )}
      {copy.bar !== undefined && (
        <div className="so-bar" role="progressbar" aria-label={copy.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(copy.bar * 100)}>
          <span style={{ transform: `scaleX(${copy.bar.toFixed(4)})` }} />
        </div>
      )}
      {copy.big && (
        <div className="so-big" data-so="p-big">
          {copy.big.map(([value, label]) => (
            <div key={label}>
              <b>{value}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}
      {shown && (
        <ul className="so-list" data-so="p-list">
          {shown.map((f, i) => (
            <li key={`${i}-${f.name}`}>
              <b>{f.name}</b>
              <span>{f.reason}</span>
            </li>
          ))}
          {hidden > 0 && (
            <li>
              <span>and {plural(hidden, "more file")}</span>
            </li>
          )}
        </ul>
      )}
      {copy.note && plain && (
        <p className="so-ptext" data-so="p-note">
          {copy.note}
        </p>
      )}
      {plain && (copy.a1 || copy.a2) && (
        <div className="so-actions" data-so="p-actions">
          {copy.a1 && (
            <button type="button" className="so-btn" data-so="p-a1" data-primary="true" onClick={copy.a1.run}>
              {copy.a1.label}
            </button>
          )}
          {copy.a2 && (
            <button type="button" className="so-btn" data-so="p-a2" onClick={copy.a2.run}>
              {copy.a2.label}
            </button>
          )}
        </div>
      )}
      {confirm && <Confirm o={o} onClose={onCloseConfirm} />}
      {reel && <ReelBox input={reelInput} palette={palette} onClose={onCloseReel} />}
      {view === "done" && plain && !signedIn && (
        <div className="so-upsell" data-so="upsell">
          <p>Want this for all your files?</p>
          <a className="so-link" href="/">
            Set up your own drive
          </a>
        </div>
      )}
    </div>
  );
}
