"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/client/api";
import { budgetNotice, onStorageHome, rememberDismissed } from "@/client/budget-notice";
import { Banner, Button } from "@/components/ui";
import { formatMoney, useCurrency, type DisplayCurrency } from "@/client/currency";
import type { BudgetStatus } from "./money";

export type BudgetSent = { status: BudgetStatus; currency: DisplayCurrency };

export function BudgetBanner({ sent, hidden }: { sent: BudgetSent | null; hidden: string | null }) {
  const path = usePathname();
  const onHome = onStorageHome(path);
  const [status, setStatus] = useState<BudgetStatus | null>(sent?.status ?? null);
  const [dismissed, setDismissed] = useState<string | null>(hidden);
  // A banner that is there when the page opens stays put; one that turns up later rises in.
  const [first] = useState(sent?.status.level);
  const { currency, currencies } = useCurrency();
  // Until the browser has read the currency, the one sent with the page is used so the amounts do not change under the reader.
  const money = (usd: number | null) => formatMoney(usd, currencies.length || !sent ? currency : sent.currency);

  useEffect(() => {
    if (!onHome) return;
    let live = true;
    api<BudgetStatus>("/cost/status").then(
      (s) => live && setStatus(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [onHome, path]);

  const level = budgetNotice(status, path, dismissed);
  if (!level || !status) return null;
  const over = level === "over";
  return (
    <div className="px-4 pt-3 md:px-6 lg:px-8">
      <Banner
        tone={over ? "bad" : "warn"}
        still={first === level}
        title={over ? "Over your monthly budget" : "Close to your monthly budget"}
        action={
          <Button size="sm" href="/cost">
            See the cost
          </Button>
        }
        onDismiss={() => {
          setDismissed(level);
          rememberDismissed(level);
        }}
      >
        Storage is about {money(status.usd)} a month, {Math.round((status.ratio ?? 0) * 100)}% of your {money(status.budgetUsd)} budget.
      </Banner>
    </div>
  );
}
