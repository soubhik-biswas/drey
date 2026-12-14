"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatBytes, formatDay } from "@/client/format";
import { useCurrency } from "@/client/currency";
import { Banner, Button, FileIcon, LoadingRegion, Menu, Sheet, Skeleton, StatusMark, fileKind, toast } from "@/components/ui";
import { ChoiceCards } from "./ChoiceCards";
import { FrostLines } from "./FrostLines";
import { RuleView, type Rule } from "./RuleView";
import { noSavingWords, nothingToSave, startingPlace } from "./store-choice";
import { PLACE_NAME, type Place, type Speed } from "./words";

type Summary = {
  key: string;
  name: string;
  folder: boolean;
  files: number;
  bytes: number;
  lastModified: number | null;
  current: Place | "other" | null;
  by: Record<Place | "other", { files: number; bytes: number }>;
  monthly: Record<Place, number>;
  pricedAs?: string;
  estimatedFrom?: Record<Place, string | null>;
  minDays: { archive: number; freeze: number };
  speeds: { archive: Speed[]; freeze: Speed[] };
  locked: number;
  rule?: Rule | null;
};

type Result = { changed: number; skipped: { already: number; needsBringBack: number; locked: number }; place: Place };

const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

function pricedWords(s: Summary | null): string {
  if (!s?.pricedAs) return "your storage provider’s prices";
  const from = s.estimatedFrom;
  const places = from ? (["ready", "archive", "freeze"] as const).filter((p) => from[p]) : [];
  if (!from || !places.length) return `your storage provider’s ${s.pricedAs} prices`;
  if (places.length === 3 && places.every((p) => from[p] === from.ready)) return `your storage provider’s prices estimated from ${from.ready}`;
  return `your storage provider’s ${s.pricedAs} prices (${places.map((p) => `${PLACE_NAME[p]} estimated from ${from[p]}`).join(", ")})`;
}

export function StorageSheet({
  bucketId,
  itemKey,
  onClose,
  onDone,
  onBringBack,
  initialView = "move",
}: {
  bucketId: number;
  itemKey: string;
  onClose: () => void;
  onDone: () => void;
  onBringBack?: () => void;
  initialView?: "move" | "rule";
}) {
  const { perMonth } = useCurrency();
  const [s, setS] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState("");
  const [choice, setChoice] = useState<Place>("archive");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [view, setView] = useState<"move" | "rule">(itemKey.endsWith("/") ? initialView : "move");
  const [ruleFooter, setRuleFooter] = useState<React.ReactNode>(null);

  const load = () => {
    setLoadError("");
    api<Summary>(`/storage/summary?bucket=${bucketId}&key=${encodeURIComponent(itemKey)}`).then(
      (r) => {
        setS(r);
        setChoice(startingPlace(r.monthly, r.current));
      },
      (err) => setLoadError(errorText(err)),
    );
  };

  useEffect(load, [bucketId, itemKey]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<Result>("/storage/change", { body: { bucket: bucketId, key: itemKey, to: choice } });
      const left = [
        r.skipped.needsBringBack ? `${plural(r.skipped.needsBringBack, "file")} need bringing back first` : "",
        r.skipped.locked ? `${plural(r.skipped.locked, "locked file")} stayed put` : "",
      ].filter(Boolean);
      const where = choice === "ready" ? "ready to open" : `in ${PLACE_NAME[choice]}`;
      toast.ok(r.changed ? `${plural(r.changed, "file")} now ${where}` : `Everything was already ${where}`, left.length ? { description: left.join(". ") + "." } : undefined);
      onDone();
      onClose();
    } catch (err) {
      setError({ message: errorText(err), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      setBusy(false);
    }
  }

  const archivedInside = s ? s.by.archive.files + s.by.freeze.files : 0;
  const unchanged = !!s && !s.folder && s.current === choice;
  const action = choice === "ready" ? "Keep ready" : `Move to ${PLACE_NAME[choice]}`;
  const facts = s
    ? [formatBytes(s.bytes), s.folder ? plural(s.files, "file") : null, s.lastModified ? `last changed ${formatDay(s.lastModified)}` : null].filter(Boolean).join(" · ")
    : undefined;
  const priced = pricedWords(s);
  const kept = !!s && s.current !== null && s.current !== "ready" && s.current !== "other";
  const noSaving = !!s && nothingToSave(s.monthly, s.current);

  const note =
    choice === "ready"
      ? archivedInside
        ? `Files open straight away. ${plural(archivedInside, "file")} in Archive or Deep freeze must be brought back before they can move here.`
        : "Files open straight away. This is the most expensive way to keep them."
      : choice === "archive"
        ? `Files keep their names and folders and stay in search. Opening one means bringing it back first, which takes from a few minutes to 12 hours. Your storage provider charges for at least ${s?.minDays.archive ?? 90} days in Archive, even if you move it sooner.`
        : `Files keep their names and folders and stay in search. Bringing one back takes 12 to 48 hours. Your storage provider charges for at least ${s?.minDays.freeze ?? 180} days in Deep freeze, even if you move it sooner.`;

  const moveFooter = (
    <>
      <Button type="button" onClick={onClose}>
        Cancel
      </Button>
      <Button type="button" variant="primary" loading={busy} disabled={!s || unchanged} onClick={submit}>
        {unchanged ? `Already ${choice === "ready" ? "ready" : `in ${PLACE_NAME[choice]}`}` : busy ? "Moving" : action}
      </Button>
    </>
  );

  const inRule = view === "rule" && !!s?.folder;

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={s ? (inRule ? `A rule for ${s.name}` : kept && !s.folder ? `Change where ${s.name} is kept` : `Store ${s.name} for less`) : "Store for less"}
      description={facts}
      footer={inRule ? ruleFooter : moveFooter}
    >
      {loadError ? (
        <Banner
          tone="bad"
          title="Couldn’t work out the cost"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !s ? (
        <LoadingRegion label="Working out the cost" className="flex flex-col gap-2">
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
        </LoadingRegion>
      ) : inRule ? (
        <RuleView
          bucketId={bucketId}
          folderKey={s.key}
          name={s.name}
          monthly={s.monthly}
          priced={priced}
          minDays={s.minDays}
          setFooter={setRuleFooter}
          onBack={() => setView("move")}
          onDone={onDone}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="relative inline-flex shrink-0">
              <FileIcon kind={s.folder ? "folder" : fileKind(s.name)} />
              {choice === "freeze" && <FrostLines state="frozen" size={40} className="absolute -inset-0.5" />}
            </span>
            <span className="min-w-0 flex-1 text-small text-muted">
              {choice === "freeze" ? "Deep freeze is the cheapest place, and the slowest to open." : choice === "archive" ? "Archive costs less and opens after a short wait." : "Ready storage opens straight away."}
            </span>
          </div>
          {noSaving && <Banner tone="info">{noSavingWords(perMonth(s.monthly.ready), s.minDays)}</Banner>}
          <ChoiceCards<Place>
            label="Where to keep it"
            value={choice}
            onChange={(v) => (setChoice(v), setError(null))}
            options={[
              { value: "ready", title: "Keep ready", note: "Opens instantly", aside: perMonth(s.monthly.ready), icon: <FileIcon kind={s.folder ? "folder" : "file"} size="sm" /> },
              { value: "archive", title: "Archive", note: "Brings back in minutes to hours", aside: perMonth(s.monthly.archive), icon: <StatusMark state="archive" label="" /> },
              { value: "freeze", title: "Deep freeze", note: "Takes about 12 hours to bring back", aside: perMonth(s.monthly.freeze), icon: <StatusMark state="freeze" label="" /> },
            ]}
          />
          <p className="text-small text-muted">{note}</p>
          {s.locked > 0 && (
            <p className="text-small text-muted">
              {s.folder ? `${plural(s.locked, "locked file")} will stay where ${s.locked === 1 ? "it is" : "they are"}.` : "This file is locked, so it can’t move until the lock ends."}
            </p>
          )}
          {s.folder && s.rule && (
            <p className="text-small text-muted">
              This folder has a rule: files move to {PLACE_NAME[s.rule.place]} {plural(s.rule.days, "day")} after they’re added or changed.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-muted">Costs are estimates from {priced}.</p>
            {s.folder && (
              <Menu
                trigger={
                  <Button type="button" variant="ghost" size="sm" icon="more">
                    More options
                  </Button>
                }
                align="end"
                items={[{ label: s.rule ? "Change the rule for this folder" : "Set a rule for this folder", icon: "clock", onSelect: () => setView("rule") }]}
              />
            )}
          </div>
          {error && (
            <Banner
              tone="bad"
              action={
                error.code === "needs_bring_back" && onBringBack ? (
                  <Button type="button" size="sm" icon="restore" onClick={onBringBack}>
                    Bring it back
                  </Button>
                ) : (
                  <Button type="button" size="sm" icon="refresh" onClick={submit}>
                    Try again
                  </Button>
                )
              }
            >
              {error.message}
            </Banner>
          )}
        </div>
      )}
    </Sheet>
  );
}
