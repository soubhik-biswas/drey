"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { updateSteps } from "@/client/hosting-help";
import type { Hosting } from "@/lib/hosting";
import { formatDay, formatWhen } from "@/client/format";
import { Banner, Button, Card, CardHeader, Icon, PageHeader, Skeleton, SkeletonRows } from "@/components/ui";
import { SettingRow } from "@/components/settings/parts";
import { SettingsFrame } from "../SettingsNav";
import { UpdateRunner } from "@/components/settings/UpdateRunner";

type About = {
  name: string;
  version: string;
  licence: string;
  description: string;
  build: { commit: string | null; builtAt: number | null; node: string; platform: string; mode: string; schema: number };
  startedAt: number;
  instance: string;
  updateFeed: boolean;
  updateCommand?: boolean;
  hosting: Hosting;
  source?: string | null;
};

type Update =
  | { state: "off" }
  | { state: "current"; latest: string; checkedAt: number; url: string | null }
  | { state: "available"; latest: string; notes: string[]; url: string | null; publishedAt: number | null; checkedAt: number }
  | { state: "error"; error: string; checkedAt: number };

function HowToUpdate({ intro, hosting }: { intro: React.ReactNode; hosting: Hosting }) {
  const steps = updateSteps(hosting);
  if (!steps.length)
    return (
      <>
        <p className="mt-1 text-small text-muted">
          {intro} Drey runs on {hosting.name}, which installs new versions for you: deploy the newest version from {hosting.name}.
        </p>
        <p className="mt-3 text-small text-muted">Your database and settings stay in the data folder, so nothing is lost. The database updates itself the first time the new version starts. People see an error page for the minute or so it takes to restart.</p>
      </>
    );
  return (
    <>
      <p className="mt-1 text-small text-muted">{intro}</p>
      <div className="mt-4 grid gap-3">
        {steps.map((s) => (
          <div key={s.title} className="min-w-0">
            <p className="mb-1.5 text-small font-semibold text-ink">{s.title}</p>
            <pre className="overflow-x-auto rounded-md border border-line bg-sunken px-3 py-2.5 font-mono text-small text-ink">{s.code}</pre>
          </div>
        ))}
      </div>
      <p className="mt-3 text-small text-muted">Your database and settings stay in the data folder, so nothing is lost. The database updates itself the first time the new version starts. People see an error page for the minute or so it takes to restart.</p>
      <p className="mt-2 text-small text-muted">
        To update from this page instead, set <code className="font-mono">DREY_UPDATE_COMMAND</code> on the server to the command that updates it, such as the lines above joined with <code className="font-mono">&amp;&amp;</code>.
      </p>
    </>
  );
}

function UpdateCard({ about, onUpdated }: { about: About; onUpdated: () => void }) {
  const runner = (offer: boolean) => (about.updateCommand ? <UpdateRunner offer={offer} version={about.version} onFinished={onUpdated} /> : null);
  const [update, setUpdate] = useState<Update | null>(about.updateFeed ? null : { state: "off" });
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  const check = async (force: boolean) => {
    setChecking(true);
    setError("");
    try {
      setUpdate((await api<{ update: Update }>("/about/check", { body: { force } })).update);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (about.updateFeed) void check(false);
  }, [about.updateFeed]);

  const again = (
    <Button size="sm" icon="refresh" loading={checking} onClick={() => void check(true)}>
      {checking ? "Checking" : "Check again"}
    </Button>
  );

  if (error)
    return (
      <Banner tone="bad" title="Couldn't check for updates" action={again}>
        {error}
      </Banner>
    );

  if (!update)
    return (
      <Card aria-busy="true">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="mt-3 h-3 w-72 max-w-full" />
        <span className="sr-only">Checking for a newer version</span>
      </Card>
    );

  if (update.state === "off")
    return (
      <Card>
        <CardHeader title={`You're on Drey ${about.version}`} />
        {about.updateCommand ? (
          <>
            <p className="mt-1 text-small text-muted">
              Drey doesn't look for new versions by itself, so it can't tell whether one is out. To see them here, set <code className="font-mono">DREY_UPDATE_URL</code> on the server. Updating runs your update command either way.
            </p>
            {runner(true)}
          </>
        ) : (
          <HowToUpdate
            hosting={about.hosting}
            intro={
              <>
                Drey doesn't look for new versions by itself. To see them here, set <code className="font-mono">DREY_UPDATE_URL</code> on the server to your release feed.
              </>
            }
          />
        )}
      </Card>
    );

  if (update.state === "error")
    return (
      <Card>
        <CardHeader title={`You're on Drey ${about.version}`} actions={again} />
        <Banner tone="warn" className="mt-3" title="Couldn't reach the release feed">
          {update.error} Checked {formatWhen(update.checkedAt, { style: "sentence" })}.
        </Banner>
        {about.updateCommand ? runner(true) : <HowToUpdate hosting={about.hosting} intro="You can still update by hand." />}
      </Card>
    );

  if (update.state === "current")
    return (
      <Card>
        <CardHeader title="You're up to date" description={`Drey ${about.version} is the newest release. Checked ${formatWhen(update.checkedAt, { style: "sentence" })}.`} actions={again} />
        {runner(false)}
      </Card>
    );

  return (
    <Card>
      <CardHeader
        title={`Drey ${update.latest} is ready`}
        description={`You're on ${about.version}.${update.publishedAt ? ` Released ${formatDay(update.publishedAt)}.` : ""}`}
        actions={again}
      />
      {update.notes.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {update.notes.map((n) => (
            <li key={n} className="flex items-start gap-2 text-body text-ink">
              <Icon name="check" size={16} className="mt-0.5 shrink-0 text-ok" />
              <span className="min-w-0">{n}</span>
            </li>
          ))}
        </ul>
      )}
      {update.url && (
        <div className="mt-4">
          <Button size="sm" icon="external" href={update.url} external target="_blank" rel="noreferrer">
            Read the full release notes
          </Button>
        </div>
      )}
      {about.updateCommand ? (
        runner(true)
      ) : (
        <div className="mt-5 border-t border-line pt-4">
          <p className="font-semibold text-ink">How to update</p>
          <HowToUpdate hosting={about.hosting} intro={about.hosting.kind === "host" ? null : "Run these on the server where Drey lives."} />
        </div>
      )}
    </Card>
  );
}

export default function AboutPage() {
  const [about, setAbout] = useState<About | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    api<About>("/about").then(
      (a) => (setAbout(a), setError("")),
      (e) => setError(errorText(e)),
    );
  useEffect(() => {
    void load();
  }, []);

  const host = (() => {
    try {
      return about ? new URL(about.instance).host : "";
    } catch {
      return about?.instance ?? "";
    }
  })();

  return (
    <SettingsFrame>
      <PageHeader title="About and update" />
      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {!about && !error && <SkeletonRows rows={5} label="Loading version details" />}
      {about && (
        <div className="flex flex-col gap-4">
          <UpdateCard about={about} onUpdated={() => void load()} />
          <Card>
            <CardHeader title="About" />
            <div className="mt-2">
              {(
                [
                  ["Version", about.version],
                  ["Licence", about.licence],
                  ...(about.source
                    ? ([
                        [
                          "Source",
                          <a key="source" href={about.source} target="_blank" rel="noreferrer" className="hit-area relative rounded-xs underline">
                            {about.source.replace(/^https?:\/\//, "")}
                          </a>,
                        ],
                      ] as const)
                    : []),
                  ["Your data", "Your own storage"],
                  [
                    "Town names in Places",
                    <span key="towns" className="break-normal">
                      From{" "}
                      <a href="https://www.geonames.org" target="_blank" rel="noreferrer" className="hit-area relative rounded-xs underline">
                        GeoNames
                      </a>
                      , free to use with credit (
                      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="hit-area relative rounded-xs underline">
                        CC BY 4.0
                      </a>
                      )
                    </span>,
                  ],
                  ["Instance", host],
                  ["Running since", formatWhen(about.startedAt)],
                  ["Build", [about.build.commit ? `Commit ${about.build.commit}` : null, about.build.builtAt ? `built ${formatDay(about.build.builtAt)}` : null, about.build.mode === "production" ? "Production" : "Development"].filter(Boolean).join(" · ")],
                  ["Server", about.build.platform],
                  ["Node.js", about.build.node],
                  ["Database version", String(about.build.schema)],
                ] as const
              ).map(([k, v]) => (
                <SettingRow key={k} title={<span className="font-normal text-muted">{k}</span>} className="py-3">
                  <span className="min-w-0 text-right break-all text-ink tnum">{v}</span>
                </SettingRow>
              ))}
            </div>
          </Card>
        </div>
      )}
    </SettingsFrame>
  );
}
