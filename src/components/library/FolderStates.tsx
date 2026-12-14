"use client";

import Link from "next/link";
import { formatWhen } from "@/client/format";
import { Button, Card, EmptyState, Icon, LoadingRegion, Mascot, Skeleton, SkeletonLines, TableSkeleton, TileGridSkeleton, type MascotPose } from "@/components/ui";
import type { Listing } from "./types";
import { whereStored } from "@/lib/r2";

const LIST_GRID = "grid grid-cols-[minmax(0,1fr)_200px_110px_130px_40px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_40px]";

// Drawn in the shape of LibraryHeader and GridView or ListView, so nothing moves when the folder arrives.
export function LoadingFolder({ view = "grid" }: { view?: "grid" | "list" }) {
  return (
    <LoadingRegion label="Loading the folder">
      <div className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1 max-md:hidden">
            <div className="flex h-[30px] items-center">
              <Skeleton className="h-6 w-48" />
            </div>
          </div>
          <div className="flex items-center gap-2 max-md:ml-auto">
            <Skeleton className="h-10 w-24 rounded-md max-md:hidden" />
            <Skeleton className="h-10 w-28 rounded-md max-md:hidden" />
            <Skeleton className="size-10 rounded-md md:hidden" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex-1" />
          <Skeleton className="h-8 w-28 rounded-[8px]" />
          <Skeleton className="h-8 w-20 rounded-[8px]" />
          <Skeleton className="h-8 w-[68px] rounded-[8px]" />
        </div>
      </div>
      <div className="mt-5">
        {view === "list" ? (
          <TableSkeleton
            label={null}
            grid={LIST_GRID}
            rows={8}
            columns={[{ icon: true }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "icon" }]}
          />
        ) : (
          <div className="grid gap-6">
            <section>
              <Skeleton className="my-0.5 h-2.5 w-16" />
              <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-3">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="flex min-h-16 items-center gap-3 rounded-lg border border-line bg-surface px-3.5 py-3 max-md:[&:nth-child(n+3)]:hidden">
                    <Skeleton className="size-16 shrink-0 rounded-[10px]" />
                    <SkeletonLines lines={2} offset={i} first="h-3.5" rest="h-3" className="flex-1" />
                  </div>
                ))}
              </div>
            </section>
            <section>
              <Skeleton className="my-0.5 h-2.5 w-10" />
              <TileGridSkeleton label={null} count={12} caption={2} className="mt-2.5" />
            </section>
          </div>
        )}
      </div>
    </LoadingRegion>
  );
}

function StateCard({ pose, title, children, actions }: { pose: MascotPose; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Card padding="lg" className="flex flex-col items-center text-center motion-safe:animate-rise-in">
      <Mascot pose={pose} size={96} />
      <h2 className="mt-2 text-h3 text-ink">{title}</h2>
      {children}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </Card>
  );
}

export function LoadErrorState({
  status,
  message,
  onRetry,
  loading,
  home,
}: {
  status: number;
  message: string;
  onRetry: () => void;
  loading?: boolean;
  home?: { href: string; label: string };
}) {
  const stuck = (status === 403 || status === 404) && !!home;
  const title = status === 403 ? "This folder is private" : status === 404 ? "This folder isn't in your storage" : "Couldn't open this folder";
  const pose: MascotPose = status === 403 ? "locked" : status === 404 ? "searching" : "confused";
  return (
    <div role="alert">
      <StateCard
        pose={pose}
        title={title}
        actions={
          stuck ? (
            <Button size="sm" icon="arrow-l" href={home.href}>
              {home.label}
            </Button>
          ) : (
            <Button type="button" size="sm" icon="refresh" loading={loading} onClick={onRetry}>
              {loading ? "Trying" : "Try again"}
            </Button>
          )
        }
      >
        <p className="mt-1 max-w-[52ch] text-body text-muted">{status === 403 ? "Ask the owner if you need it." : message}</p>
      </StateCard>
    </div>
  );
}

export function UnreachableState({ data, onRetry, loading, full }: { data: Listing; onRetry: () => void; loading: boolean; full: boolean }) {
  const b = data.bucket;
  const owner = data.role === "owner";
  const actions = (
    <>
      <Button type="button" size="sm" icon="refresh" loading={loading} onClick={onRetry}>
        {loading ? "Trying" : "Try again"}
      </Button>
      {owner && (
        <Button size="sm" variant="ghost" href="/settings/storage" icon="settings">
          Check storage settings
        </Button>
      )}
    </>
  );
  const lead = owner ? "You can browse names from the index, but files won't open or upload." : "Files here can't open right now. Try again in a little while.";
  const details = owner && (
    <div className="mt-4 grid w-full max-w-[560px] gap-3 text-left">
      {b.lastGoodScanAt && <p className="text-small text-muted">Showing the index from the last good scan, {formatWhen(b.lastGoodScanAt, { style: "sentence" })}.</p>}
      <div className="rounded-md bg-sunken px-4 py-3">
        <h3 className="text-small font-semibold text-ink">What happened</h3>
        <p className="mt-1 text-body text-ink">{b.lastError ?? data.error}</p>
        <p className="mt-1.5 font-mono text-caption [overflow-wrap:anywhere] text-muted">
          {[b.lastErrorCode, whereStored(b.region)].filter(Boolean).join(" · ")}
          {b.lastErrorAt ? ` · first seen ${formatWhen(b.lastErrorAt, { style: "sentence" })}` : ""}
        </p>
      </div>
      <div className="flex items-start gap-2.5">
        <Icon name="shield-check" size={18} className="mt-0.5 text-ok" />
        <p className="text-body text-ink">
          <span className="font-semibold">Your files are fine.</span> Nothing was moved or deleted. Shares from this storage come back when access does.
        </p>
      </div>
    </div>
  );
  if (full) {
    return (
      <div role="alert">
        <StateCard pose="confused" title={`We can't reach ${b.name}`} actions={actions}>
          <p className="mt-1 max-w-[52ch] text-body text-muted">{lead}</p>
          {details}
        </StateCard>
      </div>
    );
  }
  return (
    <section role="alert" className="rounded-lg border border-bad/30 bg-bad-tint p-5 max-sm:p-4">
      <div className="flex items-start gap-3">
        <Icon name="error" size={18} className="mt-1 text-bad" />
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 text-ink">We can&apos;t reach {b.name}</h2>
          <p className="mt-0.5 text-body text-muted">{lead}</p>
          <div className="mt-3 flex flex-wrap gap-2">{actions}</div>
          {details}
        </div>
      </div>
    </section>
  );
}

export function EmptyFolder({
  data,
  prefix,
  onUploadFiles,
  onUploadFolder,
  onInvite,
}: {
  data: Listing;
  prefix: string;
  onUploadFiles: () => void;
  onUploadFolder: () => void;
  onInvite: () => void;
}) {
  const where = `${data.bucket.name}${data.bucket.region ? ` in ${whereStored(data.bucket.region)}` : ""}`;
  return (
    <div className="grid gap-4">
      <EmptyState
        pose="carrying"
        drawKey={`library-empty-${prefix ? "folder" : "root"}`}
        title={prefix ? "This folder is empty" : "Nothing here yet"}
        description={
          data.can.upload
            ? `Drop files or whole folders anywhere on this page. They upload straight to ${where}, keeping their folder names.`
            : "Nothing has been added here yet."
        }
        actions={
          data.can.upload && (
            <>
              <Button type="button" size="sm" icon="folder-open" onClick={onUploadFolder}>
                Upload a folder
              </Button>
              <Button type="button" size="sm" variant="primary" icon="upload" onClick={onUploadFiles}>
                Upload files
              </Button>
            </>
          )
        }
      />
      {data.can.share && !prefix && (
        <Card as="section" padding="md" aria-label="Ways to start">
          <h2 className="text-h3 text-ink">Other ways to start</h2>
          <ul className="mt-2">
            <li className="flex items-start gap-3 border-t border-line py-3.5 first:border-t-0">
              <Icon name="phone" size={18} className="mt-0.5 text-muted" />
              <p className="text-body text-ink">
                <Link href="/backup" className="font-semibold">
                  Back up your phone
                </Link>
                <span className="text-muted">: install Drey on your phone and send new camera photos here.</span>
              </p>
            </li>
            <li className="flex items-start gap-3 border-t border-line py-3.5 first:border-t-0">
              <Icon name="user-plus" size={18} className="mt-0.5 text-muted" />
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 text-body text-muted">
                  <span className="font-semibold text-ink">Invite someone.</span> Give family or a client their own folder with an end date.
                </p>
                <Button type="button" size="sm" icon="share" onClick={onInvite}>
                  Invite someone
                </Button>
              </div>
            </li>
            <li className="flex items-start gap-3 border-t border-line py-3.5 first:border-t-0">
              <Icon name="drive" size={18} className="mt-0.5 text-muted" />
              <p className="text-body text-muted">
                <Link href="/settings/storage/connect" className="font-semibold">
                  Already have files in another storage?
                </Link>{" "}
                Connect it too. Drey reads it where it is.
              </p>
            </li>
          </ul>
        </Card>
      )}
    </div>
  );
}
