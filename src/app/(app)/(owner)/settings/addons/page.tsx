"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { RetryButton } from "@/components/settings/RetryButton";
import { Badge, Banner, Button, Card, CardHeader, Checkbox, PageHeader, Progress, Switch } from "@/components/ui";
import { ChecksSkeleton } from "@/components/settings/waiting";
import { AddonsSkeleton } from "./loading";
import { PathText } from "@/components/admin/PathText";
import { Stat, TileIcon } from "@/components/settings/parts";

const TYPES: [string, string][] = [
  ["pdf", "PDF"],
  ["docx", "Word .docx and PowerPoint .pptx"],
  ["odf", "OpenDocument text and slides"],
  ["text", "Text, Markdown, CSV and code"],
  ["sheets", "Spreadsheets (.xlsx, .ods)"],
  ["ocr", "Text in photos (slow)"],
];

export default function AddonsPage() {
  const [data, setData] = useState<any>(null);
  const [buckets, setBuckets] = useState<{ id: number; name: string }[] | null>(null);
  const [bucketsError, setBucketsError] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<(() => unknown) | null>(null);
  const [saving, setSaving] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  const load = () =>
    api("/settings").then(
      (d) => (setData(d), setError(""), setRetry(null)),
      (e) => (setError(errorText(e)), setRetry(() => load)),
    );
  const loadBuckets = () => {
    setBucketsError("");
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then(
      (r) => setBuckets(r.buckets),
      (e) => setBucketsError(errorText(e)),
    );
  };
  useEffect(() => {
    void load();
    loadBuckets();
  }, []);

  async function patch(addons: Record<string, unknown>) {
    if (saving) return;
    setError("");
    setRetry(null);
    setSaving(true);
    try {
      await api("/settings", { method: "PATCH", body: { addons } });
      await load();
    } catch (e) {
      setError(errorText(e));
      setRetry(() => () => patch(addons));
    } finally {
      setSaving(false);
    }
  }

  async function readAgain() {
    setError("");
    setRetry(null);
    setRereading(true);
    try {
      await api("/addons/search/reindex", { body: {} });
      await load();
    } catch (e) {
      setError(errorText(e));
      setRetry(() => readAgain);
    } finally {
      setRereading(false);
    }
  }

  const errorBanner = error ? (
    <Banner
      tone="bad"
      className="mb-4"
      action={retry && <RetryButton onRetry={retry} />}
    >
      {error}
    </Banner>
  ) : null;

  const header = <PageHeader title="Add-ons" description="Add-ons run inside Drey's background worker. They read files with short-lived signed addresses and never change anything in your storage." />;

  if (!data)
    return (
      <>
        {header}
        {errorBanner ?? <AddonsSkeleton label="Loading add-ons" />}
      </>
    );

  const a = data.settings.addons;
  const c = data.content;
  const env = data.environment;
  const chosenBuckets: number[] = a.searchBuckets ?? (buckets ?? []).map((b) => b.id);
  const total = c.indexed + c.pending + c.failed;

  return (
    <>
      {header}
      {errorBanner}

      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card as="section" padding="md" aria-labelledby="addon-search">
          <div className="flex items-start gap-3">
            <TileIcon icon="search" />
            <div className="min-w-0 flex-1">
              <h2 id="addon-search" className="text-body-lg font-semibold text-ink">
                Search
              </h2>
              <p className="text-small text-muted">Finds words inside PDFs, documents and text files.</p>
            </div>
            {!a.search ? <Badge>Off</Badge> : a.searchPaused ? <Badge tone="warn" icon="pause">Paused</Badge> : <Badge tone="ok">Running</Badge>}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line pt-4">
            <Switch label="Read documents" labelPosition="end" checked={a.search} busy={saving} onCheckedChange={(on) => void patch({ search: on })} className="flex-1" />
            {a.search && (
              <Button size="sm" type="button" variant="ghost" icon={a.searchPaused ? "play" : "pause"} disabled={saving} onClick={() => void patch({ searchPaused: !a.searchPaused })}>
                {a.searchPaused ? "Resume" : "Pause"}
              </Button>
            )}
          </div>
        </Card>

        <Card as="section" padding="md" aria-labelledby="addon-posters">
          <div className="flex items-start gap-3">
            <TileIcon icon="video" />
            <div className="min-w-0 flex-1">
              <h2 id="addon-posters" className="text-body-lg font-semibold text-ink">
                Video posters and details
              </h2>
              <p className="text-small text-muted">Uses ffmpeg to grab a frame for each video's tile and ffprobe to read its length and format. It reads the start of the video straight from your storage.</p>
            </div>
            {a.posters ? <Badge tone="ok">Running</Badge> : <Badge>Off</Badge>}
          </div>
          <div className="mt-4 border-t border-line pt-4">
            <Switch label="Make video posters" labelPosition="end" checked={a.posters} busy={saving} onCheckedChange={(on) => void patch({ posters: on })} />
          </div>
          {!env.ffmpeg && (
            <Banner tone="warn" className="mt-4" title="ffmpeg isn't installed on this server">
              Install ffmpeg where Drey runs, then reload this page.
            </Banner>
          )}
        </Card>
      </div>

      {a.search && (
        <Card as="section" padding="lg" className="mt-4 motion-safe:animate-rise-in">
          <CardHeader title="Search settings" description="What Drey reads, and from where." />

          <dl className="grid grid-cols-3 gap-4">
            <Stat label="Documents read" value={c.indexed.toLocaleString("en-GB")} />
            <Stat label="Waiting" value={c.pending.toLocaleString("en-GB")} />
            <Stat label="Couldn't read" value={c.failed.toLocaleString("en-GB")} className={c.failed > 0 ? "[&_dd]:text-bad" : undefined} />
          </dl>
          {total > 0 && <Progress className="mt-4" value={(c.indexed / total) * 100} tone={a.searchPaused ? "muted" : "action"} label="Documents read" />}
          {c.failed > 0 && (
            <div className="mt-3">
              <Button size="sm" type="button" variant="ghost" iconEnd={showFailed ? "chev-d" : "chev-r"} aria-expanded={showFailed} onClick={() => setShowFailed(!showFailed)}>
                {showFailed ? "Hide" : "See why"}
              </Button>
              {showFailed && (
                <ul className="mt-2 flex flex-col gap-1 rounded-md bg-sunken p-3 font-mono text-small text-muted motion-safe:animate-rise-in">
                  {c.failedExamples.map((k: string) => (
                    <li key={k}>
                      <PathText path={k} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-6 grid gap-6 border-t border-line pt-5 sm:grid-cols-2">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-3 text-small font-semibold text-ink">File types to read</legend>
              <div className="flex flex-col gap-3">
                {TYPES.map(([id, label]) => {
                  const missing = id === "pdf" && !c.pdf ? "Needs pdftotext (poppler-utils) on the server." : id === "ocr" && !c.ocr ? "Needs the text-reading tool (tesseract) on the server. Settings › General says how to add it." : null;
                  return (
                    <Checkbox
                      key={id}
                      label={label}
                      description={missing && <span className="text-warn">{missing}</span>}
                      checked={a.searchTypes.includes(id)}
                      disabled={!!missing}
                      busy={saving}
                      onCheckedChange={(on) => void patch({ searchTypes: on ? [...a.searchTypes, id] : a.searchTypes.filter((t: string) => t !== id) })}
                    />
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-3 text-small font-semibold text-ink">Storage to search</legend>
              {bucketsError ? (
                <Banner
                  tone="bad"
                  title="Couldn't load your storage"
                  action={
                    <Button size="sm" type="button" icon="refresh" onClick={loadBuckets}>
                      Try again
                    </Button>
                  }
                >
                  {bucketsError}
                </Banner>
              ) : buckets === null ? (
                <ChecksSkeleton label="Loading storage" />
              ) : buckets.length ? (
                <div className="flex flex-col gap-3">
                  {buckets.map((b) => (
                    <Checkbox
                      key={b.id}
                      label={<span className="font-mono text-small">{b.name}</span>}
                      checked={chosenBuckets.includes(b.id)}
                      busy={saving}
                      onCheckedChange={(on) => void patch({ searchBuckets: on ? [...chosenBuckets, b.id] : chosenBuckets.filter((id) => id !== b.id) })}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-small text-muted">No storage connected yet.</p>
              )}
            </fieldset>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line pt-5 max-sm:flex-col max-sm:items-stretch">
            <p className="min-w-0 flex-1 basis-64 text-small text-muted">
              Reading a file downloads it from your storage to this server, which your storage provider charges for as data sent out when Drey runs outside your storage's region.
            </p>
            <Button type="button" icon="refresh" loading={rereading} onClick={() => void readAgain()}>
              {rereading ? "Starting" : "Read everything again"}
            </Button>
          </div>
        </Card>
      )}
    </>
  );
}
