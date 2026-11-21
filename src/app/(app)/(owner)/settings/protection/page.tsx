"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Card, CardHeader, Field, Input, Meter, PageHeader, SkeletonRows, Switch, toast } from "@/components/ui";
import { SettingRow } from "@/components/settings/parts";
import { formatUsd, type BudgetStatus } from "@/components/cost/money";
import { SettingsFrame } from "../SettingsNav";

type Protection = { budgetUsd: number | null; budgetEmail: boolean; budgetHome: boolean; blockUploads: boolean; blockUploadsGb: number; deleteFiles: number; deleteGb: number };
type Data = { protection: Protection; budget: BudgetStatus; mailEnabled: boolean };
type Form = { budget: string; budgetEmail: boolean; budgetHome: boolean; blockUploads: boolean; blockUploadsGb: string; deleteFiles: string; deleteGb: string };

const toForm = (p: Protection): Form => ({
  budget: p.budgetUsd == null ? "" : String(p.budgetUsd),
  budgetEmail: p.budgetEmail,
  budgetHome: p.budgetHome,
  blockUploads: p.blockUploads,
  blockUploadsGb: String(p.blockUploadsGb),
  deleteFiles: String(p.deleteFiles),
  deleteGb: String(p.deleteGb),
});

function check(f: Form): Partial<Record<keyof Form, string>> {
  const out: Partial<Record<keyof Form, string>> = {};
  const n = (v: string) => Number(v.replace(/[$,\s]/g, ""));
  if (f.budget.trim() && !(n(f.budget) >= 0.01)) out.budget = "Enter an amount in dollars, like 25, or leave it empty for no budget.";
  if (!(n(f.blockUploadsGb) >= 0.1 && n(f.blockUploadsGb) <= 5000)) out.blockUploadsGb = "Pick a size between 0.1 GB and 5,000 GB.";
  if (!(Number.isInteger(n(f.deleteFiles)) && n(f.deleteFiles) >= 10)) out.deleteFiles = "Pick a whole number of files, 10 or more.";
  if (!(n(f.deleteGb) >= 0.1)) out.deleteGb = "Pick a size of 0.1 GB or more.";
  return out;
}

export default function ProtectionPage() {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  async function load() {
    setLoadError("");
    try {
      const d = await api<Data>("/protection");
      setData(d);
      setForm(toForm(d.protection));
    } catch (e) {
      setLoadError(errorText(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const errors = form && touched ? check(form) : {};

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setTouched(true);
    if (Object.keys(check(form)).length) return;
    setSaving(true);
    setSaveError("");
    const n = (v: string) => Number(v.replace(/[$,\s]/g, ""));
    try {
      const d = await api<Data>("/protection", {
        method: "PATCH",
        body: {
          budgetUsd: form.budget.trim() ? n(form.budget) : null,
          budgetEmail: form.budgetEmail,
          budgetHome: form.budgetHome,
          blockUploads: form.blockUploads,
          blockUploadsGb: n(form.blockUploadsGb),
          deleteFiles: n(form.deleteFiles),
          deleteGb: n(form.deleteGb),
        },
      });
      setData(d);
      setForm(toForm(d.protection));
      setTouched(false);
      toast.ok("Protection saved");
    } catch (err) {
      setSaveError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const header = <PageHeader title="Protection" description="Keep the Amazon bill where you want it, and stop big deletions made by accident." />;

  if (!data || !form) {
    return (
      <SettingsFrame>
        {header}
        {loadError ? (
          <Banner tone="bad" title="Couldn't load protection settings" action={<Button size="sm" type="button" icon="refresh" onClick={() => void load()}>Try again</Button>}>
            {loadError}
          </Banner>
        ) : (
          <SkeletonRows rows={5} label="Loading protection settings" />
        )}
      </SettingsFrame>
    );
  }

  const b = data.budget;
  const tone = b.level === "over" ? "bad" : b.level === "near" ? "warn" : "ok";

  return (
    <SettingsFrame>
      {header}
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <Card as="section" padding="md">
          <CardHeader title="Monthly budget" description="Drey compares it with the cost estimate for your storage." />
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:items-start">
            <Field label="Budget, US dollars a month" hint="Leave empty for no budget." error={errors.budget} fix={errors.budget && <Button size="sm" variant="ghost" type="button" onClick={() => set("budget", "")}>Clear it</Button>}>
              <Input inputMode="decimal" value={form.budget} onChange={(e) => set("budget", e.target.value)} placeholder="25" />
            </Field>
            {b.budgetUsd ? (
              <div className="min-w-0 sm:pt-6">
                <p className="text-ink tnum">
                  This month ≈ {formatUsd(b.usd)} of {formatUsd(b.budgetUsd)}
                </p>
                <Meter className="mt-2" label="Budget used" legend={false} max={Math.max(b.budgetUsd, b.usd)} segments={[{ value: b.usd, tone, label: "Estimate", display: formatUsd(b.usd) }]} />
                <p className="mt-1.5 text-small text-muted">
                  {b.level === "over" ? "Over budget." : b.level === "near" ? "Past the 80% heads-up. You're close." : "Heads-up at 80%."}{" "}
                  <Link href="/cost">See the cost</Link>
                </p>
              </div>
            ) : (
              <p className="text-small text-muted sm:pt-7">
                The estimate is about {formatUsd(b.usd)} a month. <Link href="/cost">See the cost</Link>
              </p>
            )}
          </div>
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

        <Card as="section" padding="md">
          <CardHeader title="Cost guards" />
          <div className="mt-2">
            <Switch
              className="py-3.5"
              checked={form.blockUploads}
              onCheckedChange={(v) => set("blockUploads", v)}
              label="Pause big uploads over budget"
              description={form.budget.trim() ? "Strict. Big files wait until next month, or until you raise the budget. Smaller files still go up." : "Needs a monthly budget above to do anything."}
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
          <Button type="button" variant="ghost" onClick={() => (setForm(toForm(data.protection)), setTouched(false), setSaveError(""))}>
            Undo changes
          </Button>
          <Button type="submit" variant="primary" icon="check" loading={saving}>
            {saving ? "Saving" : "Save"}
          </Button>
        </div>
      </form>
    </SettingsFrame>
  );
}
