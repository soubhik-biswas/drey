"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { Banner, Button, Card, CardHeader, EmptyState, Meter, PageHeader, SkeletonRows, cn } from "@/components/ui";
import { formatUsd, monthName, pricesDate, type BudgetStatus } from "@/components/cost/money";

type Row = { storageClass: string; label: string; files: number; bytes: number; pricePerGb: number; usd: number };
type BucketCost = { id: number; name: string; region: string; place: string; fallback: boolean; rows: Row[]; usd: number; allReadyUsd: number; bytes: number };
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
};

const COLS = "grid grid-cols-[minmax(0,1fr)_auto_88px] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_140px_110px]";

function CostRows({ bucket, showName }: { bucket: BucketCost; showName: boolean }) {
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
                  {r.files.toLocaleString("en-GB")} {r.files === 1 ? "file" : "files"} · ${r.pricePerGb} per GB
                </span>
              </span>
              <span className="text-right text-muted tnum">{formatBytes(r.bytes)}</span>
              <b className="text-right font-semibold text-ink tnum">{formatUsd(r.usd)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function History({ history, month }: { history: CostData["history"]; month: string }) {
  const max = Math.max(...history.map((h) => h.usd), 0.0001);
  return (
    <>
      <ul className="mt-4 flex h-36 items-end gap-2 border-b border-line" aria-label="Estimated cost by month">
        {history.map((h) => (
          <li key={h.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-caption text-muted tnum">{formatUsd(h.usd)}</span>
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
  const [data, setData] = useState<CostData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setData(await api<CostData>("/cost"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const empty = data && data.buckets.length === 0;
  const budgetSet = !!data?.budget.budgetUsd;
  const header = (
    <PageHeader
      title="Cost"
      description="What your storage costs at Amazon each month, estimated from the files Drey has indexed."
      actions={
        !empty && (
          <Button variant="primary" icon="budget" href="/settings/protection">
            {budgetSet ? "Change budget" : "Set a budget"}
          </Button>
        )
      }
    />
  );

  if (!data) {
    return (
      <div className="max-w-[1040px]">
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
          <SkeletonRows rows={6} label="Loading the cost estimate" />
        )}
      </div>
    );
  }

  if (empty) {
    return (
      <div className="max-w-[1040px]">
        {header}
        <EmptyState
          pose="thinking"
          drawKey="cost-empty"
          title="No storage to price yet"
          description="Connect your Amazon storage and Drey estimates its monthly cost from the files it finds."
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
  const { budget } = data;
  const meterTone = budget.level === "over" ? "bad" : budget.level === "near" ? "warn" : "ok";

  return (
    <div className="max-w-[1040px]">
      {header}

      <div className="flex flex-col gap-3 empty:hidden">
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
            About {formatUsd(budget.usd)} a month, {Math.round((budget.ratio ?? 0) * 100)}% of your {formatUsd(budget.budgetUsd)} budget.
          </Banner>
        )}
        {(data.scanning || data.neverScanned.length > 0) && (
          <Banner tone="info" title="Still counting files">
            {data.neverScanned.length ? `Drey hasn't finished its first look through ${data.neverScanned.join(", ")}.` : "A scan is running."} The estimate grows as files are found.
          </Banner>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card as="section" padding="md">
          <CardHeader title="Each month at today's size" />
          <p className="mt-3 text-[40px] leading-tight font-semibold tracking-[-0.02em] text-ink tnum max-sm:text-[32px]">
            {formatUsd(data.usd)}
            <span className="ml-2 text-body-lg font-normal tracking-normal text-muted">a month</span>
          </p>
          <p className="mt-1 text-small text-muted tnum">
            About {formatUsd(data.soFarUsd)} so far in {monthName(data.month).long}, day {data.monthDay} of {data.monthDays}.
          </p>
          {data.buckets.map((b) => (
            <CostRows key={b.id} bucket={b} showName={data.buckets.length > 1} />
          ))}
          <p className="mt-3 text-caption text-muted">
            An estimate from Amazon&apos;s list prices for {places.join(" and ")}, checked {pricesDate(data.asOf)}. Requests and data sent out of storage aren&apos;t measured by Drey, so they&apos;re
            left out. Your Amazon bill is the final word.
          </p>
          {fallbacks.length > 0 && (
            <p className="mt-2 text-caption text-muted">
              Drey has no price list for {fallbacks.map((b) => `${b.name} (${b.region})`).join(", ")} yet, so {fallbacks.length === 1 ? "it uses" : "they use"} N. Virginia prices.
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
                  <b className="font-semibold tnum">≈ {formatUsd(data.allReadyUsd)}/mo</b>
                </div>
                <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full w-full rounded-full bg-muted" />
                </div>
              </div>
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="flex-1">As stored now</span>
                  <b className="font-semibold tnum">≈ {formatUsd(data.usd)}/mo</b>
                </div>
                <div className="mt-2 h-3.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full rounded-full bg-action" style={{ width: `${data.allReadyUsd > 0 ? Math.max(2, (data.usd / data.allReadyUsd) * 100) : 0}%` }} />
                </div>
              </div>
            </div>
            <p className="mt-4 text-body-lg text-ink">
              {saved >= 0.01 ? (
                <>
                  You save about <span className="marker font-semibold">{formatUsd(saved)}</span> a month.
                </>
              ) : (
                "Everything is in ready storage. Moving files you rarely open to Archive or Deep freeze would lower this."
              )}
            </p>
          </Card>

          <Card as="section" padding="md">
            <CardHeader title="Monthly budget" />
            {budgetSet ? (
              <>
                <p className="mt-3 text-ink tnum">
                  {formatUsd(budget.usd)} of {formatUsd(budget.budgetUsd)}
                </p>
                <Meter
                  className="mt-2"
                  label="Budget used"
                  max={Math.max(budget.budgetUsd ?? 0, budget.usd)}
                  legend={false}
                  segments={[{ value: budget.usd, tone: meterTone, label: "Estimate", display: formatUsd(budget.usd) }]}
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

      <Card as="section" padding="md" className="mt-4">
        <CardHeader title="Recent months" description="The estimate Drey recorded for each month." />
        <History history={data.history} month={data.month} />
      </Card>
    </div>
  );
}
