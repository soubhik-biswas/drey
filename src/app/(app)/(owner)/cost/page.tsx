"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { useScrollToHash } from "@/client/hash";
import { setDisplayCurrency, useCurrency, type DisplayCurrency } from "@/client/currency";
import { Badge, Banner, Button, Card, CardHeader, EmptyState, IconButton, Menu, Meter, PageHeader, cn } from "@/components/ui";
import { CostSkeleton } from "./loading";
import { monthName, pricesDate, type BudgetStatus } from "@/components/cost/money";
import { CurrencyPanel, rateWords } from "@/components/cost/CurrencyPanel";
import { R2_REGION } from "@/lib/r2";

type Row = { storageClass: string; label: string; files: number; bytes: number; pricePerGb: number; usd: number; estimatedFrom?: string | null };
type BucketCost = { id: number; name: string; region: string; place: string; fallback: boolean; rows: Row[]; usd: number; allReadyUsd: number; bytes: number };
type Measured = { kind: "sent" | "restore" | "requests"; label: string; count: number; bytes: number; usd: number };
type Estimated = { ready: string | null; archive: string | null; freeze: string | null };
type RegionPrice = { region: string; place: string; ready: number; archive: number | null; freeze: number | null; estimatedFrom?: Estimated; sentPerGb: number; getPer1000: number; putPer1000: number };

function estimateNote(e: Estimated | undefined): string | null {
  if (!e) return null;
  const parts = [
    ["Ready", e.ready],
    ["Archive", e.archive],
    ["Deep freeze", e.freeze],
  ].filter((p): p is [string, string] => !!p[1]);
  if (!parts.length) return null;
  const sameSource = parts.every((p) => p[1] === parts[0][1]);
  if (sameSource) return `${parts.map((p) => p[0]).join(parts.length === 2 ? " and " : ", ")} estimated from ${parts[0][1]}`;
  return parts.map(([label, from]) => `${label} estimated from ${from}`).join(", ");
}
type CostData = {
  asOf: string;
  month: string;
  monthDay: number;
  monthDays: number;
  usd: number;
  soFarUsd: number;
  allReadyUsd: number;
  bytes: number;
  buckets: BucketCost[];
  scanning: boolean;
  neverScanned: string[];
  history: { month: string; usd: number; bytes: number }[];
  budget: BudgetStatus;
  usage: { month: string; rows: Measured[]; usd: number };
  prices: RegionPrice[];
  displayCurrency: DisplayCurrency;
};

const COLS = "grid grid-cols-[minmax(0,1fr)_auto_88px] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_140px_110px]";

function CostRows({ bucket, showName }: { bucket: BucketCost; showName: boolean }) {
  const { money, price } = useCurrency();
  return (
    <div className="mt-3">
      {showName && <p className="mb-1 text-small font-semibold text-muted">{bucket.name}</p>}
      {bucket.rows.length === 0 ? (
        <p className="border-t border-line py-3 text-small text-muted">No files indexed here yet.</p>
      ) : (
        <ul>
          {bucket.rows.map((r) => (
            <li key={r.storageClass} className={cn(COLS, "min-h-11 border-t border-line py-2")}>
              <span className="min-w-0">
                <span className="block ellipsis text-ink">{r.label}</span>
                <span className="block text-caption text-muted tnum">
                  {r.files.toLocaleString("en-GB")} {r.files === 1 ? "file" : "files"} · {price(r.pricePerGb)} per GB
                  {r.estimatedFrom ? ` · estimated from ${r.estimatedFrom}` : ""}
                </span>
              </span>
              <span className="text-right text-muted tnum">{formatBytes(r.bytes)}</span>
              <b className="text-right font-semibold text-ink tnum">{money(r.usd)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function measuredAmount(r: Measured) {
  if (r.kind === "requests") return r.count >= 1_000_000 ? `${(r.count / 1_000_000).toLocaleString("en-GB", { maximumFractionDigits: 1 })} million` : r.count.toLocaleString("en-GB");
  if (r.kind === "restore") return `${r.count.toLocaleString("en-GB")} ${r.count === 1 ? "file" : "files"}`;
  return formatBytes(r.bytes);
}

function MeasuredCard({ usage, month }: { usage: CostData["usage"]; month: string }) {
  const { money } = useCurrency();
  const quiet = usage.rows.every((r) => r.count === 0);
  return (
    <Card as="section" padding="md">
      <CardHeader title={`Counted so far in ${monthName(month).long}`} description="Data sent out, bring-backs and requests, from Drey's own counts." />
      <ul className="mt-3">
        {usage.rows.map((r) => (
          <li key={r.kind} className={cn(COLS, "min-h-11 border-t border-line py-2")}>
            <span className="min-w-0 ellipsis text-ink">{r.label}</span>
            <span className="text-right text-muted tnum">{measuredAmount(r)}</span>
            <b className="text-right font-semibold text-ink tnum">{money(r.usd)}</b>
          </li>
        ))}
        <li className={cn(COLS, "min-h-11 border-t border-line-strong py-2")}>
          <span className="font-semibold text-ink">Together</span>
          <span />
          <b className="text-right font-semibold text-ink tnum">{money(usage.usd)}</b>
        </li>
      </ul>
      <p className="mt-3 text-caption text-muted">
        {quiet ? "Nothing counted yet this month. " : ""}An estimate: Drey counts what goes through it, like link downloads and the requests it makes. Your storage provider lets some data out free each month, and
        anything done outside Drey isn&apos;t counted. Your storage bill is the final word.
      </p>
    </Card>
  );
}

function NotOffered() {
  return (
    <span className="text-muted" title="Not offered">
      —<span className="sr-only">Not offered</span>
    </span>
  );
}

function PriceTable({ prices, mine, asOf }: { prices: RegionPrice[]; mine: Set<string>; asOf: string }) {
  const { price } = useCurrency();
  const sorted = [...prices].sort((a, b) => Number(mine.has(b.region)) - Number(mine.has(a.region)) || a.place.localeCompare(b.place));
  const cols = "grid grid-cols-[minmax(0,1fr)_repeat(3,72px)] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_repeat(4,96px)]";
  return (
    <Card as="section" padding="md" className="mt-4" id="prices">
      <CardHeader
        title="Prices by region"
        description={`Your storage provider's list prices per GB a month, checked ${pricesDate(asOf)}. All of them are estimates: prices change, and big amounts cost less per GB. A region missing from this list is priced as N. Virginia, and its prices say so.`}
      />
      <div role="table" aria-label="Prices by region" className="mt-3">
        <div role="row" className={cn(cols, "border-b border-line pb-2 text-label tracking-[0.06em] text-muted uppercase")}>
          <span role="columnheader">Region</span>
          <span role="columnheader" className="text-right">
            Ready
          </span>
          <span role="columnheader" className="text-right">
            Archive
          </span>
          <span role="columnheader" className="text-right">
            Deep freeze
          </span>
          <span role="columnheader" className="text-right max-sm:hidden">
            Sent out
          </span>
        </div>
        {sorted.map((p) => (
          <div role="row" key={p.region} className={cn(cols, "min-h-11 border-b border-line py-2 last:border-b-0", mine.has(p.region) && "bg-selected/50")}>
            <span role="cell" className="flex min-w-0 flex-wrap items-center gap-x-2">
              <span className="ellipsis text-ink">{p.place}</span>
              {p.region !== R2_REGION && <span className="font-mono text-caption text-muted">{p.region}</span>}
              {mine.has(p.region) && <Badge tone="link">Yours</Badge>}
              {estimateNote(p.estimatedFrom) && <span className="basis-full text-caption text-muted">{estimateNote(p.estimatedFrom)}</span>}
            </span>
            <span role="cell" className="text-right text-ink tnum">
              {price(p.ready)}
            </span>
            <span role="cell" className="text-right text-ink tnum">
              {p.archive === null ? <NotOffered /> : price(p.archive)}
            </span>
            <span role="cell" className="text-right text-ink tnum">
              {p.freeze === null ? <NotOffered /> : price(p.freeze)}
            </span>
            <span role="cell" className="text-right text-muted tnum max-sm:hidden">
              {price(p.sentPerGb)}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-caption text-muted">Storage is per GB each month. Sent out is per GB downloaded through links or the app. Requests cost a fraction of a cent per thousand.</p>
    </Card>
  );
}

function History({ history, month }: { history: CostData["history"]; month: string }) {
  const { money } = useCurrency();
  const max = Math.max(...history.map((h) => h.usd), 0.0001);
  return (
    <>
      <ul className="mt-4 flex h-36 items-end gap-2 border-b border-line" aria-label="Estimated cost by month">
        {history.map((h) => (
          <li key={h.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-caption text-muted tnum">{money(h.usd)}</span>
            <span
              aria-hidden
              className={cn("w-[70%] max-w-14 rounded-t-xs motion-safe:animate-rise-in", h.month === month ? "bg-action" : "bg-line-strong")}
              style={{ height: `${Math.max(4, (h.usd / max) * 96)}px` }}
            />
            <span className="sr-only">{monthName(h.month).long}</span>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-2" aria-hidden>
        {history.map((h) => (
          <span key={h.month} className="flex-1 text-center text-caption text-muted">
            {monthName(h.month).short}
          </span>
        ))}
      </div>
      {history.length < 2 && (
        <p className="mt-3 text-small text-muted">Drey started keeping a monthly record in {monthName(history[0]?.month ?? month).long}. Each month adds a bar here.</p>
      )}
    </>
  );
}

export default function CostPage() {
  const { money, currency } = useCurrency();
  const [data, setData] = useState<CostData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  useScrollToHash(!!data);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const d = await api<CostData>("/cost");
      setDisplayCurrency(d.displayCurrency);
      setData(d);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    if (location.hash === "#currency") setCurrencyOpen(true);
  }, []);

  const empty = data && data.buckets.length === 0;
  const budgetSet = !!data?.budget.budgetUsd;
  const header = (
    <PageHeader
      title="Cost"
      description={`What your storage costs each month${currency.code === "USD" ? "" : `, shown in ${currency.name} (${currency.code})`}, estimated from the files Drey has indexed.`}
      actions={
        !empty && (
          <div className="flex items-center gap-2">
            <Button variant="primary" icon="budget" href="/settings/protection">
              {budgetSet ? "Change budget" : "Set a budget"}
            </Button>
            <Button type="button" icon="coin" aria-expanded={currencyOpen} aria-label={`Currency: ${currency.name} (${currency.code}). Change it`} onClick={() => setCurrencyOpen(true)}>
              {currency.code}
            </Button>
            <Menu
              trigger={<IconButton icon="more" label="More options" variant="outline" />}
              align="end"
              items={[
                { label: "Prices by region", icon: "globe", href: "#prices" },
                { label: "Cost guards", icon: "pause-shield", href: "/settings/protection#guards" },
              ]}
            />
          </div>
        )
      }
    />
  );

  if (!data) {
    return (
      <div className="page-wide">
        {header}
        {error ? (
          <Banner
            tone="bad"
            title="Couldn't work out the cost"
            action={
              <Button size="sm" type="button" icon="refresh" loading={loading} onClick={() => void load()}>
                Try again
              </Button>
            }
          >
            {error}
          </Banner>
        ) : (
          <CostSkeleton label="Loading the cost estimate" />
        )}
      </div>
    );
  }

  if (empty) {
    return (
      <div className="page-wide">
        {header}
        <EmptyState
          pose="thinking"
          drawKey="cost-empty"
          title="No storage to price yet"
          description="Connect your storage and Drey estimates its monthly cost from the files it finds."
          actions={
            <Button variant="primary" icon="plus" href="/settings/storage/connect">
              Connect storage
            </Button>
          }
        />
      </div>
    );
  }

  const saved = data.allReadyUsd - data.usd;
  const places = [...new Set(data.buckets.map((b) => b.place))];
  const fallbacks = data.buckets.filter((b) => b.fallback);
  const mine = new Set(data.buckets.map((b) => b.region));
  const { budget } = data;
  const meterTone = budget.level === "over" ? "bad" : budget.level === "near" ? "warn" : "ok";

  return (
    <div className="page-wide">
      {header}

      <div className="flex flex-col gap-3 empty:hidden">
        {currencyOpen && <CurrencyPanel onClose={() => setCurrencyOpen(false)} />}
        {error && (
          <Banner tone="bad" action={<Button size="sm" type="button" icon="refresh" loading={loading} onClick={() => void load()}>Try again</Button>}>
            {error}
          </Banner>
        )}
        {(budget.level === "near" || budget.level === "over") && (
          <Banner
            tone={budget.level === "over" ? "bad" : "warn"}
            title={budget.level === "over" ? "Over your monthly budget" : "Close to your monthly budget"}
            action={<Button size="sm" href="/settings/protection">Change budget</Button>}
          >
            About {money(budget.usd)} a month, {Math.round((budget.ratio ?? 0) * 100)}% of your {money(budget.budgetUsd)} budget.
          </Banner>
        )}
        {(data.scanning || data.neverScanned.length > 0) && (
          <Banner tone="info" title="Still counting files">
            {data.neverScanned.length ? `Drey hasn't finished its first look through ${data.neverScanned.join(", ")}.` : "A scan is running."} The estimate grows as files are found.
          </Banner>
        )}
      </div>
      {currency.code !== "USD" && !currencyOpen && <p className="mt-3 text-small text-muted">{rateWords(currency)}</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card as="section" padding="md">
          <CardHeader title="Each month at today's size" />
          <p className="mt-3 text-[40px] leading-tight font-semibold tracking-[-0.02em] text-ink tnum max-sm:text-[32px]">
            {money(data.usd)}
            <span className="ml-2 text-body-lg font-normal tracking-normal text-muted">a month</span>
          </p>
          <p className="mt-1 text-small text-muted tnum">
            About {money(data.soFarUsd)} so far in {monthName(data.month).long}, day {data.monthDay} of {data.monthDays}.
          </p>
          {data.buckets.map((b) => (
            <CostRows key={b.id} bucket={b} showName={data.buckets.length > 1} />
          ))}
          <p className="mt-3 text-caption text-muted">
            An estimate from your storage provider&apos;s list prices for {places.join(" and ")}, checked {pricesDate(data.asOf)}. Data sent out and requests are counted separately below. Your storage bill is the
            final word.
          </p>
          {fallbacks.length > 0 && (
            <p className="mt-2 text-caption text-muted">
              Drey has no price list for {fallbacks.map((b) => `${b.name} (${b.region})`).join(", ")} yet, so {fallbacks.length === 1 ? "its prices are" : "their prices are"} estimated from N. Virginia.
            </p>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card as="section" padding="md">
            <CardHeader title="With and without archiving" />
            <div className="mt-4 flex flex-col gap-4">
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="flex-1">Everything kept ready</span>
                  <b className="font-semibold tnum">≈ {money(data.allReadyUsd)}/mo</b>
                </div>
                <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full w-full rounded-full bg-muted" />
                </div>
              </div>
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="flex-1">As stored now</span>
                  <b className="font-semibold tnum">≈ {money(data.usd)}/mo</b>
                </div>
                <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full rounded-full bg-action" style={{ width: `${data.allReadyUsd > 0 ? Math.max(2, (data.usd / data.allReadyUsd) * 100) : 0}%` }} />
                </div>
              </div>
            </div>
            <p className="mt-4 text-body-lg text-ink">
              {saved >= 0.01 ? (
                <>
                  You save about <span className="marker font-semibold">{money(saved)}</span> a month.
                </>
              ) : data.buckets.some((b) => b.region !== R2_REGION) ? (
                "Everything is in ready storage. Moving files you rarely open to Archive or Deep freeze would lower this."
              ) : (
                "Everything is in ready storage. Cloudflare R2 has no Archive or Deep freeze, and sending files out is free."
              )}
            </p>
          </Card>

          <Card as="section" padding="md">
            <CardHeader title="Monthly budget" />
            {budgetSet ? (
              <>
                <p className="mt-3 text-ink tnum">
                  {money(budget.usd)} of {money(budget.budgetUsd)}
                </p>
                <Meter
                  className="mt-2"
                  label="Budget used"
                  max={Math.max(budget.budgetUsd ?? 0, budget.usd)}
                  legend={false}
                  segments={[{ value: budget.usd, tone: meterTone, label: "Estimate", display: money(budget.usd) }]}
                />
                <p className="mt-2 text-small text-muted">
                  {budget.level === "over" ? "Over budget." : budget.level === "near" ? "Past the 80% heads-up." : "Under the 80% heads-up."} Change the limit and guards in Settings › Protection.
                </p>
              </>
            ) : (
              <p className="mt-2 text-small text-muted">No budget yet. Set one to get a heads-up at 80% and 100%.</p>
            )}
          </Card>
        </div>
      </div>

      <div className="mt-4">
        <MeasuredCard usage={data.usage} month={data.month} />
      </div>

      <Card as="section" padding="md" className="mt-4">
        <CardHeader title="Recent months" description="The storage estimate Drey recorded for each month." />
        <History history={data.history} month={data.month} />
      </Card>

      <PriceTable prices={data.prices} mine={mine} asOf={data.asOf} />
    </div>
  );
}
