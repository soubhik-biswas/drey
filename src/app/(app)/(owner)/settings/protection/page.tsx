"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatWhen } from "@/client/format";
import { useScrollToHash } from "@/client/hash";
import { setDisplayCurrency, useCurrency, type DisplayCurrency } from "@/client/currency";
import { Banner, Button, Card, CardHeader, Field, IconButton, Input, Menu, Meter, PageHeader, Switch, toast } from "@/components/ui";
import { ProtectionSkeleton } from "./loading";
import { SettingRow } from "@/components/settings/parts";
import { type BudgetStatus } from "@/components/cost/money";
import { CurrencyPanel, rateWords } from "@/components/cost/CurrencyPanel";
import { pausedSub, pausedSummary, type PausedDeleteItem } from "@/components/cost/PausedDelete";

type Protection = {
  budgetUsd: number | null;
  budgetEmail: boolean;
  budgetHome: boolean;
  blockUploads: boolean;
  blockUploadsGb: number;
  deleteFiles: number;
  deleteGb: number;
  pauseLinkDownloads: boolean;
  pauseLinkGb: number;
  askFreeze: boolean;
  askFreezeUsd: number;
  guestUploads: boolean;
  guestUploadsGb: number;
  pauseGuestDeletes: boolean;
  guestDeleteFiles: number;
};
type Data = { protection: Protection; budget: BudgetStatus; mailEnabled: boolean; currency: DisplayCurrency };
type Form = {
  budget: string;
  budgetEmail: boolean;
  budgetHome: boolean;
  blockUploads: boolean;
  blockUploadsGb: string;
  deleteFiles: string;
  deleteGb: string;
  pauseLinkDownloads: boolean;
  pauseLinkGb: string;
  askFreeze: boolean;
  askFreeze_: string;
  guestUploads: boolean;
  guestUploadsGb: string;
  pauseGuestDeletes: boolean;
  guestDeleteFiles: string;
};

const round2 = (n: number) => String(Math.round(n * 100) / 100);
const num = (v: string) => Number(v.replace(/[^\d.]/g, ""));

const toForm = (p: Protection, c: DisplayCurrency): Form => ({
  budget: p.budgetUsd == null ? "" : round2(p.budgetUsd * c.rate),
  budgetEmail: p.budgetEmail,
  budgetHome: p.budgetHome,
  blockUploads: p.blockUploads,
  blockUploadsGb: String(p.blockUploadsGb),
  deleteFiles: String(p.deleteFiles),
  deleteGb: String(p.deleteGb),
  pauseLinkDownloads: p.pauseLinkDownloads,
  pauseLinkGb: String(p.pauseLinkGb),
  askFreeze: p.askFreeze,
  askFreeze_: round2(p.askFreezeUsd * c.rate),
  guestUploads: p.guestUploads,
  guestUploadsGb: String(p.guestUploadsGb),
  pauseGuestDeletes: p.pauseGuestDeletes,
  guestDeleteFiles: String(p.guestDeleteFiles),
});

function check(f: Form, unit: string): Partial<Record<keyof Form, string>> {
  const out: Partial<Record<keyof Form, string>> = {};
  if (f.budget.trim() && !(num(f.budget) > 0)) out.budget = `Enter an amount in ${unit}, or leave it empty for no budget.`;
  if (!(num(f.blockUploadsGb) >= 0.1 && num(f.blockUploadsGb) <= 5000)) out.blockUploadsGb = "Pick a size between 0.1 GB and 5,000 GB.";
  if (!(Number.isInteger(num(f.deleteFiles)) && num(f.deleteFiles) >= 10)) out.deleteFiles = "Pick a whole number of files, 10 or more.";
  if (!(num(f.deleteGb) >= 0.1)) out.deleteGb = "Pick a size of 0.1 GB or more.";
  if (!(num(f.pauseLinkGb) >= 0.1 && num(f.pauseLinkGb) <= 5000)) out.pauseLinkGb = "Pick a size between 0.1 GB and 5,000 GB.";
  if (!(num(f.askFreeze_) > 0)) out.askFreeze_ = `Enter an amount in ${unit}.`;
  if (!(num(f.guestUploadsGb) >= 0.1)) out.guestUploadsGb = "Pick a size of 0.1 GB or more.";
  if (!(Number.isInteger(num(f.guestDeleteFiles)) && num(f.guestDeleteFiles) >= 10)) out.guestDeleteFiles = "Pick a whole number of files, 10 or more.";
  return out;
}

function Waiting({ items }: { items: PausedDeleteItem[] }) {
  if (!items.length) return null;
  return (
    <Card as="section" padding="md" id="waiting">
      <CardHeader
        title="Waiting for your OK"
        description="Big deletions by guests and links that Drey paused. With version history on, the first files go to Recently deleted straight away; the rest wait until you choose."
      />
      <ul className="mt-2">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line py-3 first:border-t-0">
            <span className="min-w-0 flex-1 basis-60">
              <span className="block font-semibold text-ink">{pausedSummary(i)}</span>
              <span className="block text-small text-muted">
                {pausedSub(i) ? `${pausedSub(i)} ` : ""}Asked {formatWhen(i.createdAt, { style: "sentence" })}
              </span>
            </span>
            <Button size="sm" icon="pause-shield" href={`/paused/${i.id}`}>
              Decide
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function ProtectionPage() {
  const { money, currency } = useCurrency();
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [waiting, setWaiting] = useState<PausedDeleteItem[]>([]);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  useScrollToHash(!!data && !!form);

  const [retrying, setRetrying] = useState(false);

  async function load() {
    try {
      const [d, w] = await Promise.all([api<Data>("/protection"), api<{ items: PausedDeleteItem[] }>("/paused-deletes?open=1")]);
      setLoadError("");
      setDisplayCurrency(d.currency);
      setData(d);
      setForm(toForm(d.protection, d.currency));
      setWaiting(w.items);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!data) return;
    const fresh = toForm(data.protection, currency);
    setForm((f) => (f ? { ...f, budget: fresh.budget, askFreeze_: fresh.askFreeze_ } : f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency]);

  const unit = currency.code === "USD" ? "US dollars" : `${currency.name} (${currency.code})`;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const errors = form && touched ? check(form, unit) : {};

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setTouched(true);
    if (Object.keys(check(form, unit)).length) return;
    setSaving(true);
    setSaveError("");
    try {
      const d = await api<Data>("/protection", {
        method: "PATCH",
        body: {
          budgetUsd: form.budget.trim() ? num(form.budget) / currency.rate : null,
          budgetEmail: form.budgetEmail,
          budgetHome: form.budgetHome,
          blockUploads: form.blockUploads,
          blockUploadsGb: num(form.blockUploadsGb),
          deleteFiles: num(form.deleteFiles),
          deleteGb: num(form.deleteGb),
          pauseLinkDownloads: form.pauseLinkDownloads,
          pauseLinkGb: num(form.pauseLinkGb),
          askFreeze: form.askFreeze,
          askFreezeUsd: num(form.askFreeze_) / currency.rate,
          guestUploads: form.guestUploads,
          guestUploadsGb: num(form.guestUploadsGb),
          pauseGuestDeletes: form.pauseGuestDeletes,
          guestDeleteFiles: num(form.guestDeleteFiles),
        },
      });
      setData(d);
      setForm(toForm(d.protection, d.currency));
      setTouched(false);
      toast.ok("Protection saved");
    } catch (err) {
      setSaveError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const header = (
    <PageHeader
      title="Budget and cost guards"
      description="Keep the storage bill where you want it, and stop big deletions made by accident."
      actions={
        <Menu
          trigger={<IconButton icon="more" label="More options" variant="outline" />}
          align="end"
          items={[
            { label: "Change currency", icon: "coin", onSelect: () => setCurrencyOpen(true) },
            { label: "See the cost", icon: "coin", href: "/cost" },
          ]}
        />
      }
    />
  );

  if (!data || !form) {
    return (
      <>
        {header}
        {loadError ? (
          <Banner tone="bad" title="Couldn't load protection settings" action={<Button size="sm" type="button" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void load().finally(() => setRetrying(false)))}>Try again</Button>}>
            {loadError}
          </Banner>
        ) : (
          <ProtectionSkeleton label="Loading protection settings" />
        )}
      </>
    );
  }

  const b = data.budget;
  const tone = b.level === "over" ? "bad" : b.level === "near" ? "warn" : "ok";
  const hasBudget = !!form.budget.trim();
  const unitEnd = <span className="text-small text-muted">{currency.code}</span>;

  return (
    <>
      {header}
      {currencyOpen && (
        <div className="mb-4">
          <CurrencyPanel onClose={() => setCurrencyOpen(false)} />
        </div>
      )}
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <Waiting items={waiting} />

        <Card as="section" padding="md">
          <CardHeader title="Monthly budget" description="Drey compares it with the cost estimate for your storage." />
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:items-start">
            <Field
              label={currency.code === "USD" ? "Budget, US dollars a month" : `Budget a month, in ${currency.name}`}
              hint="Leave empty for no budget."
              error={errors.budget}
              fix={errors.budget && <Button size="sm" variant="ghost" type="button" onClick={() => set("budget", "")}>Clear it</Button>}
            >
              <Input inputMode="decimal" value={form.budget} onChange={(e) => set("budget", e.target.value)} placeholder={currency.code === "USD" ? "25" : String(Math.round(25 * currency.rate))} end={unitEnd} />
            </Field>
            {b.budgetUsd ? (
              <div className="min-w-0 sm:pt-6">
                <p className="text-ink tnum">
                  This month ≈ {money(b.usd)} of {money(b.budgetUsd)}
                </p>
                <Meter className="mt-2" label="Budget used" legend={false} max={Math.max(b.budgetUsd, b.usd)} segments={[{ value: b.usd, tone, label: "Estimate", display: money(b.usd) }]} />
                <p className="mt-1.5 text-small text-muted">
                  {b.level === "over" ? "Over budget." : b.level === "near" ? "Past the 80% heads-up. You're close." : "Heads-up at 80%."} <Link href="/cost">See the cost</Link>
                </p>
              </div>
            ) : (
              <p className="text-small text-muted sm:pt-7">
                The estimate is about {money(b.usd)} a month. <Link href="/cost">See the cost</Link>
              </p>
            )}
          </div>
          {currency.code !== "USD" && <p className="mt-2 text-small text-muted">{rateWords(currency)}</p>}
          <div className="mt-4 border-t border-line">
            <Switch
              className="py-3.5"
              checked={form.budgetEmail}
              onCheckedChange={(v) => set("budgetEmail", v)}
              label="Email me at 80% and 100%"
              description={data.mailEnabled ? "Once a month for each step. It's also noted in Activity." : "Email isn't set up yet, so this shows in Activity only. Set it up in General › Email."}
            />
            <Switch
              className="border-t border-line py-3.5"
              checked={form.budgetHome}
              onCheckedChange={(v) => set("budgetHome", v)}
              label="Show it on Home"
              description="A banner at the top of your library when you're close or over."
            />
          </div>
        </Card>

        <Card as="section" padding="md" id="guards">
          <CardHeader title="Cost guards" />
          <div className="mt-2">
            <Switch
              className="py-3.5"
              checked={form.pauseLinkDownloads}
              onCheckedChange={(v) => set("pauseLinkDownloads", v)}
              label="Pause big link downloads over budget"
              description={
                hasBudget
                  ? `Links stop sending files over ${form.pauseLinkGb || "1"} GB until next month. People still see what's shared.`
                  : "Needs a monthly budget above to do anything."
              }
            />
            {form.pauseLinkDownloads && (
              <div className="border-t border-line py-3.5 motion-safe:animate-rise-in">
                <Field label="Count a download as big from" error={errors.pauseLinkGb} className="max-w-[240px]">
                  <Input inputMode="decimal" value={form.pauseLinkGb} onChange={(e) => set("pauseLinkGb", e.target.value)} end={<span className="text-small text-muted">GB</span>} />
                </Field>
              </div>
            )}
            <Switch
              className="border-t border-line py-3.5"
              checked={form.askFreeze}
              onCheckedChange={(v) => set("askFreeze", v)}
              label="Ask before bringing back from Deep freeze"
              description={`Bringing files back that costs over ${money(num(form.askFreeze_) / currency.rate || 0)} needs your OK first.`}
            />
            {form.askFreeze && (
              <div className="border-t border-line py-3.5 motion-safe:animate-rise-in">
                <Field label="Ask when it costs more than" error={errors.askFreeze_} className="max-w-[240px]">
                  <Input inputMode="decimal" value={form.askFreeze_} onChange={(e) => set("askFreeze_", e.target.value)} end={unitEnd} />
                </Field>
              </div>
            )}
            <Switch
              className="border-t border-line py-3.5"
              checked={form.blockUploads}
              onCheckedChange={(v) => set("blockUploads", v)}
              label="Pause big uploads over budget"
              description={hasBudget ? "Strict. Big files wait until next month, or until you raise the budget. Smaller files still go up." : "Needs a monthly budget above to do anything."}
            />
            {form.blockUploads && (
              <div className="border-t border-line py-3.5 motion-safe:animate-rise-in">
                <Field label="Count an upload as big from" error={errors.blockUploadsGb} className="max-w-[240px]">
                  <Input inputMode="decimal" value={form.blockUploadsGb} onChange={(e) => set("blockUploadsGb", e.target.value)} end={<span className="text-small text-muted">GB</span>} />
                </Field>
              </div>
            )}
          </div>
        </Card>

        <Card as="section" padding="md" id="guests">
          <CardHeader title="Guests" description="Limits for people you share with and for links that let people add files." />
          <div className="mt-2">
            <Switch
              className="py-3.5"
              checked={form.guestUploads}
              onCheckedChange={(v) => set("guestUploads", v)}
              label="Limit what guests can upload"
              description={`Each guest or link can add up to ${form.guestUploadsGb || "50"} GB a month. Past that, uploads stop and you get a notification.`}
            />
            {form.guestUploads && (
              <div className="border-t border-line py-3.5 motion-safe:animate-rise-in">
                <Field label="Each month, up to" error={errors.guestUploadsGb} className="max-w-[240px]">
                  <Input inputMode="decimal" value={form.guestUploadsGb} onChange={(e) => set("guestUploadsGb", e.target.value)} end={<span className="text-small text-muted">GB</span>} />
                </Field>
              </div>
            )}
            <Switch
              className="border-t border-line py-3.5"
              checked={form.pauseGuestDeletes}
              onCheckedChange={(v) => set("pauseGuestDeletes", v)}
              label="Pause big deletions by guests for my OK"
              description={`A guest or a link deleting more than ${form.guestDeleteFiles || "200"} files at once waits for you. Nothing is deleted until you choose.`}
            />
            {form.pauseGuestDeletes && (
              <div className="border-t border-line py-3.5 motion-safe:animate-rise-in">
                <Field label="More than this many files" error={errors.guestDeleteFiles} className="max-w-[240px]">
                  <Input inputMode="numeric" value={form.guestDeleteFiles} onChange={(e) => set("guestDeleteFiles", e.target.value)} end={<span className="text-small text-muted">files</span>} />
                </Field>
              </div>
            )}
          </div>
        </Card>

        <Card as="section" padding="md">
          <CardHeader title="Big deletions" description="Deleting more than this at once asks the person to type a short confirmation first. Drey checks it on the server too." />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="More than this many files" error={errors.deleteFiles}>
              <Input inputMode="numeric" value={form.deleteFiles} onChange={(e) => set("deleteFiles", e.target.value)} end={<span className="text-small text-muted">files</span>} />
            </Field>
            <Field label="Or more than this much" error={errors.deleteGb}>
              <Input inputMode="decimal" value={form.deleteGb} onChange={(e) => set("deleteGb", e.target.value)} end={<span className="text-small text-muted">GB</span>} />
            </Field>
          </div>
          <SettingRow className="mt-4 border-t" title="Who it covers" description="You, guests with Editor access and access tokens. Nothing is deleted until the confirmation matches." />
        </Card>

        {saveError && (
          <Banner tone="bad" title="Couldn't save" action={<Button size="sm" type="submit" loading={saving}>Try again</Button>}>
            {saveError}
          </Banner>
        )}
        <div className="flex justify-end gap-3 max-sm:flex-col-reverse">
          <Button type="button" variant="ghost" onClick={() => (setForm(toForm(data.protection, currency)), setTouched(false), setSaveError(""))}>
            Undo changes
          </Button>
          <Button type="submit" variant="primary" icon="check" loading={saving}>
            {saving ? "Saving" : "Save"}
          </Button>
        </div>
      </form>
    </>
  );
}
