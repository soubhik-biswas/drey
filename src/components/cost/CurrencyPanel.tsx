"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDay } from "@/client/format";
import { formatMoney, setDisplayCurrency, useCurrency, type CurrencyOption, type DisplayCurrency } from "@/client/currency";
import { Banner, Button, Field, InlinePanel, Input, Select, toast } from "@/components/ui";

export function rateWords(c: DisplayCurrency): string {
  if (c.code === "USD") return "Shown in US dollars, the currency your storage provider bills in.";
  const one = formatMoney(1, c);
  return `1 US dollar = ${one}${c.rateAt ? `, the rate you set on ${formatDay(c.rateAt)}` : ""}. Your storage provider bills in US dollars, so your bank's rate may differ.`;
}

export function CurrencyPanel({ onClose }: { onClose: () => void }) {
  const { currency, currencies } = useCurrency();
  const [code, setCode] = useState(currency.code);
  const [rate, setRate] = useState(currency.code === "USD" ? "" : String(currency.rate));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const n = Number(rate.replace(/[,\s]/g, ""));
  const needsRate = code !== "USD";
  const rateError = needsRate && touched && !(n > 0 && n <= 1_000_000) ? "Enter how much one US dollar is worth, for example 84.20." : "";
  const preview: DisplayCurrency | null = needsRate && n > 0 ? { code, name: "", rate: n, rateAt: null } : null;
  const list: CurrencyOption[] = currencies.length ? currencies : [{ code: currency.code, name: currency.name }];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (needsRate && !(n > 0 && n <= 1_000_000)) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ currency: DisplayCurrency; currencies: CurrencyOption[] }>("/currency", { method: "PATCH", body: needsRate ? { code, rate: n } : { code } });
      setDisplayCurrency(r.currency, r.currencies);
      toast.ok(r.currency.code === "USD" ? "Showing costs in US dollars" : `Showing costs in ${r.currency.name} (${r.currency.code})`);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate>
      <InlinePanel
        title="Change currency"
        description="Drey doesn't look rates up anywhere. You set the rate, and every cost uses it."
        icon="coin"
        onClose={onClose}
        footer={
          <>
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" icon="check" loading={busy}>
              {busy ? "Saving" : "Use this currency"}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Show costs in">
            <Select block value={code} onChange={(e) => (setCode(e.target.value), setError(""))}>
              {list.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </Select>
          </Field>
          {needsRate && (
            <Field
              label={`${code} for one US dollar`}
              hint={rateError ? undefined : preview ? `$10.00 shows as ${formatMoney(10, preview)}.` : "From your bank or a rate you trust."}
              error={rateError || undefined}
            >
              <Input inputMode="decimal" autoComplete="off" value={rate} onChange={(e) => setRate(e.target.value)} onBlur={() => setTouched(true)} placeholder="84.20" />
            </Field>
          )}
        </div>
        <p className="mt-3 text-small text-muted">{rateWords(currency)}</p>
        {error && (
          <Banner tone="bad" className="mt-3" action={<Button size="sm" type="submit" loading={busy}>Try again</Button>}>
            {error}
          </Banner>
        )}
      </InlinePanel>
    </form>
  );
}
