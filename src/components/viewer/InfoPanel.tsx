"use client";

import { tidyCameraLabel } from "@/lib/camera-name";
import { useState } from "react";
import { apiUrl } from "@/client/api";
import { ROLE_LABEL, WALL_CLOCK, formatBytes, formatDateTime, formatDay, formatWhen } from "@/client/format";
import { Badge, Button, StatusMark, Tabs } from "@/components/ui";
import { storageName, storageState } from "@/components/library/util";
import { type Detail, kindLabel, lengthWords, shownPath, whereLabel } from "./detail";
import { PathText } from "@/components/admin/PathText";
import { AccessList } from "./AccessList";
import { FileTags } from "@/components/tags/TagParts";

const TAB_KEY = "drey:viewer-tab";

type InfoTab = "details" | "versions" | "access";

function readTab(): InfoTab {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return t === "versions" || t === "access" ? t : "details";
  } catch {
    return "details";
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line py-2.5 first:border-t-0">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 text-body break-words text-ink">{children}</dd>
    </div>
  );
}

function Details({ d }: { d: Detail }) {
  const m = d.media;
  const dims = m?.width && m?.height ? ` · ${m.width} × ${m.height}` : "";
  const mark = storageState(d.storageClass);
  return (
    <dl className="m-0">
      {m?.takenAt && <Row label={d.kind === "video" ? "Recorded" : "Taken"}>{formatDateTime(m.takenAt, WALL_CLOCK)}</Row>}
      {m?.camera && <Row label="Camera">{tidyCameraLabel(m.camera)}</Row>}
      {m?.duration && <Row label="Length">{lengthWords(m.duration)}</Row>}
      {m?.info && <Row label="Format">{m.info}</Row>}
      <Row label="Size">
        {formatBytes(d.size)}
        {dims}
      </Row>
      <Row label="Modified">{formatWhen(d.lastModified)}</Row>
      <Row label="Type">{kindLabel(d.name, d.contentType)}</Row>
      {d.uploadedBy && (
        <Row label="Uploaded by">
          {d.uploadedBy}
          {d.uploadedVia ? ` · via ${d.uploadedVia === "link" ? "share link" : d.uploadedVia}` : ""}
        </Row>
      )}
      <Row label="Where">{whereLabel(d)}</Row>
      <Row label="Real name in storage">
        <PathText path={shownPath(d)} className="text-caption" />
      </Row>
      <Row label="Storage">
        {mark ? <StatusMark state={mark} label={storageName(d.storageClass)} /> : storageName(d.storageClass)}
        {d.restore === "restored" && <span className="mt-1 block text-small text-muted">A restored copy is ready to open.</span>}
      </Row>
      {d.lockedUntil && (
        <Row label="Locked">
          <StatusMark state="locked" label={`Until ${formatDay(d.lockedUntil)}`} />
          <span className="mt-1 block text-small text-muted">Nobody can change, move or delete it until then.</span>
        </Row>
      )}
      <Row label="Your access">{ROLE_LABEL[d.role] ?? d.role}</Row>
    </dl>
  );
}

function DetailsWithTags({ d }: { d: Detail }) {
  return (
    <>
      <Details d={d} />
      <FileTags bucketId={d.bucket.id} fileKey={d.key} canModify={!!d.can?.modify} />
    </>
  );
}

function Versions({ d }: { d: Detail }) {
  if (d.versions.length === 0)
    return (
      <div className="flex flex-col items-start gap-3 py-2">
        <p className="text-body text-muted">“Keep deleted files” is off for this storage, so there’s no history for this file. Turn it on in Settings, under Storage, to keep earlier versions from now on.</p>
        <Button size="sm" icon="settings" href="/settings/storage">
          Storage settings
        </Button>
      </div>
    );
  if (d.versions.length === 1)
    return (
      <div className="py-2">
        <p className="text-body text-muted">Only this version so far. Each time the file changes, the one before it is kept here.</p>
        <p className="mt-2 text-small text-muted">Saved {formatWhen(d.versions[0].lastModified, { style: "sentence" })}.</p>
      </div>
    );
  return (
    <ul className="m-0 list-none p-0">
      {d.versions.map((v) => (
        <li key={v.versionId} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
          <span className="min-w-0 flex-1">
            <span className="block ellipsis font-semibold text-ink">{formatWhen(v.lastModified)}</span>
            <span className="text-small text-muted">{formatBytes(v.size)}</span>
          </span>
          {v.latest ? (
            <Badge tone="ok">Current</Badge>
          ) : (
            <Button
              size="sm"
              href={apiUrl("/object/version", { bucket: d.bucket.id, key: d.key, versionId: v.versionId })}
              external
              target="_blank"
              rel="noreferrer"
              iconEnd="external"
            >
              Open
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function InfoPanel({ d, onShare, showHistory = 0, showDetails = 0 }: { d: Detail; onShare?: () => void; showHistory?: number; showDetails?: number }) {
  const [tab, setTab] = useState<InfoTab>(() => (showHistory > showDetails ? "versions" : showDetails ? "details" : readTab()));
  const [asked, setAsked] = useState(showHistory);
  const [askedDetails, setAskedDetails] = useState(showDetails);
  if (showHistory !== asked) {
    setAsked(showHistory);
    if (showHistory) setTab("versions");
  }
  if (showDetails !== askedDetails) {
    setAskedDetails(showDetails);
    if (showDetails) setTab("details");
  }
  const hasVersions = d.versions.length > 1 || (!!showHistory && d.role === "owner");
  const shares = d.can.share ? d.shares : undefined;
  const shown = (tab === "versions" && hasVersions) || (tab === "access" && shares) ? tab : "details";
  const choose = (t: InfoTab) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      return;
    }
  };
  return (
    <Tabs<InfoTab>
      aria-label="File information"
      value={shown}
      onValueChange={choose}
      panelClassName="pt-3"
      items={[
        { value: "details", label: "Details", icon: "info", content: <DetailsWithTags d={d} /> },
        ...(hasVersions ? [{ value: "versions" as const, label: "History", icon: "versions" as const, count: d.versions.length || undefined, content: <Versions d={d} /> }] : []),
        ...(shares
          ? [{ value: "access" as const, label: "Access", icon: "group" as const, count: shares.length || undefined, content: <AccessList shares={shares} onShare={onShare} /> }]
          : []),
      ]}
    />
  );
}
