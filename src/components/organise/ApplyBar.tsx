"use client";

import { Button, Progress, Switch } from "@/components/ui";
import type { Plan } from "@/lib/organise/types";
import type { Busy, Origin, Phase } from "./useOrganiser";
import { plural, verbFor } from "./labels";

type Props = {
  phase: Phase;
  origin: Origin;
  plan: Plan;
  busy: Busy;
  copyInstead: boolean;
  onCopyInstead: (v: boolean) => void;
  onApply: () => void;
  onStop: () => void;
  reading: boolean;
};

export function ApplyBar({ phase, origin, plan, busy, copyInstead, onCopyInstead, onApply, onStop, reading }: Props) {
  const working = phase === "applying" || phase === "undoing";
  const { verb, doing } = verbFor(plan.ops);
  const count = plan.ops.length;
  const folders = plan.folders.length;
  const fresh = plan.folders.filter((f) => f.isNew).length;
  const where = origin.kind === "drey" ? origin.name || "this folder" : origin.name;

  const notes: string[] = [];
  if (plan.clashes) notes.push(`${plural(plan.clashes, "file gets", "files get")} a number added, like photo (1).jpg, because the name is taken.`);
  if (plan.blocked.length) notes.push(`${plural(plan.blocked.length, "file")} can't move: ${plan.blocked[0].reason}`);
  if (plan.ops.some((o) => o.kind === "tag") && origin.kind !== "drey") notes.push("Tags are listed here but only saved in Drey storage.");

  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-line bg-surface/95 px-4 pt-3 pb-[calc(12px+var(--safe-bottom,0px))] backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
      {working ? (
        <div className="flex flex-wrap items-center gap-3" aria-live="polite">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-body font-semibold">
              {busy?.label ?? (phase === "applying" ? doing : "Putting files back")}
              {busy && busy.total > 0 && (
                <span className="ml-2 font-normal text-muted tabular-nums">
                  {busy.done.toLocaleString("en-GB")} of {plural(busy.total, "file")}
                </span>
              )}
            </p>
            <Progress className="mt-2" value={busy && busy.total ? (busy.done / busy.total) * 100 : null} label={busy?.label ?? "Working"} />
          </div>
          <Button variant="default" icon="pause" onClick={onStop}>
            Stop
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Switch checked={copyInstead} onCheckedChange={onCopyInstead} label="Copy instead, keep originals" disabled={origin.kind === "readonly"} />
          <div className="min-w-0 flex-1 basis-72 text-small text-muted">
            {origin.kind === "readonly" ? (
              <p>
                <span className="font-semibold text-ink">Preview only in this browser.</span> To change the folder, open this page in Chrome or Edge.
              </p>
            ) : count ? (
              <>
                <p>
                  {folders ? <>Into {plural(folders, "folder")} inside <span className="font-semibold text-ink">{where}</span>{fresh === folders ? ", all new" : fresh ? `, ${fresh} of them new` : ""}. </> : null}
                  Nothing is deleted or replaced. You can undo.
                  {origin.kind === "demo" && " These are sample files that live only in this tab."}
                </p>
                {notes.map((n) => (
                  <p key={n}>{n}</p>
                ))}
              </>
            ) : (
              <p>Nothing to do yet: no file matches the rules, or everything is already in place.</p>
            )}
          </div>
          <Button variant="primary" size="lg" onClick={onApply} disabled={!count || reading || origin.kind === "readonly"} loading={reading}>
            {reading ? "Reading files" : count ? `${verb} ${plural(count, "file")}` : "Nothing to do"}
          </Button>
        </div>
      )}
    </div>
  );
}
