"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

export type DisplayCurrency = { code: string; name: string; rate: number; rateAt: number | null };
export type CurrencyOption = { code: string; name: string };

const USD: DisplayCurrency = { code: "USD", name: "US dollar", rate: 1, rateAt: null };

let current: DisplayCurrency = USD;
let options: CurrencyOption[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function setDisplayCurrency(c: DisplayCurrency, list?: CurrencyOption[]) {
  current = c;
  if (list) options = list;
  emit();
}

export function loadCurrency(force = false) {
  if (loading && !force) return loading;
  loading = api<{ currency: DisplayCurrency; currencies: CurrencyOption[] }>("/currency").then(
    (r) => setDisplayCurrency(r.currency, r.currencies),
    () => {
      loading = null;
    },
  );
  return loading;
}

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

const formatters = new Map<string, Intl.NumberFormat>();

const localeOf = (code: string) => (code === "INR" ? "en-IN" : "en-GB");

// The short sign ($, ¥, ₹) unless it would be a bare $ for a currency other than the US dollar.
function display(code: string): "narrowSymbol" | "symbol" {
  const narrow = new Intl.NumberFormat(localeOf(code), { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value;
  return narrow === "$" && code !== "USD" ? "symbol" : "narrowSymbol";
}

function formatter(code: string, decimals: boolean, significant = false) {
  const id = `${code}:${decimals}:${significant}`;
  let f = formatters.get(id);
  if (!f) {
    const style = { style: "currency" as const, currency: code, currencyDisplay: display(code) };
    const digits = new Intl.NumberFormat(localeOf(code), style).resolvedOptions().maximumFractionDigits ?? 2;
    f = significant
      ? new Intl.NumberFormat(localeOf(code), { ...style, minimumFractionDigits: 0, maximumSignificantDigits: 3 })
      : new Intl.NumberFormat(localeOf(code), { ...style, minimumFractionDigits: decimals ? digits : 0, maximumFractionDigits: decimals ? digits : 0 });
    formatters.set(id, f);
  }
  return f;
}

export function formatMoney(usd: number | null | undefined, c: DisplayCurrency = current): string {
  if (usd == null || !Number.isFinite(usd)) return "—";
  const local = usd * c.rate;
  const f = formatter(c.code, Math.abs(local) < 1000);
  const smallest = 10 ** -(f.resolvedOptions().maximumFractionDigits ?? 2);
  if (local > 0 && local < smallest) return `under ${f.format(smallest)}`;
  return f.format(local);
}

export function formatPrice(usd: number, c: DisplayCurrency = current): string {
  return formatter(c.code, true, true).format(usd * c.rate);
}

export function useCurrency() {
  const c = useSyncExternalStore(subscribe, () => current, () => USD);
  const list = useSyncExternalStore(subscribe, () => options, () => options);
  useEffect(() => {
    void loadCurrency();
  }, []);
  return {
    currency: c,
    currencies: list,
    money: (usd: number | null | undefined) => formatMoney(usd, c),
    price: (usd: number) => formatPrice(usd, c),
    perMonth: (usd: number) => {
      const s = formatMoney(usd, c);
      return s.startsWith("under") ? `${s} a month` : `about ${s} a month`;
    },
  };
}
