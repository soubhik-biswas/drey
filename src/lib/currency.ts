import { getMeta, now, setMeta } from "./db";
import { badRequest } from "./errors";

export const CURRENCIES: [string, string][] = [
  ["USD", "US dollar"],
  ["INR", "Indian rupee"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
  ["JPY", "Japanese yen"],
  ["AUD", "Australian dollar"],
  ["CAD", "Canadian dollar"],
  ["SGD", "Singapore dollar"],
  ["AED", "UAE dirham"],
  ["HKD", "Hong Kong dollar"],
  ["KRW", "South Korean won"],
  ["BRL", "Brazilian real"],
  ["ZAR", "South African rand"],
  ["SEK", "Swedish krona"],
  ["CHF", "Swiss franc"],
  ["NZD", "New Zealand dollar"],
];

const CODES = new Set(CURRENCIES.map(([c]) => c));

export type Currency = { code: string; name: string; rate: number; rateAt: number | null };

export function getCurrency(): Currency {
  const code = getMeta("currency_code");
  const rate = Number(getMeta("currency_rate"));
  if (!code || code === "USD" || !CODES.has(code) || !(rate > 0)) return { code: "USD", name: "US dollar", rate: 1, rateAt: null };
  const at = Number(getMeta("currency_rate_at"));
  return { code, name: CURRENCIES.find(([c]) => c === code)![1], rate, rateAt: at > 0 ? at : null };
}

export function setCurrency(body: Record<string, unknown>): Currency {
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!CODES.has(code)) throw badRequest("Pick a currency from the list.");
  if (code === "USD") {
    setMeta("currency_code", "USD");
    setMeta("currency_rate", "1");
    setMeta("currency_rate_at", "");
    return getCurrency();
  }
  const rate = typeof body.rate === "number" ? body.rate : Number(body.rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000) throw badRequest("Enter how much one US dollar is worth, for example 84.20.");
  const rounded = Math.round(rate * 1e6) / 1e6;
  const same = getCurrency();
  setMeta("currency_code", code);
  setMeta("currency_rate", String(rounded));
  if (!(same.code === code && same.rate === rounded && same.rateAt)) setMeta("currency_rate_at", String(now()));
  return getCurrency();
}
