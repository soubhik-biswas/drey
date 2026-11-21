const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n > 0 && n < 0.01) return "under $0.01";
  return usd.format(n);
}

export function pricesDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${d} ${months[m - 1]} ${y}`;
}

export function monthName(key: string): { short: string; long: string } {
  const [y, m] = key.split("-").map(Number);
  const long = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1];
  return { short: long.slice(0, 3), long: `${long} ${y}` };
}

export type BudgetLevel = "none" | "ok" | "near" | "over";
export type BudgetStatus = { budgetUsd: number | null; usd: number; ratio: number | null; level: BudgetLevel; showOnHome: boolean };
