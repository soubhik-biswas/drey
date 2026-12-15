import { cookies } from "next/headers";
import { requirePageUser } from "@/lib/server-session";
import { dreyName } from "@/lib/auth";
import { listBuckets, bucketStats } from "@/lib/buckets";
import { endingSoonCount } from "@/lib/shares";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/shell/TopBar";
import { PhoneAppBar } from "@/components/shell/PhoneAppBar";
import { PhoneBottomBar } from "@/components/shell/PhoneBottomBar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { ShortcutSheet } from "@/components/shell/ShortcutSheet";
import { OpenAhead } from "@/components/viewer/OpenAhead";
import { OfflineBanner } from "@/components/shell/OfflineBanner";
import { PageTone } from "@/components/shell/PageTone";
import { ShellUploadPanel } from "@/components/shell/ShellUploadPanel";
import { TwoStepNotice } from "@/components/shell/TwoStepNotice";
import { BudgetBanner } from "@/components/cost/BudgetBanner";
import { BUDGET_DISMISS_COOKIE } from "@/client/budget-notice";
import { budgetStatus, getProtection } from "@/lib/cost";
import { getCurrency } from "@/lib/currency";
import { AdoptTimeZone } from "@/components/shell/AdoptTimeZone";
import { getSettings, timeZoneChosen } from "@/lib/settings";
import { accessSummary } from "@/lib/access-review";
import { AccessSummarySeed } from "@/components/access/summary-store";
import { PageClock } from "@/client/page-clock";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requirePageUser();
  const isOwner = me.role === "owner";
  const buckets = isOwner ? listBuckets().map((b) => ({ id: b.id, name: b.name, reachable: !!b.reachable, bytes: bucketStats(b.id).bytes })) : [];
  const endingSoon = isOwner ? endingSoonCount() : 0;
  const who = { name: me.name, email: me.email, role: me.role };
  const name = dreyName();
  const access = isOwner ? accessSummary() : null;
  // The estimate adds up every file, so it is only worked out when a budget is set and shown on the first page.
  const guard = isOwner ? getProtection() : null;
  const budget = guard?.budgetUsd && guard.budgetHome ? { status: budgetStatus(), currency: getCurrency() } : null;
  const budgetHidden = budget ? ((await cookies()).get(BUDGET_DISMISS_COOKIE)?.value ?? null) : null;
  // Floating buttons and selection bars clear the phone's bottom bar only here; shared-link pages have no bar.
  const shell = "flex min-h-dvh bg-paper text-ink max-md:[--bottombar-space:var(--bottombar-height)]";
  return (
    <PageClock value={{ timeZone: getSettings().timeZone, now: Date.now() }}>
      <AccessSummarySeed value={access}>
        <div className={shell}>
          <a
            href="#main"
            className="sr-only z-50 rounded-md bg-surface px-4 py-2 text-ink shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Skip to content
          </a>
          <Sidebar dreyName={name} me={who} buckets={buckets} endingSoon={endingSoon} />
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar me={who} />
            <PhoneAppBar me={who} />
            <OfflineBanner />
            {isOwner && <BudgetBanner sent={budget} hidden={budgetHidden} />}
            {isOwner && !timeZoneChosen() && <AdoptTimeZone />}
            <main
              id="main"
              tabIndex={-1}
              className="min-w-0 flex-1 px-4 pt-1 pb-[calc(var(--bottombar-height)+var(--safe-bottom)+88px)] outline-none md:px-6 md:pt-6 md:pb-24 lg:px-8 lg:pt-7"
            >
              <TwoStepNotice user={me} />
              <PageTone role={me.role}>{children}</PageTone>
            </main>
          </div>
          <PhoneBottomBar me={who} storage={buckets} endingSoon={endingSoon} dreyName={name} />
          <CommandPalette role={me.role} storage={buckets.map((b) => ({ id: b.id, name: b.name }))} />
          <ShortcutSheet role={me.role} />
          <OpenAhead />
          <ShellUploadPanel />
        </div>
      </AccessSummarySeed>
    </PageClock>
  );
}
