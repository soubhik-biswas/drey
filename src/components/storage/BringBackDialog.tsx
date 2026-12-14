"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { useCurrency } from "@/client/currency";
import { Banner, Button, Checkbox, Dialog, Field, FileIcon, Icon, LoadingRegion, Select, Skeleton, StatusMark, fileKind, toast } from "@/components/ui";
import { ChoiceCards } from "./ChoiceCards";
import { placeLabel, readyWords, waitWords, type RestoreStatus, type Tier } from "./words";

export type CostCheck = { usd: number; limitUsd: number };

export function costCheckOf(err: unknown): CostCheck | null {
  if (!(err instanceof ApiError) || err.code !== "confirm_cost") return null;
  return { usd: Number(err.data?.usd ?? 0), limitUsd: Number(err.data?.limitUsd ?? 0) };
}

const DAYS = [1, 3, 7, 14, 30];

export function BringBackDialog({
  bucketId,
  fileKey,
  where,
  onClose,
  onDone,
}: {
  bucketId: number;
  fileKey: string;
  where?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [s, setS] = useState<RestoreStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tier, setTier] = useState<Tier>("Standard");
  const [days, setDays] = useState(7);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [costCheck, setCostCheck] = useState<CostCheck | null>(null);
  const { money } = useCurrency();

  const load = () => {
    setLoadError("");
    api<RestoreStatus>(`/storage/restore?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`).then(
      (r) => {
        setS(r);
        if (r.speeds.length && !r.speeds.some((x) => x.tier === "Standard")) setTier(r.speeds[0].tier);
      },
      (err) => setLoadError(errorText(err)),
    );
  };

  useEffect(load, [bucketId, fileKey]);

  async function submit(confirmCost = false) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ requested: number; already: number; readyBy: number | null }>("/storage/bring-back", { body: { bucket: bucketId, key: fileKey, tier, days, confirmCost } });
      const reminded = notify && s?.canNotify ? await api("/storage/notify", { body: { bucket: bucketId, key: fileKey } }).then(() => true, () => false) : true;
      toast.ok(r.readyBy ? `On its way back. Ready by ${readyWords(r.readyBy)}` : "It’s already on its way back");
      if (!reminded) toast.error("Couldn’t set the email reminder", { description: "Use Notify me on the file to try again." });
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

  const place = s ? placeLabel(s.place) : "";
  const waiting = s?.state === "restoring";
  const canSubmit = s?.state === "archived" && s.speeds.length > 0;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Bring back"
      description={s ? `A copy comes out of ${place} for as long as you pick, then it goes back.` : undefined}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            {canSubmit ? "Cancel" : "Close"}
          </Button>
          {canSubmit && (
            <Button type="button" variant="primary" icon="restore" loading={busy} onClick={() => void submit(!!costCheck)}>
              {busy ? "Asking your storage" : costCheck ? `Bring back for about ${money(costCheck.usd)}` : "Bring back"}
            </Button>
          )}
        </>
      }
    >
      {loadError ? (
        <Banner
          tone="bad"
          title="Couldn’t check this file"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !s ? (
        <LoadingRegion label="Checking the file" className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <FileIcon kind={fileKind(s.name)} />
            <span className="min-w-0 flex-1">
              <span className="block ellipsis font-semibold text-ink" title={s.name}>
                {s.name}
              </span>
              <span className="block text-small text-muted">{[where, formatBytes(s.size), `in ${place}`].filter(Boolean).join(" · ")}</span>
            </span>
            {(s.place === "archive" || s.place === "freeze") && <StatusMark state={s.place} />}
          </div>

          {waiting ? (
            <Banner tone="info" icon="hourglass" title="Already on its way back">
              {s.readyBy ? `Ready by ${readyWords(s.readyBy)}.` : "Your storage is making a copy. Check back in a few hours."}
            </Banner>
          ) : s.state === "restored" ? (
            <Banner tone="ok" title="It’s back">
              {s.expiresAt ? `You can open it until ${readyWords(s.expiresAt)}.` : "You can open it now."}
            </Banner>
          ) : s.state === "none" ? (
            <Banner tone="ok" title="Ready to open">
              This file isn’t in Archive or Deep freeze.
            </Banner>
          ) : (
            <>
              <ChoiceCards<Tier>
                label="How fast"
                value={tier}
                onChange={(t) => (setTier(t), setCostCheck(null))}
                options={s.speeds.map((sp) => ({
                  value: sp.tier,
                  title: waitWords(sp.hours),
                  note: `Ready by ${readyWords(sp.readyBy)} · ${sp.cost > 0 ? `about ${money(sp.cost)}` : "no extra charge"}${sp.tier === "Bulk" ? " · cheapest if you’re not in a hurry" : ""}`,
                  icon: <Icon name={sp.hours < 1 ? "sparkle" : sp.tier === "Bulk" ? "hourglass" : "clock"} size={22} className="text-muted" />,
                }))}
              />
              <Field label="Keep the copy out for" hint={`After ${days} ${days === 1 ? "day" : "days"} the copy goes away and the file stays in ${place}. Your storage provider charges normal storage for the copy while it’s out.`}>
                <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} block>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d} {d === 1 ? "day" : "days"}
                    </option>
                  ))}
                </Select>
              </Field>
              {s.canNotify && <Checkbox checked={notify} onCheckedChange={setNotify} label="Email me when it’s ready" />}
            </>
          )}
          {costCheck && (
            <Banner tone="warn" title={`About ${money(costCheck.usd)} to bring back`}>
              That’s more than the {money(costCheck.limitUsd)} you asked Drey to check first. Pick a slower speed to pay less, or bring it back anyway. The limit is in Settings › Protection.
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
