"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDay, formatWhen } from "@/client/format";
import { useCurrency } from "@/client/currency";
import { Banner, Button, Chip, Field, Input, LoadingRegion, Skeleton, StatusMark, toast } from "@/components/ui";
import { ChoiceCards } from "./ChoiceCards";
import { PLACE_NAME, type Place } from "./words";

export type RulePlace = "archive" | "freeze";
export type Rule = { id: number; bucketId: number; prefix: string; name: string; place: RulePlace; days: number; createdAt: number; createdBy: string | null };
export type RuleProgress = { due: { files: number; bytes: number; startsAt: number | null }; later: { files: number; bytes: number; nextAt: number | null }; small?: { files: number } };
type RuleData = { rule: (Rule & RuleProgress) | null; above: Rule[] };

const PRESETS = [30, 90, 180, 365, 730];
const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

export function ruleWords(name: string, place: RulePlace, days: number) {
  return `Files in ${name} move to ${PLACE_NAME[place]} ${days === 365 ? "a year" : days === 730 ? "two years" : plural(days, "day")} after they’re added or last changed.`;
}

export function RuleProgressText({ rule }: { rule: Rule & RuleProgress }) {
  const parts: string[] = [];
  if (rule.due.files) {
    parts.push(
      `${plural(rule.due.files, "file")} (${formatBytes(rule.due.bytes)}) ${rule.due.files === 1 ? "is" : "are"} due now. Your storage starts on them ${rule.due.startsAt ? formatWhen(rule.due.startsAt, { style: "sentence" }) : "within a day"}, and big folders can take a few days.`,
    );
  }
  if (rule.later.files && rule.later.nextAt) parts.push(`${plural(rule.later.files, "more file")} follow as they reach ${plural(rule.days, "day")}; the next on ${formatDay(rule.later.nextAt)}.`);
  if (!parts.length) parts.push("Nothing here is due yet.");
  if (rule.small?.files) parts.push(`${plural(rule.small.files, "file")} under 128 KB ${rule.small.files === 1 ? "stays" : "stay"} in Ready, because storage doesn’t move files that small.`);
  return <p className="text-small text-muted">{parts.join(" ")}</p>;
}

export function RuleView({
  bucketId,
  folderKey,
  name,
  monthly,
  priced,
  minDays,
  setFooter,
  onBack,
  onDone,
}: {
  bucketId: number;
  folderKey: string;
  name: string;
  monthly: Record<Place, number>;
  priced: string;
  minDays: { archive: number; freeze: number };
  setFooter: (node: React.ReactNode) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const { perMonth } = useCurrency();
  const [data, setData] = useState<RuleData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [place, setPlace] = useState<RulePlace>("archive");
  const [days, setDays] = useState("90");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = () => {
    setLoadError("");
    api<RuleData>(`/storage/rule?bucket=${bucketId}&key=${encodeURIComponent(folderKey)}`).then(
      (r) => {
        setData(r);
        if (r.rule) {
          setPlace(r.rule.place);
          setDays(String(r.rule.days));
        }
      },
      (err) => setLoadError(errorText(err)),
    );
  };
  useEffect(load, [bucketId, folderKey]);

  const n = Number(days);
  const daysError = !days.trim() ? "Enter a number of days." : !Number.isInteger(n) || n < 1 || n > 3650 ? "Pick a whole number of days from 1 to 3,650." : "";
  const same = !!data?.rule && data.rule.place === place && data.rule.days === n;

  async function save() {
    if (daysError) return;
    setBusy("save");
    setError("");
    try {
      const r = await api<{ rule: Rule & RuleProgress }>("/storage/rule", { body: { bucket: bucketId, key: folderKey, place, days: n } });
      setData((d) => ({ rule: r.rule, above: d?.above ?? [] }));
      toast.ok(data?.rule ? "Rule changed" : "Rule set", { description: ruleWords(name, place, n) });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("remove");
    setError("");
    try {
      await api("/storage/rule", { method: "DELETE", body: { bucket: bucketId, key: folderKey } });
      setData((d) => ({ rule: null, above: d?.above ?? [] }));
      setConfirmRemove(false);
      toast.ok("Rule removed", { description: "Files already moved stay where they are." });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    setFooter(
      <>
        <Button type="button" icon="arrow-l" onClick={onBack}>
          Back
        </Button>
        {data && (
          <Button type="button" variant="primary" icon="check" loading={busy === "save"} disabled={!!daysError || same || !!busy} onClick={() => void save()}>
            {busy === "save" ? "Saving" : same ? "Rule saved" : data.rule ? "Change rule" : "Set rule"}
          </Button>
        )}
      </>,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, busy, daysError, same, place, n]);

  if (loadError) {
    return (
      <Banner
        tone="bad"
        title="Couldn’t load this folder’s rule"
        action={
          <Button type="button" size="sm" icon="refresh" onClick={load}>
            Try again
          </Button>
        }
      >
        {loadError}
      </Banner>
    );
  }
  if (!data) {
    return (
      <LoadingRegion label="Loading the rule" className="flex flex-col gap-2">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-[72px] w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-md" />
      </LoadingRegion>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {data.rule ? (
        <div className="rounded-lg bg-sunken p-4">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <StatusMark state={data.rule.place} label="" />
            {ruleWords(name, data.rule.place, data.rule.days)}
          </p>
          <div className="mt-1.5">
            <RuleProgressText rule={data.rule} />
          </div>
          {confirmRemove ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 motion-safe:animate-rise-in">
              <span className="min-w-0 flex-1 basis-48 text-small text-ink">Remove the rule? Files already moved stay where they are.</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
                Keep it
              </Button>
              <Button type="button" size="sm" icon="trash" loading={busy === "remove"} onClick={() => void remove()}>
                Remove rule
              </Button>
            </div>
          ) : (
            <Button type="button" size="sm" variant="ghost" icon="close" className="mt-2" onClick={() => setConfirmRemove(true)}>
              Remove this rule
            </Button>
          )}
        </div>
      ) : (
        <p className="text-body text-muted">Your storage moves files for you once they reach an age you pick, so this folder costs less without you remembering to do it.</p>
      )}

      <ChoiceCards<RulePlace>
        label="Move them to"
        value={place}
        onChange={(v) => (setPlace(v), setError(""))}
        options={[
          { value: "archive", title: "Archive", note: "Brings back in minutes to hours", aside: perMonth(monthly.archive), icon: <StatusMark state="archive" label="" /> },
          { value: "freeze", title: "Deep freeze", note: "Brings back in 12 to 48 hours", aside: perMonth(monthly.freeze), icon: <StatusMark state="freeze" label="" /> },
        ]}
      />

      <Field label="After this many days" hint={daysError ? undefined : ruleWords(name, place, n)} error={daysError || undefined}>
        <Input inputMode="numeric" value={days} onChange={(e) => (setDays(e.target.value.replace(/[^\d]/g, "")), setError(""))} end={<span className="text-small text-muted">days</span>} className="max-w-[240px]" />
      </Field>
      <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Common choices">
        {PRESETS.map((d) => (
          <Chip key={d} selected={n === d} onClick={() => setDays(String(d))}>
            {d === 365 ? "1 year" : d === 730 ? "2 years" : `${d} days`}
          </Chip>
        ))}
      </div>

      <p className="text-small text-muted">
        Your storage provider charges for at least {place === "archive" ? minDays.archive : minDays.freeze} days in {PLACE_NAME[place]}. The rule covers files added later too, and the folders inside. Files never come back on their own:
        bring them back when you need them. Costs are estimates from {priced}.
      </p>
      {data.above.length > 0 && (
        <p className="text-small text-muted">
          {data.above.map((r) => `${r.name} also has a rule: ${PLACE_NAME[r.place]} after ${plural(r.days, "day")}.`).join(" ")} Your storage follows whichever moves a file sooner.
        </p>
      )}
      {error && (
        <Banner
          tone="bad"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={() => void (confirmRemove ? remove() : save())}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
    </div>
  );
}
