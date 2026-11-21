"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatWhen } from "@/client/format";
import { Badge, Banner, Button, EmptyState, FileIcon, fileKind, IconButton, Menu, PageHeader, SkeletonRows, cn, toast, type MenuEntry } from "@/components/ui";
import { AccessTabs } from "@/components/access/AccessTabs";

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
  link: { url: string | null; state: "active" | "paused" | "stopped" | "ended"; endsAt: number };
};

const GRID = "grid items-start gap-3 px-4 py-3 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_200px_150px_auto]";

const OUTCOME: Record<Report["status"], string> = { open: "", dismissed: "Dismissed", paused: "Link paused", ended: "Link ended" };

function ReportRow({ report, busy, run }: { report: Report; busy: string; run: (key: string, path: string, done: string) => void }) {
  const open = report.status === "open";
  const live = report.link.state === "active";
  const paused = report.link.state === "paused";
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
            {(report.link.state === "stopped" || report.link.state === "ended") && <Badge tone="trash">Ended</Badge>}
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

  const load = () => {
    setError("");
    return api<{ reports: Report[] }>("/access/reports").then(
      (r) => setReports(r.reports),
      (e) => setError(errorText(e)),
    );
  };
  useEffect(() => {
    void load();
  }, []);

  const run = async (key: string, path: string, done: string) => {
    setBusy(key);
    setActionError(null);
    try {
      const r = await api<{ reports: Report[] }>(path, { body: {} });
      setReports(r.reports);
      setVersion((v) => v + 1);
      toast.ok(done);
    } catch (err) {
      setActionError({ text: errorText(err), retry: () => void run(key, path, done) });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="flex max-w-[1100px] flex-col gap-5">
      <PageHeader title="Reports" description="Visitors can report a public link. Reports come to you, nobody else." />
      <AccessTabs version={version} />
      {error && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => void load()}>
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
              <ReportRow key={r.id} report={r} busy={busy} run={(k, p, d) => void run(k, p, d)} />
            ))}
          </div>
        </div>
      )}
      <p className="text-small text-muted">Pausing stops the link at once. You can resume or end it after you look.</p>
    </div>
  );
}
