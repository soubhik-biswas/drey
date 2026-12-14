"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { folderHref, formatDateTime } from "@/client/format";
import { Banner, Button, EmptyState, Icon, IconButton, Menu, TableSkeleton } from "@/components/ui";
import { extendChoices } from "@/components/sharing/text";
import {
  CloseRequestConfirm,
  lastUploadText,
  receivedText,
  requestEndsShort,
  requestOver,
  RequestManage,
  RequestStatusBadge,
  useRequestActions,
  type FileRequest,
} from "./RequestManage";

const GRID =
  "grid items-center gap-3 px-4 grid-cols-[minmax(0,1fr)_40px] md:grid-cols-[minmax(0,1fr)_120px_120px_240px] xl:grid-cols-[minmax(0,1fr)_160px_120px_120px_240px]";

function RequestTableRow({ request, onChange }: { request: FileRequest; onChange: () => void }) {
  const actions = useRequestActions(request, onChange);
  const [open, setOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const stopped = request.status === "stopped";
  const ending = request.status === "ending";
  const where = `${request.bucketName}/${request.target}`;

  return (
    <div role="rowgroup" className="border-t border-line">
      <div role="row" className={`${GRID} min-h-(--row-height) py-2 ${ending ? "bg-warn-tint" : ""} ${requestOver(request) ? "text-muted" : ""}`}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-muted">
            <Icon name="inbox-in" size={18} />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-ink ellipsis">{request.title}</p>
            <Link href={folderHref(request.bucketName, request.target)} className="block font-mono text-caption font-normal text-muted no-underline ellipsis hover:underline">
              {where}
            </Link>
            <p className="text-caption font-normal text-muted ellipsis md:hidden">
              {receivedText(request)} · <span className={ending ? "font-semibold text-warn" : ""}>{requestEndsShort(request)}</span>
            </p>
          </div>
        </div>
        <div role="cell" className="hidden min-w-0 xl:block" title={request.lastUploadAt ? formatDateTime(request.lastUploadAt) : undefined}>
          <span className="block text-ink ellipsis">{receivedText(request)}</span>
          <span className="block text-caption text-muted ellipsis">{lastUploadText(request)}</span>
        </div>
        <div role="cell" className="max-md:hidden">
          <RequestStatusBadge request={request} />
        </div>
        <div role="cell" className="max-md:hidden" title={stopped ? undefined : formatDateTime(request.endsAt)}>
          <span className={ending ? "inline-flex items-center gap-1 font-semibold text-warn" : "text-ink"}>
            {ending && <Icon name="warning" size={14} />}
            {requestEndsShort(request)}
          </span>
        </div>
        <div role="cell" className="flex items-center justify-end gap-2">
          {!stopped && (
            <>
              <Menu
                trigger={
                  <Button size="sm" type="button" className="max-md:hidden" aria-label={`Extend ${request.title}`} loading={actions.busy === "extend"}>
                    Extend
                  </Button>
                }
                items={[
                  ...extendChoices(request.endsAt).map((c) => ({ label: c.label, onSelect: () => void actions.extend(c.days) })),
                  "separator",
                  { label: "Pick a date", icon: "calendar", onSelect: () => (setOpen(true), setConfirmStop(false)) },
                ]}
              />
              <Button ref={closeButton} size="sm" type="button" className="max-md:hidden" aria-label={`Close request ${request.title}`} aria-expanded={confirmStop} onClick={() => setConfirmStop(true)}>
                Close request
              </Button>
            </>
          )}
          <IconButton
            dense
            icon={open ? "chev-d" : "settings"}
            label={open ? `Hide settings for ${request.title}` : `Settings for ${request.title}`}
            aria-expanded={open}
            onClick={() => (setOpen(!open), setConfirmStop(false))}
          />
        </div>
      </div>
      {(open || confirmStop || actions.error) && (
        <div role="row">
          <div role="cell" className="border-t border-line bg-paper px-4 py-4 md:px-6">
            {!open && confirmStop ? (
              <div className="flex max-w-[560px] flex-col gap-3">
                <CloseRequestConfirm actions={actions} onCancel={() => (setConfirmStop(false), closeButton.current?.focus())} />
                {actions.error && (
                  <Banner tone="bad" onDismiss={actions.clearError}>
                    {actions.error}
                  </Banner>
                )}
              </div>
            ) : open ? (
              <div className="max-w-[560px]">
                <RequestManage request={request} actions={actions} confirmStop={confirmStop} onConfirmStop={setConfirmStop} />
              </div>
            ) : (
              <Banner tone="bad" onDismiss={actions.clearError}>
                {actions.error}
              </Banner>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RequestsTable({ requests, error, onRetry, onChange }: { requests: FileRequest[] | null; error: string; onRetry: () => void; onChange: () => void }) {
  if (error) {
    return (
      <Banner
        tone="bad"
        action={
          <Button size="sm" type="button" icon="refresh" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        {error}
      </Banner>
    );
  }
  if (requests === null) {
    return (
      <TableSkeleton
        label="Loading file requests"
        rows={3}
        grid={GRID}
        columns={[{ icon: true, lines: 2 }, { lines: 2, className: "max-xl:hidden" }, { kind: "badge", className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }]}
      />
    );
  }
  if (!requests.length) {
    return (
      <EmptyState
        pose="carrying"
        size="compact"
        title="No file requests yet"
        description="Open a folder, choose Share, then Ask for files. People get a link that only adds files."
        drawKey="shares-requests"
      />
    );
  }
  return (
    <div role="table" aria-label="File requests" className="overflow-hidden rounded-lg border border-line bg-surface">
      <div role="rowgroup">
        <div role="row" className={`${GRID} min-h-10 bg-paper text-caption font-semibold tracking-[0.06em] text-muted uppercase`}>
          <span role="columnheader">Request</span>
          <span role="columnheader" className="hidden xl:block">
            Received
          </span>
          <span role="columnheader" className="max-md:hidden">
            Status
          </span>
          <span role="columnheader" className="max-md:hidden">
            Ends
          </span>
          <span role="columnheader">
            <span className="sr-only">Actions</span>
          </span>
        </div>
      </div>
      {requests.map((r) => (
        <RequestTableRow key={r.id} request={r} onChange={onChange} />
      ))}
    </div>
  );
}
