"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatTime } from "@/client/format";
import { zoneLabel } from "@/client/time-zones";
import { Banner, Button, Card, CardHeader, IconButton, LoadingRegion, Menu, Select, Skeleton, Switch, cn, toast } from "@/components/ui";
import { FolderOverrides } from "./FolderOverrides";

type Pref = { type: string; label: string; description: string; inApp: boolean; email?: boolean; urgent?: boolean };
type Quiet = { on: boolean; start: number; end: number };
type EmailSettings = { available: boolean; quiet: Quiet; quietNow: boolean; timeZone: string } | null;
type Response = { preferences: Pref[]; email: EmailSettings; folders?: number | null };
type Change = { type: string; inApp?: boolean; email?: boolean } | { quiet: Partial<Quiet> };
type SaveError = { key: string; change: Change; text: string };

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_96px_96px]";
const ONE_COLUMN = "grid grid-cols-[minmax(0,1fr)_64px] items-center gap-x-3 sm:grid-cols-[minmax(0,1fr)_96px]";

const timeLabel = (m: number) => formatTime(Date.UTC(2026, 0, 1, Math.floor(m / 60), m % 60), { timeZone: "UTC" });
const TIMES = Array.from({ length: 48 }, (_, i) => i * 30);

function keyOf(c: Change) {
  return "quiet" in c ? "quiet" : `${c.type}:${c.inApp !== undefined ? "app" : "email"}`;
}

function SaveProblem({ error, retry }: { error: SaveError; retry: () => void }) {
  return (
    <div className="mt-2">
      <Banner
        tone="bad"
        action={
          <Button size="sm" type="button" icon="refresh" onClick={retry}>
            Try again
          </Button>
        }
      >
        {error.text}
      </Banner>
    </div>
  );
}

function QuietHours({ quiet, quietNow, timeZone, saving, onChange }: { quiet: Quiet; quietNow: boolean; timeZone: string; saving: boolean; onChange: (q: Partial<Quiet>) => void }) {
  const ids = useId();
  const times = [...new Set([...TIMES, quiet.start, quiet.end])].sort((a, b) => a - b);
  const options = (exclude: number) =>
    times.filter((m) => m !== exclude).map((m) => (
      <option key={m} value={m}>
        {timeLabel(m)}
      </option>
    ));
  const range = `${timeLabel(quiet.start)} to ${timeLabel(quiet.end)}`;
  return (
    <div className="mt-4 border-t border-line pt-4">
      <Switch
        checked={quiet.on}
        disabled={saving}
        onCheckedChange={(on) => onChange({ on })}
        label="Quiet hours"
        description={`${range} · urgent ones still come through`}
      />
      {quiet.on && (
        <div className="mt-3 flex flex-col gap-3 motion-safe:animate-rise-in">
          <div className="flex flex-wrap items-end gap-3">
            <label htmlFor={`${ids}-from`} className="flex flex-col gap-1 text-small font-semibold text-ink">
              From
              <Select id={`${ids}-from`} value={String(quiet.start)} disabled={saving} onChange={(e) => onChange({ start: Number(e.target.value) })}>
                {options(quiet.end)}
              </Select>
            </label>
            <label htmlFor={`${ids}-to`} className="flex flex-col gap-1 text-small font-semibold text-ink">
              To
              <Select id={`${ids}-to`} value={String(quiet.end)} disabled={saving} onChange={(e) => onChange({ end: Number(e.target.value) })}>
                {options(quiet.start)}
              </Select>
            </label>
          </div>
          <p className="text-small text-muted">
            {quiet.end < quiet.start ? `Runs overnight, ending ${timeLabel(quiet.end)} the next morning.` : `Runs from ${range}.`} Times are in {zoneLabel(timeZone)}.{" "}
            Urgent ones, Storage needs attention and Big deletion paused, still come through straight away.
          </p>
          {quietNow && (
            <p className="text-small font-semibold text-ink" role="status">
              Quiet hours are on now. Other emails wait until {timeLabel(quiet.end)}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function NotificationPrefs() {
  const [data, setData] = useState<Response | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [saving, setSaving] = useState("");
  const [folders, setFolders] = useState(false);

  const load = useCallback(() => {
    setLoadError("");
    api<Response>("/notifications/preferences").then(
      (r) => {
        setData(r);
        if (typeof r.folders === "number" && (r.folders > 0 || location.hash === "#notification-folders")) setFolders(true);
      },
      (e) => setLoadError(errorText(e)),
    );
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    const open = () => location.hash === "#notification-folders" && setFolders(true);
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  function optimistic(c: Change): Response | null {
    if (!data) return data;
    if ("quiet" in c) return data.email ? { ...data, email: { ...data.email, quiet: { ...data.email.quiet, ...c.quiet } } } : data;
    return { ...data, preferences: data.preferences.map((p) => (p.type === c.type ? { ...p, ...(c.inApp !== undefined ? { inApp: c.inApp } : {}), ...(c.email !== undefined ? { email: c.email } : {}) } : p)) };
  }

  async function save(c: Change, message: string) {
    const key = keyOf(c);
    const before = data;
    setSaveError(null);
    setSaving(key);
    setData(optimistic(c));
    try {
      const r = await api<Response>("/notifications/preferences", { method: "PATCH", body: c });
      setData(r);
      toast.ok(message);
    } catch (e) {
      setData(before);
      setSaveError({ key, change: c, text: errorText(e) });
    } finally {
      setSaving("");
    }
  }

  const changeApp = (type: string, inApp: boolean) => void save({ type, inApp }, inApp ? "You’ll see these in Drey" : "These won’t show in Drey");
  const changeEmail = (type: string, email: boolean) => void save({ type, email }, email ? "Drey will email you about these" : "No more emails about these");
  const changeQuiet = (quiet: Partial<Quiet>) =>
    void save({ quiet }, quiet.on === false ? "Quiet hours are off" : quiet.on ? "Quiet hours are on" : "Quiet hours saved");
  const retry = () => saveError && void save(saveError.change, "Saved");

  const email = data?.email ?? null;
  const emailColumn = !!email?.available;
  const canFolders = typeof data?.folders === "number";

  return (
    <Card as="section" aria-labelledby="notifications-title" id="notifications" className="scroll-mt-24">
      <CardHeader
        title={<span id="notifications-title">Notifications</span>}
        description={emailColumn ? "Choose what shows under the bell and what Drey emails you. Changes save straight away." : "Choose what shows under the bell. Changes save straight away."}
        actions={
          canFolders ? (
            <Menu
              align="end"
              trigger={<IconButton icon="more" label="More options for notifications" variant="ghost" />}
              items={[{ label: folders ? "Hide folder settings" : "Settings for a folder", icon: "folder", onSelect: () => setFolders((v) => !v) }]}
            />
          ) : undefined
        }
      />
      {loadError && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}
      {!data && !loadError && (
        <LoadingRegion label="Loading notification settings" className="flex flex-col gap-4 py-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-64 max-w-full" />
              </div>
              <Skeleton className="h-[22px] w-9 rounded-full" />
            </div>
          ))}
        </LoadingRegion>
      )}
      {data && !email && (
        <div>
          <p className="pb-1 text-label tracking-[0.06em] text-muted uppercase">Show in Drey</p>
          {data.preferences.map((p) => (
            <div key={p.type} className="border-t border-line py-3 first-of-type:border-t-0">
              <Switch checked={p.inApp} disabled={saving.startsWith(`${p.type}:`)} onCheckedChange={(on) => changeApp(p.type, on)} label={p.label} description={p.description} />
              {saveError?.key.startsWith(`${p.type}:`) && <SaveProblem error={saveError} retry={retry} />}
            </div>
          ))}
        </div>
      )}
      {data && email && (
        <div>
          {!email.available && (
            <div className="mb-3">
              <Banner
                tone="info"
                title="Email isn’t set up yet"
                action={
                  <Button size="sm" href="/settings/email" icon="mail">
                    Set up email
                  </Button>
                }
              >
                Set it up and you can choose what Drey emails you, too.
              </Banner>
            </div>
          )}
          <div>
            <div aria-hidden="true" className={cn(emailColumn ? COLUMNS : ONE_COLUMN, "pb-2")}>
              <span className="text-label tracking-[0.06em] text-muted uppercase">When</span>
              <span className="text-center text-label tracking-[0.06em] text-muted uppercase">In Drey</span>
              {emailColumn && <span className="text-center text-label tracking-[0.06em] text-muted uppercase">Email</span>}
            </div>
            {data.preferences.map((p) => (
              <div key={p.type} className="border-t border-line py-3">
                <div className={emailColumn ? COLUMNS : ONE_COLUMN}>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{p.label}</p>
                    <p className="text-small text-muted">{p.description}</p>
                  </div>
                  <div className="flex justify-center">
                    <Switch aria-label={`${p.label}: show in Drey`} checked={p.inApp} disabled={saving === `${p.type}:app`} onCheckedChange={(on) => changeApp(p.type, on)} />
                  </div>
                  {emailColumn && (
                    <div className="flex justify-center">
                      {p.email !== undefined && (
                        <Switch aria-label={`${p.label}: email me`} checked={p.email} disabled={saving === `${p.type}:email`} onCheckedChange={(on) => changeEmail(p.type, on)} />
                      )}
                    </div>
                  )}
                </div>
                {saveError?.key.startsWith(`${p.type}:`) && <SaveProblem error={saveError} retry={retry} />}
              </div>
            ))}
          </div>
          {emailColumn && (
            <>
              <p className="mt-3 text-small text-muted">
                Drey sends at most one email of each kind an hour, so a busy afternoon arrives as one message.
              </p>
              <QuietHours quiet={email.quiet} quietNow={email.quietNow} timeZone={email.timeZone} saving={saving === "quiet"} onChange={changeQuiet} />
              {saveError?.key === "quiet" && <SaveProblem error={saveError} retry={retry} />}
            </>
          )}
        </div>
      )}
      {canFolders && folders && <FolderOverrides onClose={() => setFolders(false)} />}
    </Card>
  );
}
