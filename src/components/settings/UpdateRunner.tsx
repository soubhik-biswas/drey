"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatTime, formatWhen } from "@/client/format";
import { Banner, Button, Skeleton, StatusDot } from "@/components/ui";

type Run = {
  id: number;
  state: "scheduled" | "running" | "done" | "failed" | "cancelled" | "restarted";
  runAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  output: string;
};
export type UpdateState = { configured: boolean; run: Run | null; scheduled: Run | null; night: number };

const ENDED: Record<string, { tone: "ok" | "bad" | "info" | "idle"; title: string }> = {
  done: { tone: "ok", title: "The last update finished" },
  restarted: { tone: "info", title: "Drey restarted during the last update" },
  failed: { tone: "bad", title: "The last update didn’t finish" },
  cancelled: { tone: "idle", title: "The scheduled update was cancelled" },
};

function Output({ text, live }: { text: string; live?: boolean }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      role={live ? "log" : undefined}
      aria-label="Update output"
      tabIndex={0}
      className="mt-3 max-h-64 overflow-auto rounded-md border border-line bg-sunken px-3 py-2.5 font-mono text-small whitespace-pre-wrap break-words text-ink"
    >
      {text.trim() || "No output yet."}
    </pre>
  );
}

export function UpdateRunner({ offer, version, onFinished }: { offer: boolean; version: string; onFinished: () => void }) {
  const [state, setState] = useState<UpdateState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"now" | "tonight" | "cancel" | null>(null);
  const [away, setAway] = useState(false);
  const [showOutput, setShowOutput] = useState(false);
  const [tick, setTick] = useState(0);
  const watching = useRef(false);

  const load = async () => {
    try {
      const s = await api<UpdateState>("/about/update");
      setState(s);
      setError(null);
      setAway(false);
      return s;
    } catch (err) {
      if (watching.current) setAway(true);
      else setError(errorText(err));
      return null;
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const running = state?.run?.state === "running" || away;
  useEffect(() => {
    if (!running) return;
    watching.current = true;
    let live = true;
    const t = window.setTimeout(async () => {
      const s = await load();
      if (!live) return;
      if (s && s.run?.state !== "running") {
        watching.current = false;
        onFinished();
      }
      setTick((n) => n + 1);
    }, away ? 3000 : 1500);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, away, tick]);

  const act = async (kind: "now" | "tonight" | "cancel") => {
    setBusy(kind);
    setError(null);
    try {
      const s =
        kind === "cancel"
          ? await api<UpdateState>("/about/update/schedule", { method: "DELETE" })
          : await api<UpdateState>("/about/update", { body: { when: kind } });
      setState(s);
      if (kind === "now") setShowOutput(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (!state && !error)
    return (
      <div className="mt-4" aria-busy="true">
        <Skeleton className="h-10 w-64 max-w-full" />
        <span className="sr-only">Checking the update command</span>
      </div>
    );

  if (!state)
    return (
      <Banner
        tone="bad"
        className="mt-4"
        action={
          <Button size="sm" icon="refresh" onClick={() => void load()}>
            Try again
          </Button>
        }
      >
        {error}
      </Banner>
    );

  if (!state.configured) return null;

  const run = state.run;
  const scheduled = state.scheduled;

  if (running && run) {
    return (
      <div className="mt-4 rounded-lg border border-line bg-surface p-4">
        <div aria-live="polite">
          <StatusDot tone="busy" label={away ? "Drey is restarting" : "Updating Drey"} />
        </div>
        <p className="mt-1 text-small text-muted">
          {away
            ? "Drey went quiet, which usually means the new version is starting. This page checks again every few seconds."
            : `Started ${formatWhen(run.startedAt ?? run.runAt, { style: "sentence" })}. People see an error page for the minute or so Drey takes to restart.`}
        </p>
        <Output text={run.output} live />
      </div>
    );
  }

  const ended = run && ENDED[run.state];
  return (
    <div className="mt-4 flex flex-col gap-3">
      {error && <Banner tone="bad">{error}</Banner>}
      {scheduled ? (
        <Banner
          tone="info"
          icon="clock"
          title={`Update scheduled for ${formatWhen(scheduled.runAt, { style: "sentence" })}`}
          action={
            <Button size="sm" loading={busy === "cancel"} onClick={() => void act("cancel")}>
              Cancel it
            </Button>
          }
        >
          Drey runs the update command then. Leave the server on.
        </Banner>
      ) : null}
      {offer && (
        <>
          <div className="flex flex-wrap gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
            <Button variant="primary" icon="update" loading={busy === "now"} disabled={!!busy} onClick={() => void act("now")}>
              {busy === "now" ? "Starting" : "Update now"}
            </Button>
            {!scheduled && (
              <Button icon="clock" loading={busy === "tonight"} disabled={!!busy} onClick={() => void act("tonight")}>
                Tonight at {formatTime(state.night)}
              </Button>
            )}
          </div>
          <p className="text-small text-muted">
            Runs the update command set on the server{scheduled ? "" : `, now or ${formatWhen(state.night, { style: "sentence" })}`}. You’re on {version}. People see an error page for the minute or so Drey takes to restart.
          </p>
        </>
      )}
      {ended && run && (
        <div className="rounded-lg border border-line p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusDot tone={ended.tone} label={ended.title} />
            <span className="text-small text-muted">
              {formatWhen(run.finishedAt ?? run.startedAt ?? run.runAt, { style: "sentence" })}
              {run.state === "failed" && run.exitCode !== null ? ` · stopped with code ${run.exitCode}` : ""}
            </span>
            {run.output && (
              <Button size="sm" variant="ghost" className="ml-auto" aria-expanded={showOutput} onClick={() => setShowOutput((s) => !s)}>
                {showOutput ? "Hide output" : "Show output"}
              </Button>
            )}
          </div>
          {run.state === "failed" && <p className="mt-1 text-small text-muted">Check the output, fix the problem on the server, then update again.</p>}
          {showOutput && run.output && <Output text={run.output} />}
        </div>
      )}
    </div>
  );
}
