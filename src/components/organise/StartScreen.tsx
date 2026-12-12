"use client";

import { useEffect, useState } from "react";
import { Banner, Button, Checkbox, Icon, Mascot, Progress, cn } from "@/components/ui";
import { formatWhen } from "@/client/format";
import type { RunRecord } from "@/lib/organise/runner";
import type { Busy } from "./useOrganiser";
import { plural } from "./labels";

type Props = {
  busy: Busy;
  preparing: boolean;
  error: string | null;
  resume: RunRecord | null;
  recursive: boolean;
  onRecursive: (v: boolean) => void;
  onChoose: () => void;
  onDemo: () => void;
  onDrop: (dt: DataTransfer) => void;
  onContinue: (mode: "apply" | "undo") => void;
  onDismiss: () => void;
  onClearError: () => void;
};

const STEPS = [
  { icon: "folder-open", title: "Choose a folder", text: "Downloads, Desktop, a camera dump. It's read right here in the browser." },
  { icon: "eye", title: "See the plan", text: "Every file's new home, with counts, before anything moves." },
  { icon: "undo", title: "Apply, or put it all back", text: "Nothing is deleted or replaced. Undo works even after a reload." },
] as const;

export function StartScreen({ busy, preparing, error, resume, recursive, onRecursive, onChoose, onDemo, onDrop, onContinue, onDismiss, onClearError }: Props) {
  const [over, setOver] = useState(false);
  const [canPick, setCanPick] = useState(true);
  useEffect(() => setCanPick(typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function"), []);

  return (
    <div className="mx-auto max-w-[1040px] py-6 md:py-12">
      {resume && (
        <Banner
          tone={resume.state === "applied" ? "info" : "warn"}
          className="mb-8"
          title={resume.state === "applied" ? `You organised “${resume.source.name}” ${formatWhen(resume.finished ?? resume.created, { style: "sentence" }).toLowerCase()}` : `A run on “${resume.source.name}” stopped part way`}
          onDismiss={resume.state === "applied" ? onDismiss : undefined}
          action={
            <>
              {resume.state === "applying" && (
                <Button size="sm" onClick={() => onContinue("apply")}>
                  Finish it
                </Button>
              )}
              {resume.state === "undoing" && (
                <Button size="sm" onClick={() => onContinue("undo")}>
                  Finish putting back
                </Button>
              )}
              <Button size="sm" icon="undo" onClick={() => onContinue("undo")}>
                Put everything back
              </Button>
            </>
          }
        >
          {resume.state === "applied"
            ? `${plural(resume.total, "file")} were organised. You can still put every one back where it was.`
            : `${plural(resume.total, "file")} were planned${resume.stopped ? `. ${resume.stopped}` : ""}. Finish the run, or put back what was already done.`}
        </Banner>
      )}

      <div className="grid items-center gap-10 md:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-marker/60 px-2.5 py-1 text-caption font-semibold text-brass-text">
            <Icon name="shield-check" size={14} />
            Nothing leaves this computer
          </p>
          <h1 className="text-display text-balance max-sm:text-[36px] max-sm:leading-[42px]">Tidy any folder in seconds.</h1>
          <p className="mt-4 max-w-[46ch] text-body-lg text-muted">
            Pick a folder, choose how it should be sorted, and watch every file find its place. Nothing moves until you say so, and one click puts it all back.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" icon="folder-open" onClick={onChoose} disabled={preparing}>
              {canPick ? "Choose a folder" : "Choose a folder to preview"}
            </Button>
            <Button size="lg" icon="sparkle" onClick={onDemo} loading={preparing} disabled={preparing}>
              Try with sample files
            </Button>
          </div>
          <Checkbox className="mt-4" checked={recursive} onCheckedChange={onRecursive} label="Include files in subfolders" />
          {!canPick && (
            <p className="mt-3 max-w-[52ch] text-small text-muted">
              This browser can show the plan but can&apos;t move files. To organise for real, open this page in Chrome or Edge on a computer.
            </p>
          )}
          {preparing && busy && <Progress className="mt-5 max-w-sm" value={busy.total ? (busy.done / busy.total) * 100 : null} label={busy.label} />}
          {error && (
            <Banner tone="bad" className="mt-5" title="That didn't work" onDismiss={onClearError}>
              {error}
            </Banner>
          )}
        </div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onDrop(e.dataTransfer);
          }}
          className={cn(
            "grid min-h-[280px] place-items-center rounded-xl border-2 border-dashed p-6 text-center transition-colors duration-(--duration-base) ease-drey",
            over ? "border-action bg-selected" : "border-line-strong bg-surface",
          )}
        >
          <div>
            <Mascot pose={over ? "carrying" : "building"} size={112} className="mx-auto" />
            <p className="hand mt-3 text-hand">{over ? "Let go, I've got it" : "Or drop a folder here"}</p>
            <p className="mt-1 text-small text-muted">Works with photos, videos, documents, installers, anything.</p>
          </div>
        </div>
      </div>

      <ol className="mt-14 grid gap-4 sm:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-lg border border-line bg-surface p-4">
            <p className="flex items-center gap-2 text-body font-semibold">
              <span className="grid size-6 place-items-center rounded-full bg-selected text-caption text-link">{i + 1}</span>
              {s.title}
            </p>
            <p className="mt-1.5 text-small text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-small text-muted">
        Drey reads file names, sizes and photo details on this device only. No file, name or rule is sent anywhere.{" "}
        <a className="text-link underline-offset-2 hover:underline" href="/organise/privacy">
          How Smart Organise keeps your files private
        </a>
      </p>
    </div>
  );
}
