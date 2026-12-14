import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BUDGET_DISMISS_COOKIE, budgetNotice, onStorageHome } from "@/client/budget-notice";
import { BudgetBanner, type BudgetSent } from "@/components/cost/BudgetBanner";
import type { BudgetStatus } from "@/components/cost/money";

let at = "/b/family-drive";
vi.mock("next/navigation", () => ({ usePathname: () => at, useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const status = (over: Partial<BudgetStatus> = {}): BudgetStatus => ({ budgetUsd: 5, usd: 4.5, ratio: 0.9, level: "near", showOnHome: true, ...over });
const USD = { code: "USD", name: "US dollar", rate: 1, rateAt: null };
const INR = { code: "INR", name: "Indian rupee", rate: 90, rateAt: null };

const drawn = (sent: BudgetSent | null, hidden: string | null = null, where = "/b/family-drive") => {
  at = where;
  return renderToStaticMarkup(createElement(BudgetBanner, { sent, hidden }));
};

describe("the budget warning on a storage's first page", () => {
  it("is drawn with the page when the layout sends it", () => {
    const html = drawn({ status: status(), currency: USD });
    expect(html).toContain("Close to your monthly budget");
    expect(html).toContain("Storage is about $4.50 a month, 90% of your $5.00 budget.");
    expect(drawn({ status: status({ level: "over", usd: 6, ratio: 1.2 }), currency: USD })).toContain("Over your monthly budget");
  });

  it("does not play the arriving motion when it was there from the start", () => {
    expect(drawn({ status: status(), currency: USD })).not.toContain("animate-rise-in");
  });

  it("writes the amounts in the currency sent with the page, so they do not change once the browser reads it", () => {
    expect(drawn({ status: status(), currency: INR })).toContain("Storage is about ₹405.00 a month, 90% of your ₹450.00 budget.");
  });

  it("leaves no banner and no gap when it was put away, is not due or the page is not a storage's first page", () => {
    expect(drawn({ status: status(), currency: USD }, "near")).toBe("");
    expect(drawn({ status: status({ level: "ok", ratio: 0.4 }), currency: USD })).toBe("");
    expect(drawn({ status: status({ showOnHome: false }), currency: USD })).toBe("");
    expect(drawn({ status: status(), currency: USD }, null, "/b/family-drive/Photos")).toBe("");
    expect(drawn(null)).toBe("");
  });

  it("comes back when the level gets worse than the one that was put away", () => {
    expect(budgetNotice(status({ level: "over", ratio: 1.1 }), "/b/family-drive", "near")).toBe("over");
    expect(budgetNotice(status(), "/b/family-drive", "near")).toBeNull();
    expect(budgetNotice(null, "/b/family-drive", null)).toBeNull();
  });

  it("knows a storage's first page from the folders inside it", () => {
    expect(onStorageHome("/b/family-drive")).toBe(true);
    expect(onStorageHome("/b/family-drive/")).toBe(true);
    expect(onStorageHome("/b/family-drive/Photos")).toBe(false);
    expect(onStorageHome("/home")).toBe(false);
  });

  it("is only worked out by the layout when a budget is set, and remembers a put-away in a cookie the layout reads", () => {
    const layout = fs.readFileSync(path.join(__dirname, "..", "src", "app", "(app)", "layout.tsx"), "utf8");
    expect(layout).toContain("guard?.budgetUsd && guard.budgetHome ? { status: budgetStatus(), currency: getCurrency() } : null");
    expect(layout).toContain(".get(BUDGET_DISMISS_COOKIE)");
    expect(layout).toContain("<BudgetBanner sent={budget} hidden={budgetHidden} />");
    const banner = fs.readFileSync(path.join(__dirname, "..", "src", "components", "cost", "BudgetBanner.tsx"), "utf8");
    expect(banner).not.toContain("sessionStorage");
    expect(BUDGET_DISMISS_COOKIE).toBe("drey-budget-banner");
  });
});
