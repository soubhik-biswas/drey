"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { duration, gsap, reducedMotion } from "@/client/motion";
import { formatRelative, formatTime, formatWhen } from "@/client/format";
import { Badge, Banner, Button, Card, CardHeader, Menu, IconButton, PageHeader, SkeletonRows, StatusDot, type BadgeTone, type DotTone } from "@/components/ui";
import { SettingsFrame } from "../SettingsNav";

type Tone = "ok" | "warn" | "bad" | "busy" | "idle";
type Check = { id: string; group: "app" | "storage"; label: string; tone: Tone; state: string; note: string; at?: number | null; atLabel?: string; fix?: { label: string; href: string } };
type Status = { checkedAt: number; overall: "ok" | "warn" | "bad"; checks: Check[]; storageCount: number };

const BADGE: Record<Tone, BadgeTone> = { ok: "ok", busy: "ok", warn: "warn", bad: "bad", idle: "neutral" };
const DOT: Record<Tone, DotTone> = { ok: "ok", busy: "busy", warn: "warn", bad: "bad", idle: "idle" };
const EVERY_MS = 60_000;

function CheckRow({ c, pulse }: { c: Check; pulse: boolean }) {
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pulse || !dot.current || reducedMotion()) return;
    const t = gsap.fromTo(dot.current, { scale: 1.6, opacity: 0.5 }, { scale: 1, opacity: 1, duration: duration.instant, ease: "drey" });
    return () => void t.kill();
  }, [pulse, c.tone, c.state]);
  const when = c.at ? `${c.atLabel ?? ""} ${formatRelative(c.at)}`.trim() : "";
  const note = [c.note, when].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3 first:border-t-0">
      <span ref={dot} className="grid size-5 shrink-0 place-items-center self-start pt-0.5">
        <StatusDot tone={DOT[c.tone]} srLabel={c.state} />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold text-ink">{c.label}</p>
        {note && (
          <p className="text-small break-words text-muted" title={c.at ? formatWhen(c.at) : undefined}>
            {note}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {c.fix && c.tone !== "ok" && (
          <Button size="sm" href={c.fix.href}>
            {c.fix.label}
          </Button>
        )}
        <Badge tone={BADGE[c.tone]}>{c.state}</Badge>
      </div>
    </li>
  );
}

export default function StatusPage() {
  const [data, setData] = useState<Status | null>(null);
  const [webMs, setWebMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const prev = useRef<Record<string, string>>({});
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    const started = performance.now();
    try {
      const d = await api<Status>("/status");
      setWebMs(Math.round(performance.now() - started));
      const next = new Set<string>();
      for (const c of d.checks) {
        const key = c.tone + c.state;
        if (prev.current[c.id] && prev.current[c.id] !== key) next.add(c.id);
        prev.current[c.id] = key;
      }
      setChanged(next);
      setData(d);
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      busy.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, EVERY_MS);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", onVisible));
  }, [load]);

  const download = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify({ ...data, webAppMs: webMs, page: location.origin, browser: navigator.userAgent }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drey-status-${new Date(data.checkedAt).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const web: Check | null =
    webMs === null ? null : { id: "web", group: "app", label: "Web app", tone: webMs > 3000 ? "warn" : "ok", state: webMs > 3000 ? "Slow" : "Working", note: `Answering in ${webMs} ms` };
  const app = data ? [...(web ? [web] : []), ...data.checks.filter((c) => c.group === "app")] : [];
  const storage = data ? data.checks.filter((c) => c.group === "storage") : [];
  const problems = data ? data.checks.filter((c) => c.tone === "bad" || c.tone === "warn") : [];

  return (
    <SettingsFrame>
      <PageHeader
        title="Status"
        description={data ? `Checked every minute · last at ${formatTime(data.checkedAt)}` : "Checked every minute."}
        actions={
          <div className="flex items-center gap-2">
            <Button icon="refresh" loading={checking} onClick={() => void load()}>
              {checking ? "Checking" : "Check now"}
            </Button>
            <Menu
              trigger={<IconButton icon="more" label="More options" variant="outline" />}
              align="end"
              items={[{ label: "Download diagnostics", icon: "download", onSelect: download, disabled: !data }]}
            />
          </div>
        }
      />

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          title="Couldn't run the checks"
          action={
            <Button size="sm" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error} {data ? "The results below are from the last check that worked." : "The server may be restarting."}
        </Banner>
      )}

      {data && !error && (
        <div aria-live="polite">
          {problems.length ? (
            <Banner tone={problems.some((p) => p.tone === "bad") ? "bad" : "warn"} className="mb-4" title={`${problems.length} ${problems.length === 1 ? "thing needs" : "things need"} you`}>
              {problems.map((p) => p.label).join(", ")}.
            </Banner>
          ) : (
            <Banner tone="ok" className="mb-4" title="Everything is working">
              All {data.checks.length + (web ? 1 : 0)} checks passed.
            </Banner>
          )}
        </div>
      )}

      {!data && !error && <SkeletonRows rows={6} label="Running checks" />}

      {data && (
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Right now" />
            <ul className="mt-2">
              {app.map((c) => (
                <CheckRow key={c.id} c={c} pulse={changed.has(c.id)} />
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Storage" description="Each storage is asked for one file so Drey knows it still answers." />
            {storage.length ? (
              <ul className="mt-2">
                {storage.map((c) => (
                  <CheckRow key={c.id} c={c} pulse={changed.has(c.id)} />
                ))}
              </ul>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="flex-1 text-small text-muted">No storage connected yet, so there's nothing to check.</p>
                <Button size="sm" icon="plus" href="/settings/storage/connect">
                  Connect storage
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}
    </SettingsFrame>
  );
}
