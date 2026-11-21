"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/client/api";
import { Banner, Button } from "@/components/ui";
import { useCurrency } from "@/client/currency";
import type { BudgetStatus } from "./money";

const HOME = /^\/b\/[^/]+\/?$/;
const DISMISS_KEY = "drey-budget-banner";

export function BudgetBanner() {
  const path = usePathname();
  const onHome = HOME.test(path);
  const [status, setStatus] = useState<BudgetStatus | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { money } = useCurrency();

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem(DISMISS_KEY));
    } catch {}
  }, []);

  useEffect(() => {
    if (!onHome) return;
    let live = true;
    api<BudgetStatus>("/cost/status").then(
      (s) => live && setStatus(s),
      () => live && setStatus(null),
    );
    return () => {
      live = false;
    };
  }, [onHome, path]);

  if (!onHome || !status || !status.showOnHome || (status.level !== "near" && status.level !== "over") || dismissed === status.level) return null;
  const over = status.level === "over";
  return (
    <div className="px-4 pt-3 md:px-6 lg:px-8">
      <Banner
        tone={over ? "bad" : "warn"}
        title={over ? "Over your monthly budget" : "Close to your monthly budget"}
        action={
          <Button size="sm" href="/cost">
            See the cost
          </Button>
        }
        onDismiss={() => {
          setDismissed(status.level);
          try {
            sessionStorage.setItem(DISMISS_KEY, status.level);
          } catch {}
        }}
      >
        Storage is about {money(status.usd)} a month, {Math.round((status.ratio ?? 0) * 100)}% of your {money(status.budgetUsd)} budget.
      </Banner>
    </div>
  );
}
