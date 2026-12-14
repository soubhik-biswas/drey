import type { BudgetStatus } from "@/components/cost/money";

export const BUDGET_DISMISS_COOKIE = "drey-budget-banner";

const HOME = /^\/b\/[^/]+\/?$/;

export const onStorageHome = (path: string) => HOME.test(path);

// The warning sits on a storage's first page only, and one already put away stays away until the level changes.
export function budgetNotice(status: BudgetStatus | null, path: string, dismissed: string | null): "near" | "over" | null {
  if (!onStorageHome(path) || !status?.showOnHome) return null;
  if (status.level !== "near" && status.level !== "over") return null;
  return dismissed === status.level ? null : status.level;
}

// Kept in a cookie that ends with the browser session, so the page can be drawn without the banner from the start.
export function rememberDismissed(level: string) {
  try {
    document.cookie = `${BUDGET_DISMISS_COOKIE}=${level}; path=/; samesite=lax`;
  } catch {}
}
