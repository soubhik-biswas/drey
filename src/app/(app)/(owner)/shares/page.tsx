"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref, formatDateTime } from "@/client/format";
import { Avatar, Badge, Banner, Button, EmptyState, FileIcon, fileKind, Icon, IconButton, Menu, PageHeader, Tabs, toast } from "@/components/ui";
import { SHARES_GRID as GRID, SharesTableSkeleton } from "./loading";
import type { Share } from "@/components/ShareDialog";
import { EndSharingConfirm, ShareManage, ShareError, useShareActions, type ShareActions } from "@/components/sharing/ShareManage";
import { PausedMark } from "@/components/sharing/PausedMark";
import { AccessInbox } from "@/components/access/AccessInbox";
import { endsShort, extendChoices, isOver, lastUsed, lastUsedTitle, linkCounts, roleOf, whoOf } from "@/components/sharing/text";
import { RequestsTable } from "@/components/requests/RequestsTable";
import type { FileRequest } from "@/components/requests/RequestManage";

type Tab = "active" | "ending" | "ended" | "requests";
type ShareTab = Exclude<Tab, "requests">;

function hrefOf(s: Share) {
  return s.targetType === "file" ? fileHref(s.bucketName!, s.target) : folderHref(s.bucketName!, s.target);
}

function With({ share }: { share: Share }) {
  if (share.kind === "link") {
    return (
      <span className="flex min-w-0 items-center gap-2 text-muted">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sunken">
          <Icon name="link" size={14} />
        </span>
        <span className="ellipsis">Link{share.hasPassword ? " · password" : ""}</span>
      </span>
    );
  }
  const who = whoOf(share);
  return (
    <span className="flex min-w-0 items-center gap-2 text-muted">
      <Avatar name={who} seed={share.person?.email ?? who} size="sm" decorative />
      <span className="ellipsis" title={share.person?.email ?? undefined}>
        {who}
      </span>
    </span>
  );
}

async function copyLink(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.ok("Link copied");
  } catch {
    toast.error("Couldn't copy the link", { description: "Open the row's settings and copy it from there." });
  }
}

function LinkMenu({ share, actions }: { share: Share; actions: ShareActions }) {
  const paused = share.status === "paused";
  return (
    <Menu
      trigger={<IconButton dense icon="more" label={`More for the link to ${share.targetName}`} loading={actions.busy === "pause" || actions.busy === "resume"} />}
      items={[
        paused
          ? { label: "Resume link", icon: "play", onSelect: () => void actions.setPaused(false) }
          : { label: "Pause link", icon: "pause", onSelect: () => void actions.setPaused(true) },
        ...(share.url ? [{ label: "Copy link", icon: "copy" as const, onSelect: () => void copyLink(share.url!) }] : []),
      ]}
    />
  );
}

function SharesTableRow({ share, onChange }: { share: Share; onChange: () => void }) {
  const actions = useShareActions(share, onChange);
  const [open, setOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const endButton = useRef<HTMLButtonElement>(null);
  const ending = share.endingSoon ?? share.status === "ending";
  const stopped = share.status === "stopped";
  const who = whoOf(share);
  const canManage = !stopped;
  const path = `${share.bucketName}/${share.target || ""}`;
  const counts = linkCounts(share);

  return (
    <div role="rowgroup" className="border-t border-line">
      <div role="row" className={`${GRID} min-h-(--row-height) py-2 ${ending ? "bg-warn-tint" : ""} ${isOver(share) ? "text-muted" : ""}`}>
        <div role="cell" className="flex min-w-0 items-center gap-3">
          <FileIcon kind={share.targetType === "file" ? fileKind(share.targetName) : "folder"} size="sm" />
          <div className="min-w-0">
            <span className="flex min-w-0 items-center gap-2">
              <Link href={hrefOf(share)} className="min-w-0 font-medium text-ink no-underline ellipsis hover:underline">
                {share.targetName}
              </Link>
              {share.status === "paused" && <PausedMark />}
            </span>
            <p className="font-mono text-caption font-normal text-muted ellipsis [direction:rtl] text-left" title={path}>
              <bdi>{path}</bdi>
            </p>
            <p className="text-caption font-normal text-muted ellipsis xl:hidden">
              {share.kind === "link" ? `Link${share.hasPassword ? " · password" : ""}` : who}
              {counts && <span> · {counts}</span>}
              {share.status === "pending" && <span className="text-warn"> · Invite pending</span>}
              <span className="md:hidden">
                {" · "}
                {roleOf(share.role)} · <span className={ending ? "font-semibold text-warn" : ""}>{endsShort(share)}</span>
              </span>
            </p>
          </div>
        </div>
        <div role="cell" className="hidden min-w-0 xl:block">
          <With share={share} />
          {share.status === "pending" && <span className="mt-0.5 block text-caption text-warn">Invite pending</span>}
        </div>
        <div role="cell" className="max-md:hidden">
          <Badge tone={isOver(share) ? "trash" : "neutral"}>{roleOf(share.role)}</Badge>
        </div>
        <div role="cell" className="max-md:hidden" title={stopped ? undefined : formatDateTime(share.endsAt)}>
          <span className={ending ? "inline-flex items-center gap-1 font-semibold text-warn" : "text-ink"}>
            {ending && <Icon name="warning" size={14} />}
            {endsShort(share)}
          </span>
        </div>
        <div role="cell" className="hidden min-w-0 text-muted xl:block">
          <span className="block ellipsis" title={lastUsedTitle(share)}>
            {lastUsed(share)}
          </span>
          {counts && <span className="block text-caption ellipsis">{counts}</span>}
        </div>
        <div role="cell" className="flex items-center justify-end gap-2">
          {!stopped && (
            <>
              <Menu
                trigger={
                  <Button size="sm" type="button" className="max-md:hidden" aria-label={`Extend ${share.targetName}`} loading={actions.busy === "extend"}>
                    Extend
                  </Button>
                }
                items={[
                  ...extendChoices(share.endsAt).map((c) => ({ label: c.label, onSelect: () => void actions.extend(c.days) })),
                  "separator",
                  { label: "Pick a date", icon: "calendar", onSelect: () => (setOpen(true), setConfirmStop(false)) },
                ]}
              />
              {!isOver(share) && (
                <Button ref={endButton} size="sm" type="button" className="max-md:hidden" aria-label={`End sharing ${share.targetName}`} aria-expanded={confirmStop} onClick={() => setConfirmStop(true)}>
                  End sharing
                </Button>
              )}
            </>
          )}
          {share.kind === "link" && !isOver(share) && <LinkMenu share={share} actions={actions} />}
          {canManage && (
            <IconButton
              dense
              icon={open ? "chev-d" : "settings"}
              label={open ? `Hide settings for ${share.targetName}` : `Settings for ${share.targetName}`}
              aria-expanded={open}
              onClick={() => (setOpen(!open), setConfirmStop(false))}
            />
          )}
        </div>
      </div>
      {(open || confirmStop || actions.error) && (
        <div role="row">
          <div role="cell" className="border-t border-line bg-paper px-4 py-4 md:px-6">
            {!open && confirmStop ? (
              <div className="flex max-w-[560px] flex-col gap-3">
                <EndSharingConfirm share={share} actions={actions} onCancel={() => (setConfirmStop(false), endButton.current?.focus())} />
                <ShareError actions={actions} />
              </div>
            ) : open ? (
              <div className="max-w-[560px]">
                <p className="mb-3 text-small text-muted">
                  Shared with <span className="font-semibold text-ink">{who}</span>
                  {share.kind === "user" && share.person?.name && share.person.email ? ` (${share.person.email})` : ""} · last used {lastUsed(share).toLowerCase()}
                </p>
                <ShareManage share={share} actions={actions} showRole showLink confirmStop={confirmStop} onConfirmStop={setConfirmStop} />
              </div>
            ) : (
              <ShareError actions={actions} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SharesPage() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [tab, setTab] = useState<Tab>("active");
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const params = useSearchParams();
  const [requests, setRequests] = useState<FileRequest[] | null>(null);
  const [requestsError, setRequestsError] = useState("");
  // A failed load keeps its banner up while the next try runs.
  const load = () =>
    api<{ shares: Share[] }>("/shares?all=1").then(
      (r) => (setError(""), setShares(r.shares)),
      (e) => setError(errorText(e)),
    );
  const retry = () => {
    setRetrying(true);
    void load().finally(() => setRetrying(false));
  };
  const loadRequests = () => {
    setRequestsError("");
    return api<{ requests: FileRequest[] }>("/file-requests").then((r) => setRequests(r.requests), (e) => setRequestsError(errorText(e)));
  };
  useEffect(() => {
    void load();
    void loadRequests();
  }, []);
  const wantedTab = params.get("tab");
  useEffect(() => {
    setTab((t) => (wantedTab === "requests" || wantedTab === "ending" ? wantedTab : t === "requests" ? "active" : t));
  }, [wantedTab]);
  const changeTab = (t: Tab) => {
    setTab(t);
    const url = new URL(location.href);
    if (t === "requests" || t === "ending") url.searchParams.set("tab", t);
    else url.searchParams.delete("tab");
    history.replaceState(history.state, "", url);
  };
  const all = shares ?? [];
  const groups: Record<ShareTab, Share[]> = {
    active: all.filter((s) => ["active", "pending", "ending", "paused"].includes(s.status)),
    ending: all.filter((s) => s.endingSoon ?? s.status === "ending"),
    ended: all.filter((s) => s.status === "ended" || s.status === "stopped"),
  };
  const labels: Record<Tab, string> = { active: "Active", ending: "Ending this week", ended: "Ended", requests: "File requests" };
  const waiting = <span aria-hidden="true">…</span>;
  const openRequests = requests?.filter((r) => r.status !== "ended" && r.status !== "stopped").length;
  const empty: Record<ShareTab, { title: string; description: string }> = {
    active: { title: "Nothing is shared right now", description: "Open a folder or file and choose Share." },
    ending: { title: "Nothing ends this week", description: "Shares that end in the next few days show up here." },
    ended: { title: "Nothing has ended yet", description: "Shares that end or that you stop are listed here." },
  };
  const shareTab: ShareTab = tab === "requests" ? "active" : tab;
  const list = groups[shareTab];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Sharing" description="Everything you’ve shared, and when each one ends." />
      <AccessInbox />
      <Tabs<Tab>
        aria-label="Shares"
        value={tab}
        onValueChange={changeTab}
        items={(Object.keys(labels) as Tab[]).map((t) => ({
          value: t,
          label: labels[t],
          // Room for the count is kept while it loads, so the tabs don't widen when it lands.
          count: t === "requests" ? (requests ? openRequests : requestsError ? undefined : waiting) : shares ? groups[t].length : error ? undefined : waiting,
        }))}
      />
      {tab === "requests" && <RequestsTable requests={requests} error={requestsError} onRetry={() => void loadRequests()} onChange={() => void loadRequests()} />}
      {tab !== "requests" && error && (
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
      {tab === "requests" ? null : shares === null && !error ? (
        <SharesTableSkeleton label="Loading shares" />
      ) : shares && !list.length ? (
        <EmptyState pose={tab === "active" ? "hello" : "sleeping"} size="compact" title={empty[shareTab].title} description={empty[shareTab].description} drawKey={`shares-${tab}`} />
      ) : list.length ? (
        <div role="table" aria-label={labels[shareTab]} className="overflow-hidden rounded-lg border border-line bg-surface">
          <div role="rowgroup">
            <div role="row" className={`${GRID} min-h-10 bg-paper text-caption font-semibold tracking-[0.06em] text-muted uppercase`}>
              <span role="columnheader">What</span>
              <span role="columnheader" className="hidden xl:block">
                With
              </span>
              <span role="columnheader" className="max-md:hidden">
                Role
              </span>
              <span role="columnheader" className="max-md:hidden">
                Ends
              </span>
              <span role="columnheader" className="hidden xl:block">
                Last used
              </span>
              <span role="columnheader">
                <span className="sr-only">Actions</span>
              </span>
            </div>
          </div>
          {list.map((s) => (
            <SharesTableRow key={s.id} share={s} onChange={load} />
          ))}
        </div>
      ) : null}
      <p className="text-small text-muted">
        {tab === "requests"
          ? "Request links only add files. Nobody who uses one sees what’s in the folder, and everything sent stays in your storage."
          : "When a share ends, access stops straight away. Anything people added stays in your storage."}
      </p>
    </div>
  );
}
