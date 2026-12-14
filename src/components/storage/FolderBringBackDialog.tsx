"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { useCurrency } from "@/client/currency";
import { Banner, Button, Dialog, Field, FileIcon, Icon, LoadingRegion, Select, Skeleton, StatusMark, toast } from "@/components/ui";
import { ChoiceCards } from "./ChoiceCards";
import { costCheckOf, type CostCheck } from "./BringBackDialog";
import { readyWords, waitWords, type Tier } from "./words";

type Option = { tier: Tier; hours: number; cost: number; freezeCost: number; readyBy: number };
type Plan = {
  key: string;
  name: string;
  files: number;
  archive: { files: number; bytes: number };
  freeze: { files: number; bytes: number };
  restoring: number;
  options: Option[];
  askOverUsd: number | null;
  tooMany: boolean;
  maxFiles: number;
};

const DAYS = [1, 3, 7, 14, 30];
const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

export function FolderBringBackDialog({ bucketId, folderKey, onClose, onDone }: { bucketId: number; folderKey: string; onClose: () => void; onDone: () => void }) {
  const { money } = useCurrency();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tier, setTier] = useState<Tier>("Standard");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [costCheck, setCostCheck] = useState<CostCheck | null>(null);

  const load = () => {
    setLoadError("");
    api<Plan>(`/storage/bring-back/plan?bucket=${bucketId}&key=${encodeURIComponent(folderKey)}`).then(setPlan, (err) => setLoadError(errorText(err)));
  };
  useEffect(load, [bucketId, folderKey]);

  const waiting = plan ? plan.archive.files + plan.freeze.files : 0;
  const canSubmit = !!plan && waiting > 0 && !plan.tooMany;
  const chosen = plan?.options.find((o) => o.tier === tier);

  async function submit(confirmCost = false) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ requested: number; already: number; readyBy: number | null }>("/storage/bring-back", { body: { bucket: bucketId, key: folderKey, tier, days, confirmCost } });
      const already = r.already ? ` ${plural(r.already, "file")} ${r.already === 1 ? "was" : "were"} already on the way.` : "";
      toast.ok(r.requested ? `${plural(r.requested, "file")} on the way back` : "Everything here is already on its way back", {
        description: `${r.readyBy ? `All ready by ${readyWords(r.readyBy)}.` : ""}${already}`.trim() || undefined,
      });
      onDone();
      onClose();
    } catch (err) {
      const check = costCheckOf(err);
      if (check) setCostCheck(check);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const facts = plan
    ? [
        plan.archive.files ? `${plural(plan.archive.files, "file")} in Archive, ${formatBytes(plan.archive.bytes)}` : "",
        plan.freeze.files ? `${plural(plan.freeze.files, "file")} in Deep freeze, ${formatBytes(plan.freeze.bytes)}` : "",
      ].filter(Boolean)
    : [];

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Bring back the whole folder"
      description={plan ? "A copy of each file comes out for as long as you pick, then it goes back." : undefined}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            {canSubmit ? "Cancel" : "Close"}
          </Button>
          {canSubmit && (
            <Button type="button" variant="primary" icon="restore" loading={busy} onClick={() => void submit(!!costCheck)}>
              {busy ? "Asking your storage" : costCheck ? `Bring back for about ${money(costCheck.usd)}` : `Bring back ${plural(waiting, "file")}`}
            </Button>
          )}
        </>
      }
    >
      {loadError ? (
        <Banner
          tone="bad"
          title="Couldn’t check this folder"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !plan ? (
        <LoadingRegion label="Checking the folder" className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <FileIcon kind="folder" />
            <span className="min-w-0 flex-1">
              <span className="block ellipsis font-semibold text-ink" title={plan.name}>
                {plan.name}
              </span>
              <span className="block text-small text-muted tnum">{plural(plan.files, "file")} in all</span>
            </span>
          </div>
          {waiting > 0 && (
            <ul className="flex flex-col gap-1.5" aria-label="What comes back">
              {plan.archive.files > 0 && (
                <li className="flex items-center gap-2 text-small text-ink tnum">
                  <StatusMark state="archive" />
                  {facts[0]}
                </li>
              )}
              {plan.freeze.files > 0 && (
                <li className="flex items-center gap-2 text-small text-ink tnum">
                  <StatusMark state="freeze" />
                  {facts[facts.length - 1]}
                </li>
              )}
            </ul>
          )}

          {plan.tooMany ? (
            <Banner tone="warn" title="Too many files for one go">
              This folder has more than {plan.maxFiles.toLocaleString("en-GB")} files. Open it and bring back the folders inside one at a time.
            </Banner>
          ) : waiting === 0 ? (
            <Banner tone="ok" title={plan.restoring ? "Already on its way back" : "Ready to open"}>
              {plan.restoring ? `${plural(plan.restoring, "file")} ${plan.restoring === 1 ? "is" : "are"} coming back. Each one shows its time in the folder.` : "Nothing in this folder is in Archive or Deep freeze."}
            </Banner>
          ) : (
            <>
              <ChoiceCards<Tier>
                label="How fast"
                value={tier}
                onChange={(t) => (setTier(t), setCostCheck(null))}
                options={plan.options.map((o) => ({
                  value: o.tier,
                  title: waitWords(o.hours),
                  note: `All ready by ${readyWords(o.readyBy)}${o.tier === "Expedited" && plan.freeze.files ? " · Deep freeze files still take about 12 hours" : ""}${o.tier === "Bulk" ? " · cheapest if you’re not in a hurry" : ""}`,
                  aside: o.cost > 0 ? `≈ ${money(o.cost)}` : "No charge",
                  icon: <Icon name={o.hours < 1 ? "sparkle" : o.tier === "Bulk" ? "hourglass" : "clock"} size={22} className="text-muted" />,
                }))}
              />
              <Field label="Keep the copies out for" hint={`After ${days} ${days === 1 ? "day" : "days"} the copies go away and the files stay where they are. Your storage provider charges normal storage for each copy while it’s out.`}>
                <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} block>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d} {d === 1 ? "day" : "days"}
                    </option>
                  ))}
                </Select>
              </Field>
              {plan.restoring > 0 && <p className="text-small text-muted">{plural(plan.restoring, "file")} here {plan.restoring === 1 ? "is" : "are"} already on the way and won’t be asked for twice.</p>}
              {chosen && plan.askOverUsd !== null && chosen.freezeCost > plan.askOverUsd && !costCheck && (
                <p className="text-small text-muted">The Deep freeze part costs more than the {money(plan.askOverUsd)} you asked Drey to check, so it asks once more first.</p>
              )}
              <p className="text-caption text-muted">Costs are estimates from your storage provider’s list prices.</p>
            </>
          )}
          {costCheck && (
            <Banner tone="warn" title={`About ${money(costCheck.usd)} to bring back from Deep freeze`}>
              That’s more than the {money(costCheck.limitUsd)} you asked Drey to check first. Pick a slower speed to pay less, or bring it back anyway.
            </Banner>
          )}
          {error && (
            <Banner
              tone="bad"
              action={
                <Button type="button" size="sm" icon="refresh" onClick={() => void submit(!!costCheck)}>
                  Try again
                </Button>
              }
            >
              {error}
            </Banner>
          )}
        </div>
      )}
    </Dialog>
  );
}
