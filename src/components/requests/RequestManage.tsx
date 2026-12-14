"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { calendarDayOffset, formatBytes, formatDateTime, formatEnds, formatRelative, formatShortDate, plural } from "@/client/format";
import { Badge, Banner, Button, InlinePanel, toast, type BadgeTone } from "@/components/ui";
import { CopyLink } from "@/components/sharing/CopyLink";
import { EndDateChoice } from "@/components/sharing/EndDateChoice";
import { extendBy } from "@/components/sharing/text";
import { RequestRules } from "./RequestRules";

export type FileRequest = {
  id: number;
  bucketId: number;
  bucketName: string;
  target: string;
  targetName: string;
  title: string;
  message: string | null;
  hasPassword: boolean;
  askName: boolean;
  askEmail: boolean;
  perPersonFolder: boolean;
  maxFileBytes: number | null;
  maxTotalBytes?: number | null;
  endsAt: number;
  pausedAt: number | null;
  stoppedAt: number | null;
  createdAt: number;
  lastUploadAt: number | null;
  files: number;
  bytes: number;
  status: "open" | "ending" | "paused" | "ended" | "stopped";
  url: string;
};

export const STATUS_TEXT: Record<FileRequest["status"], string> = {
  open: "Open",
  ending: "Ending soon",
  paused: "Paused",
  ended: "Ended",
  stopped: "Closed",
};

export const STATUS_TONE: Record<FileRequest["status"], BadgeTone> = {
  open: "ok",
  ending: "warn",
  paused: "neutral",
  ended: "trash",
  stopped: "trash",
};

export const requestOver = (r: FileRequest) => r.status === "ended" || r.status === "stopped";

export function requestEndsShort(r: FileRequest): string {
  if (r.status === "stopped") return "Closed";
  if (r.status === "ended") return `Ended ${formatShortDate(r.endsAt)}`;
  const offset = calendarDayOffset(r.endsAt);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return formatShortDate(r.endsAt);
}

export function requestEndsPhrase(r: FileRequest): string {
  const short = requestEndsShort(r);
  if (requestOver(r)) return short;
  return `Ends ${short === "Today" || short === "Tomorrow" ? short.toLowerCase() : short}`;
}

export function receivedText(r: FileRequest): string {
  if (!r.files) return "Nothing yet";
  return `${plural(r.files, "file")} · ${formatBytes(r.bytes)}`;
}

export function lastUploadText(r: FileRequest): string {
  if (!r.lastUploadAt) return "No files yet";
  const t = formatRelative(r.lastUploadAt);
  return `Last file ${t}`;
}

export function requestRules(r: FileRequest): string {
  return [
    r.askName ? (r.askEmail ? "Asks for name and email" : "Asks for a name") : r.askEmail ? "Asks for an email" : "No details asked",
    r.perPersonFolder ? "A folder for each person" : null,
    r.maxFileBytes ? `Up to ${formatBytes(r.maxFileBytes)} a file` : null,
    r.maxTotalBytes ? `${formatBytes(r.maxTotalBytes)} in total` : null,
    r.hasPassword ? "Password on" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function RequestStatusBadge({ request }: { request: FileRequest }) {
  return <Badge tone={STATUS_TONE[request.status]}>{STATUS_TEXT[request.status]}</Badge>;
}

export function useRequestActions(request: FileRequest, onChange: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function run(what: string, fn: () => Promise<unknown>) {
    setError("");
    setBusy(what);
    try {
      await fn();
      onChange();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const patch = (body: Record<string, unknown>, what: string) => run(what, () => api(`/file-requests/${request.id}`, { method: "PATCH", body }));

  return {
    busy,
    error,
    clearError: () => setError(""),
    extend: async (days: number) => {
      const next = extendBy(request.endsAt, days);
      if (await patch({ endsAt: next }, "extend")) toast.ok("Extended", { description: formatEnds(next) });
    },
    setEnds: async (endsAt: number) => {
      const ok = await patch({ endsAt }, "save");
      if (ok) toast.ok("End date saved", { description: formatEnds(endsAt) });
      return ok;
    },
    update: async (body: Record<string, unknown>, what: string, done: string) => {
      const ok = await patch(body, what);
      if (ok) toast.ok(done);
      return ok;
    },
    pause: async (paused: boolean) => {
      if (await patch({ paused }, "pause")) toast.ok(paused ? "Paused" : "Taking files again");
    },
    stop: () => run("stop", () => api(`/file-requests/${request.id}`, { method: "DELETE", body: {} })),
  };
}

export type RequestActions = ReturnType<typeof useRequestActions>;

export function CloseRequestConfirm({ actions, onCancel }: { actions: RequestActions; onCancel: () => void }) {
  return (
    <InlinePanel
      tone="bad"
      icon="link-off"
      title="Close this request?"
      description="The link stops taking files straight away. Everything people sent stays in your storage."
      footer={
        <>
          <Button type="button" autoFocus onClick={onCancel}>
            Keep it open
          </Button>
          <Button type="button" variant="danger" icon="link-off" loading={actions.busy === "stop"} onClick={() => void actions.stop()}>
            Close request
          </Button>
        </>
      }
    />
  );
}

export function RequestManage({
  request,
  actions,
  confirmStop,
  onConfirmStop,
}: {
  request: FileRequest;
  actions: RequestActions;
  confirmStop: boolean;
  onConfirmStop: (on: boolean) => void;
}) {
  const stopped = request.status === "stopped";
  const paused = request.status === "paused";

  return (
    <div className="flex flex-col gap-4 motion-safe:animate-rise-in">
      {!stopped && <CopyLink url={request.url} label="Request link" title={request.title} />}
      <p className="text-small text-muted">
        {requestRules(request)}. Made {formatDateTime(request.createdAt)}.
      </p>
      {request.message && <p className="border-l-2 border-line-strong pl-3 text-small whitespace-pre-line text-ink">“{request.message}”</p>}

      {!stopped && (
        <>
          {paused ? (
            <Banner
              tone="neutral"
              icon="pause"
              title="Paused"
              action={
                <Button size="sm" type="button" icon="play" loading={actions.busy === "pause"} onClick={() => void actions.pause(false)}>
                  Take files again
                </Button>
              }
            >
              The link stays the same. People see that it&apos;s paused until you turn it back on.
            </Banner>
          ) : (
            !requestOver(request) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button type="button" icon="pause" loading={actions.busy === "pause"} onClick={() => void actions.pause(true)}>
                  Pause
                </Button>
                <span className="text-small text-muted">Stops new files for now, without closing the link.</span>
              </div>
            )
          )}

          <EndDateChoice label="Takes files until" endsAt={request.endsAt} busy={actions.busy === "save"} onSave={actions.setEnds} />

          <RequestRules request={request} actions={actions} />

          {confirmStop ? (
            <CloseRequestConfirm actions={actions} onCancel={() => onConfirmStop(false)} />
          ) : (
            <div>
              <Button type="button" variant="ghost" icon="link-off" onClick={() => onConfirmStop(true)}>
                Close request
              </Button>
            </div>
          )}
        </>
      )}
      {request.status === "ended" && <p className="text-small text-muted">This request has ended. Extend it to take files again.</p>}
      {actions.error && (
        <Banner tone="bad" onDismiss={actions.clearError}>
          {actions.error}
        </Banner>
      )}
    </div>
  );
}
