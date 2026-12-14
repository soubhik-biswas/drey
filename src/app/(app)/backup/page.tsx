"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { useUploads } from "@/components/UploadPanel";
import { destinations, type Dest } from "@/client/destinations";
import { formatBytes, formatWhen } from "@/client/format";
import { Banner, Button, Card, EmptyState, Field, Icon, Input, Mascot, PageHeader, Progress, Select, SkeletonRows, Switch, buttonClass, useMediaQuery } from "@/components/ui";
import { QrCode } from "@/components/account/QrCode";
import { JustSaved } from "@/components/photos/JustSaved";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

const ACTIVE = ["queued", "starting", "uploading", "paused"];

export default function BackupPage() {
  const [dests, setDests] = useState<Dest[]>([]);
  const [ready, setReady] = useState(false);
  const [dest, setDest] = useState(0);
  const [folder, setFolder] = useState("Phone backup");
  const [byMonth, setByMonth] = useState(true);
  const [device, setDevice] = useState("");
  const [wifiOnly, setWifiOnly] = useState(false);
  const [error, setError] = useState("");
  const [wifiBlocked, setWifiBlocked] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [destsFailed, setDestsFailed] = useState(false);
  const jobs = useUploads();
  const computer = useMediaQuery("(hover: hover) and (pointer: fine)");
  const [here, setHere] = useState(false);
  const fromPhone = computer && !here && !jobs.length;

  function loadDests() {
    setDestsFailed(false);
    destinations()
      .then(setDests, (e) => {
        setError(errorText(e));
        setDestsFailed(true);
      })
      .finally(() => setReady(true));
  }

  useEffect(() => {
    loadDests();
    try {
      const saved = JSON.parse(localStorage.getItem("drey-backup") ?? "{}");
      if (saved.folder !== undefined) setFolder(saved.folder);
      if (saved.byMonth !== undefined) setByMonth(saved.byMonth);
      if (saved.last) setLast(saved.last);
      if (saved.device !== undefined) setDevice(saved.device);
      else setDevice(/iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : /Android/.test(navigator.userAgent) ? "Android phone" : "");
      if (saved.wifiOnly !== undefined) setWifiOnly(saved.wifiOnly);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start(list: FileList | null) {
    setError("");
    setWifiBlocked(false);
    const d = dests[dest];
    if (!d || !list?.length) return;
    const conn = (navigator as unknown as { connection?: { type?: string } }).connection;
    if (wifiOnly && conn?.type && conn.type !== "wifi" && conn.type !== "ethernet") {
      setError("You're not on Wi-Fi, and “Only on Wi-Fi” is on. Connect to Wi-Fi or turn the setting off.");
      setWifiBlocked(true);
      return;
    }
    const sub = [folder, device].map((p) => p.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
    const prefix = d.prefix + (sub ? sub + "/" : "");
    try {
      if (sub) {
        let parent = d.prefix;
        for (const part of sub.split("/")) {
          try {
            await api("/folders", { body: { bucket: d.bucketId, prefix: parent, name: part } });
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 409)) throw err;
          }
          parent += part + "/";
        }
      }
      const files = [...list].map((file) => {
        const t = new Date(file.lastModified || Date.now());
        return { file, path: byMonth ? `${t.getFullYear()}/${pad(t.getMonth() + 1)}/${file.name}` : file.name };
      });
      uploads().add(files, d.bucketId, prefix, "skipSame");
      const when = new Date().toISOString();
      setLast(when);
      try {
        localStorage.setItem("drey-backup", JSON.stringify({ folder, byMonth, last: when, device, wifiOnly }));
      } catch {}
    } catch (err) {
      setError(errorText(err));
    }
  }

  const done = jobs.filter((j) => j.status === "done").length;
  const skipped = jobs.filter((j) => j.status === "skipped").length;
  const failed = jobs.filter((j) => j.status === "error" || j.status === "conflict").length;
  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const left = active.reduce((a, j) => a + j.file.size - j.loaded, 0);
  const finished = jobs.length > 0 && active.length === 0;
  const pct = jobs.length ? Math.round(((done + skipped) / jobs.length) * 100) : 0;
  const running = active.some((j) => j.status !== "paused");
  const paused = !running && active.some((j) => j.status === "paused");
  const step = Math.max(1, Math.min(25, Math.ceil(jobs.length / 10)));
  const reached = Math.floor((done + skipped) / step) * step;
  const needLook = failed ? `, ${failed.toLocaleString("en-GB")} need a look in the upload panel` : "";
  const milestone = !jobs.length
    ? ""
    : finished
      ? `Backup finished: ${done.toLocaleString("en-GB")} uploaded, ${skipped.toLocaleString("en-GB")} already backed up${needLook}.`
      : paused
        ? `Backup paused at ${(done + skipped).toLocaleString("en-GB")} of ${jobs.length.toLocaleString("en-GB")}${needLook}.`
        : `Backing up: ${reached.toLocaleString("en-GB")} of ${jobs.length.toLocaleString("en-GB")} done${needLook}.`;
  const now = new Date();
  const path = [dests[dest]?.label, folder, device].map((p) => (p ?? "").trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);

  const choose = (
    <label className={buttonClass({ variant: active.length ? "default" : "primary", size: "lg", block: true, className: "cursor-pointer has-[:focus-visible]:focus-ring" })}>
      <Icon name="photos" size={18} />
      Choose photos and videos
      <input
        type="file"
        accept="image/*,video/*"
        multiple
        className="sr-only"
        onChange={(e) => (start(e.target.files), (e.target.value = ""))}
      />
    </label>
  );

  return (
    <div className="page-form">
      <PageHeader
        title="Phone backup"
        description={
          fromPhone
            ? "Back up the photos and videos on your phone. Drey uploads them straight to your storage and skips any already there with the same name and size."
            : computer
              ? "Pick photos and videos from this computer. Drey uploads them straight to your storage and skips any already there with the same name and size."
              : "Pick photos and videos from your camera roll. Drey uploads them straight to your storage and skips any already there with the same name and size."
        }
      />

      {error && (
        <Banner
          tone="bad"
          className="mt-5"
          action={
            wifiBlocked ? (
              <Button
                size="sm"
                type="button"
                onClick={() => {
                  setWifiOnly(false);
                  setWifiBlocked(false);
                  setError("");
                }}
              >
                Turn off Only on Wi-Fi
              </Button>
            ) : destsFailed ? (
              <Button
                size="sm"
                type="button"
                icon="refresh"
                onClick={() => {
                  setError("");
                  loadDests();
                }}
              >
                Try again
              </Button>
            ) : undefined
          }
        >
          {error}
        </Banner>
      )}

      {!ready && <SkeletonRows rows={4} label="Loading backup settings" className="mt-6" />}

      {ready && !dests.length && !destsFailed && (
        <EmptyState
          pose="locked"
          drawKey="backup-none"
          className="mt-6"
          title="Nowhere to back up to yet"
          description="You don't have a folder you can upload to. Ask the owner to share one with you as an uploader or editor."
        />
      )}

      {ready && dests.length > 0 && fromPhone && (
        <Card padding="lg" className="mt-6 flex flex-col items-center text-center">
          <QrCode text={`${window.location.origin}/backup`} label="QR code that opens Phone backup on your phone" size={184} />
          <h2 className="mt-5 text-h3 text-ink">Open Drey on your phone</h2>
          <p className="mt-1.5 max-w-[40ch] text-body text-muted">
            Point your phone’s camera at this code, sign in, and choose what to back up. Your camera roll is on the phone, so the backup starts there.
          </p>
          <p className="mt-3 max-w-[44ch] text-small text-muted">
            No camera to hand? Open <span className="font-mono [overflow-wrap:anywhere] text-ink">{`${window.location.host}/backup`}</span> in your phone’s browser.
          </p>
          <Button type="button" variant="ghost" className="mt-4" onClick={() => setHere(true)}>
            Back up from this computer instead
          </Button>
        </Card>
      )}

      {ready && dests.length > 0 && !fromPhone && (
        <>
          <div className="mt-4 flex justify-center">
            <Mascot pose={finished ? "celebrating" : jobs.length ? "carrying" : "hello"} size={100} hop={finished} />
          </div>

          {jobs.length > 0 && (
            <Card padding="md" className="mt-2">
              <div className="flex items-baseline gap-2">
                <p className="flex-1 font-semibold text-ink">
                  {finished ? `Backed up ${done + skipped} of ${jobs.length}` : `Backing up ${done + skipped} of ${jobs.length}`}
                </p>
                {!finished && <span className="text-small text-muted tnum">{formatBytes(left)} left</span>}
              </div>
              <Progress value={pct} tone={finished ? "ok" : "action"} label="Backup progress" className="mt-3" />
              <p className="mt-2.5 text-small text-muted tnum">
                {done.toLocaleString("en-GB")} uploaded · {skipped.toLocaleString("en-GB")} already backed up
                {failed > 0 && <span className="text-bad"> · {failed.toLocaleString("en-GB")} need a look in the upload panel</span>}
              </p>
              {!finished && (
                <p className="mt-2 text-small text-muted">
                  Keep Drey open until it finishes. Phones pause web apps in the background; big videos pick up from the last finished part next time.
                </p>
              )}
              {running && (
                <Button type="button" variant="primary" block icon="pause" className="mt-4" onClick={() => uploads().pauseAll()}>
                  Pause backup
                </Button>
              )}
              {paused && (
                <Button type="button" variant="primary" block icon="play" className="mt-4" onClick={() => uploads().resumeAll()}>
                  Resume backup
                </Button>
              )}
            </Card>
          )}
          <p role="status" className="sr-only">
            {milestone}
          </p>

          <Card padding="none" className="mt-4 px-4">
            <Switch
              checked={wifiOnly}
              onCheckedChange={setWifiOnly}
              label="Only on Wi-Fi"
              description="Where the browser can tell"
              className="py-3.5"
            />
            <Switch
              checked={byMonth}
              onCheckedChange={setByMonth}
              label="Sort into year and month folders"
              description={`For example ${now.getFullYear()}/${pad(now.getMonth() + 1)}/…`}
              className="border-t border-line py-3.5"
            />
            <div className="flex items-center gap-4 border-t border-line py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">Full size</span>
                <span className="block text-small text-muted">Original quality, nothing is compressed</span>
              </span>
              <Icon name="ok" size={18} className="text-ok" />
            </div>
            <div className="border-t border-line py-3.5">
              <div className="flex items-center gap-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">Save to</span>
                  <span className="block text-small break-words text-muted">{path.join(" / ")}</span>
                </span>
                <Button size="sm" variant="ghost" type="button" iconEnd={editing ? "chev-d" : "chev-r"} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
                  {editing ? "Done" : "Change"}
                </Button>
              </div>
              {editing && (
                <div className="mt-4 flex flex-col gap-4 pb-1 motion-safe:animate-rise-in">
                  <Field label="Back up to">
                    <Select block value={dest} onChange={(e) => setDest(Number(e.target.value))}>
                      {dests.map((d, i) => (
                        <option key={d.label} value={i}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Folder">
                    <Input inputClassName="font-mono" value={folder} onChange={(e) => setFolder(e.target.value)} />
                  </Field>
                  <Field label="This device's folder" optional>
                    <Input inputClassName="font-mono" value={device} onChange={(e) => setDevice(e.target.value)} placeholder="Pixel 9" />
                  </Field>
                </div>
              )}
            </div>
          </Card>

          <div className="mt-5">{choose}</div>
          {last && <p className="mt-2.5 text-center text-small text-muted">Last backup started {formatWhen(new Date(last).getTime(), { style: "sentence" })}.</p>}
          {!jobs.length && (
            <p className="mt-2 text-center text-small text-muted">
              Keep Drey open until this finishes. Phones pause web apps in the background; big videos pick up from the last finished part next time.
            </p>
          )}

          <JustSaved jobs={jobs} />
        </>
      )}
    </div>
  );
}
