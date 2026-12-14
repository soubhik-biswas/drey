"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatWhen } from "@/client/format";
import { Badge, Banner, Button, EmptyState, FileIcon, fileKind, IconButton, Menu, PageHeader, SkeletonRows, cn, toast, type MenuEntry } from "@/components/ui";
import { AccessTabs } from "@/components/access/AccessTabs";
import { BlockedAddresses, type BlockedAddress } from "@/components/access/BlockedAddresses";

type Report = {
  id: number;
  shareId: number;
  reason: "private" | "harmful" | "other";
  reasonText: string;
  details: string | null;
  email: string | null;
  status: "open" | "dismissed" | "paused" | "ended";
  createdAt: number;
  handledAt: number | null;
  targetName: string;
  targetType: string;
  address?: { known: boolean; blocked: boolean };
  link: { url: string | null; state: "active" | "paused" | "stopped" | "ended"; endsAt: number };
};

const GRID = "grid items-start gap-3 px-4 py-3 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_200px_150px_auto]";

const OUTCOME: Record<Report["status"], string> = { open: "", dismissed: "Dismissed", paused: "Link paused", ended: "Link ended" };

type RunResult = { reports: Report[]; blocked?: BlockedAddress[]; dismissedIds?: number[] };
type Run = (key: string, path: string, done: string, opts?: { body?: Record<string, unknown>; undo?: (r: RunResult) => void; description?: string }) => void;

function ReportRow({ report, busy, run }: { report: Report; busy: string; run: Run }) {
  const open = report.status === "open";
  const live = report.link.state === "active";
  const paused = report.link.state === "paused";
  const address = report.address;
  const unblock = () => run(`unblock:${report.id}`, `/access/reports/${report.id}/unblock`, "Address unblocked");
  const more: MenuEntry[] = [
    ...(paused
      ? [{ label: "Resume link", icon: "play" as const, onSelect: () => run(`resume:${report.id}`, `/access/links/${report.shareId}/resume`, "Link resumed") }]
      : []),
    ...(open
      ? [{ label: "Dismiss", icon: "close" as const, onSelect: () => run(`dismiss:${report.id}`, `/access/reports/${report.id}/dismiss`, "Report dismissed") }]
      : []),
    ...(live || paused
      ? [
          {
            label: "End link",
            icon: "link-off" as const,
            danger: true,
            onSelect: () => run(`end:${report.id}`, `/access/reports/${report.id}/end`, "Link ended. Nobody can open it now."),
          },
        ]
      : []),
    ...(address?.known
      ? [
          "separator" as const,
          address.blocked
            ? { label: "Unblock address", icon: "unlock" as const, onSelect: unblock }
            : {
                label: "Block address",
                icon: "shield-check" as const,
                onSelect: () =>
                  run(`block:${report.id}`, `/access/reports/${report.id}/block`, "Blocked the address this report came from", {
                    undo: (r) =>
                      run(`unblock:${report.id}`, `/access/reports/${report.id}/unblock`, "Address unblocked and its reports reopened", {
                        body: { reopen: r.dismissedIds ?? [] },
                      }),
                    description: "Its open reports were dismissed. Visits and reports from there are turned away.",
                  }),
              },
        ]
      : []),
  ];
  return (
    <div role="row" className={cn(GRID, "border-t border-line transition-opacity duration-(--duration-base) ease-drey", !open && "opacity-70")}>
      <div role="cell" className="flex min-w-0 items-start gap-3">
        <FileIcon kind={report.targetType === "file" ? fileKind(report.targetName) : "folder"} size="sm" />
        <div className="min-w-0">
          <p className="font-medium text-ink ellipsis">
            {report.targetName} <span className="font-normal text-muted">· public link</span>
          </p>
          <p className="mt-0.5 flex flex-wrap gap-2 text-caption text-muted">
            {paused && (
              <Badge tone="warn" icon="pause">
                Paused
              </Badge>
            )}
            {(report.link.state === "stopped" || report.link.state === "ended") && <Badge tone="bad">Ended</Badge>}
            {address?.blocked && (
              <Badge tone="bad" icon="shield-check">
                Sender blocked
              </Badge>
            )}
            {!open && (
              <span>
                {OUTCOME[report.status]}
                {report.handledAt ? ` · ${formatWhen(report.handledAt)}` : ""}
              </span>
            )}
          </p>
          <p className="mt-1 text-small text-ink md:hidden">
            {report.reasonText} · {formatWhen(report.createdAt)}
          </p>
          {report.details && <p className="mt-2 max-w-[60ch] rounded-md bg-sunken px-3 py-2 text-small text-ink">“{report.details}”</p>}
          {report.email && (
            <p className="mt-1 text-small text-muted">
              Reply to <a href={`mailto:${report.email}`}>{report.email}</a>
            </p>
          )}
        </div>
      </div>
      <div role="cell" className="text-body text-ink max-md:hidden">
        {report.reasonText}
      </div>
      <div role="cell" className="text-body text-muted max-md:hidden" title={formatDateTime(report.createdAt)}>
        {formatWhen(report.createdAt)}
      </div>
      <div role="cell" className="flex items-center justify-end gap-2">
        {report.link.url && (live || paused) && (
          <Button size="sm" href={report.link.url} external iconEnd="external" className="max-sm:hidden">
            Open
          </Button>
        )}
        {live && (
          <Button
            size="sm"
            type="button"
            icon="pause"
            loading={busy === `pause:${report.id}`}
            onClick={() => run(`pause:${report.id}`, `/access/reports/${report.id}/pause`, "Link paused. Nobody can open it until you resume it.")}
          >
            Pause link
          </Button>
        )}
        {more.length > 0 && <Menu trigger={<IconButton icon="more" label={`More for the report on ${report.targetName}`} dense />} items={more} />}
      </div>
    </div>
  );
}

export default function AccessReportsPage() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState<{ text: string; retry: () => void } | null>(null);
  const [version, setVersion] = useState(0);
  const [blocked, setBlocked] = useState<BlockedAddress[] | null>(null);
  const [blockedError, setBlockedError] = useState("");

  const loadBlocked = () => {
    setBlockedError("");
    return api<{ blocked: BlockedAddress[] }>("/access/blocked").then(
      (r) => setBlocked(r.blocked),
      (e) => setBlockedError(errorText(e)),
    );
  };
  useEffect(() => {
    void loadBlocked();
  }, []);

  const [retrying, setRetrying] = useState(false);
  // A failed load keeps its banner up while the next try runs.
  const load = () =>
    api<{ reports: Report[] }>("/access/reports").then(
      (r) => (setError(""), setReports(r.reports)),
      (e) => setError(errorText(e)),
    );
  const retry = () => (setRetrying(true), void load().finally(() => setRetrying(false)));
  useEffect(() => {
    void load();
  }, []);

  const run: Run = async (key, path, done, opts) => {
    setBusy(key);
    setActionError(null);
    try {
      const r = await api<RunResult>(path, { body: opts?.body ?? {} });
      setReports(r.reports);
      if (r.blocked) setBlocked(r.blocked);
      setVersion((v) => v + 1);
      const undo = opts?.undo;
      if (undo) toast.undo(done, () => undo(r), { description: opts.description });
      else toast.ok(done, opts?.description ? { description: opts.description } : undefined);
    } catch (err) {
      setActionError({ text: errorText(err), retry: () => void run(key, path, done, opts) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="page-wide flex flex-col gap-5">
      <PageHeader title="Reports" description="Visitors can report a public link. Reports come to you, nobody else." />
      <AccessTabs version={version} />
      {error && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" loading={retrying} onClick={retry}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {actionError && (
        <Banner
          tone="bad"
          title="That didn’t work"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={actionError.retry}>
              Try again
            </Button>
          }
          onDismiss={() => setActionError(null)}
        >
          {actionError.text}
        </Banner>
      )}
      {!reports && !error && <SkeletonRows rows={3} label="Loading reports" />}
      {reports && !reports.length && (
        <EmptyState
          pose="guarding"
          size="compact"
          title="No reports"
          description="If a visitor reports one of your public links, it shows up here and you can pause the link at once."
          drawKey="access-reports-empty"
        />
      )}
      {reports && reports.length > 0 && (
        <div role="table" aria-label="Reports" className="overflow-hidden rounded-lg border border-line bg-surface">
          <div role="rowgroup">
            <div role="row" className={cn(GRID, "min-h-10 bg-paper py-2.5 text-caption font-semibold tracking-[0.06em] text-muted uppercase max-md:hidden")}>
              <span role="columnheader">Link</span>
              <span role="columnheader">Reason</span>
              <span role="columnheader">When</span>
              <span role="columnheader">
                <span className="sr-only">Actions</span>
              </span>
            </div>
          </div>
          <div role="rowgroup">
            {reports.map((r) => (
              <ReportRow key={r.id} report={r} busy={busy} run={run} />
            ))}
          </div>
        </div>
      )}
      <p className="text-small text-muted">Pausing stops the link at once. You can resume or end it after you look.</p>
      <BlockedAddresses
        blocked={blocked}
        error={blockedError}
        onRetry={() => void loadBlocked()}
        onChange={(list) => {
          setBlocked(list);
          // Blocking or unblocking from the list changes which reports show their sender as blocked.
          void api<{ reports: Report[] }>("/access/reports").then((r) => setReports(r.reports), () => {});
        }}
      />
    </div>
  );
}
