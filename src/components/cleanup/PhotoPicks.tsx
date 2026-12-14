"use client";

import Link from "next/link";
import { apiUrl } from "@/client/api";
import { fileHref, formatBytes, formatShortDate, formatWhen } from "@/client/format";
import { Badge, Banner, Button, Card, Checkbox, FileIcon, Icon, IconButton, Menu, StatusMark, cn, fileKind } from "@/components/ui";
import { idOf } from "./delete-plan";

export type CleanFile = { bucketId: number; bucketName: string; key: string; name: string; size: number; kind: string; lastModified: number; archived: boolean; thumb: boolean };
export type PhotoFile = CleanFile & { sharpness?: number | null; width?: number | null; height?: number | null };
export type LookAlikeGroup = { id: string; count: number; bytes: number; files: PhotoFile[] };

export { idOf } from "./delete-plan";
const n = (v: number) => v.toLocaleString("en-GB");

function Preview({ f }: { f: CleanFile }) {
  if (f.thumb)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={apiUrl("/thumb", { bucket: f.bucketId, key: f.key })} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
    );
  return (
    <span className="flex size-full items-center justify-center">
      <FileIcon kind={fileKind(f.name)} />
    </span>
  );
}

function Box({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-2 left-2 inline-flex size-[22px] items-center justify-center rounded-[6px] border-[1.5px] shadow-xs transition-colors duration-(--duration-instant) ease-drey",
        on ? "border-action bg-action text-on-action" : "border-line-strong bg-surface/90 text-transparent",
      )}
    >
      <Icon name="check" size={14} />
    </span>
  );
}

export function PickTile({ f, on, onToggle, label, caption, dim, className }: { f: PhotoFile; on: boolean; onToggle: () => void; label: string; caption: React.ReactNode; dim?: boolean; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          "relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-sunken text-muted transition-opacity duration-(--duration-quick) ease-drey max-sm:rounded-xs",
          dim && "opacity-70",
          on && "ring-2 ring-action ring-offset-2 ring-offset-surface",
        )}
      >
        <Preview f={f} />
        <Box on={on} />
        {f.archived && (
          <span className="absolute right-2 bottom-2">
            <StatusMark state="archive" />
          </span>
        )}
      </button>
      <p className="mt-1.5 text-caption text-muted">{caption}</p>
      <Link href={fileHref(f.bucketName, f.key)} title={`${f.bucketName}/${f.key}`} className="block text-small font-medium text-ink ellipsis no-underline hover:underline">
        {f.name}
      </Link>
    </div>
  );
}

export function LookAlikeCard({ group, drop, onToggle, onKeepAll, onKeepBest }: { group: LookAlikeGroup; drop: Set<string>; onToggle: (f: PhotoFile) => void; onKeepAll: () => void; onKeepBest: () => void }) {
  const best = group.files[0];
  const kept = group.files.filter((f) => !drop.has(idOf(f))).length;
  const sharper = group.files.length > 1 && (best.sharpness ?? 0) > (group.files[1].sharpness ?? 0) * 1.1;
  return (
    <Card as="section" padding="sm" aria-label={`Look-alikes of ${best.name}`} className="motion-safe:animate-rise-in">
      <div className="flex items-center gap-2">
        <b className="min-w-0 flex-1 text-body font-semibold text-ink ellipsis" title={best.name}>
          {best.name}
        </b>
        <Badge>{n(group.count)} look-alikes</Badge>
        <Menu
          align="end"
          trigger={<IconButton icon="more" label={`More options for ${best.name}`} variant="ghost" dense />}
          items={[
            { label: "Skip this group, keep all", icon: "check", onSelect: onKeepAll, disabled: kept === group.files.length },
            { label: "Keep only the sharpest", icon: "sparkle", onSelect: onKeepBest },
          ]}
        />
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        {group.files.map((f, i) => {
          const keep = !drop.has(idOf(f));
          const note = i === 0 ? (sharper ? " · sharpest, suggested keep" : " · suggested keep") : "";
          return (
            <PickTile
              key={idOf(f)}
              f={f}
              on={keep}
              dim={!keep}
              onToggle={() => onToggle(f)}
              label={`Keep ${f.name}, ${formatBytes(f.size)}`}
              caption={
                <>
                  <span className={keep ? "font-semibold text-ink" : undefined}>{keep ? "Keep" : "Delete"}</span> · {formatBytes(f.size)}
                  {note}
                </>
              }
            />
          );
        })}
      </div>
      {group.count > group.files.length && <p className="mt-2 text-caption text-muted">Showing {n(group.files.length)} of {n(group.count)}.</p>}
      {kept === 0 && (
        <Banner
          tone="warn"
          title="Every photo here is set to delete"
          className="mt-3"
          action={
            <Button size="sm" onClick={onKeepBest}>
              Keep the sharpest
            </Button>
          }
        >
          None of these would stay in your storage.
        </Banner>
      )}
    </Card>
  );
}

export function PhotoPickGrid({ files, picked, setPicked, caption, label }: { files: PhotoFile[]; picked: Set<string>; setPicked: (next: Set<string>) => void; caption: (f: PhotoFile) => React.ReactNode; label: string }) {
  const all = files.length > 0 && files.every((f) => picked.has(idOf(f)));
  const some = files.some((f) => picked.has(idOf(f)));
  return (
    <Card padding="sm" className="mt-4">
      <div className="flex min-h-11 items-center gap-3 border-b border-line pb-2">
        <Checkbox label="Select all" checked={all} indeterminate={some && !all} onCheckedChange={(on) => setPicked(on ? new Set(files.map(idOf)) : new Set())} />
      </div>
      <ul aria-label={label} className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 max-sm:gap-2">
        {files.map((f) => {
          const on = picked.has(idOf(f));
          return (
            <li key={idOf(f)}>
              <PickTile
                f={f}
                on={on}
                onToggle={() => {
                  const next = new Set(picked);
                  if (on) next.delete(idOf(f));
                  else next.add(idOf(f));
                  setPicked(next);
                }}
                label={`Pick ${f.name} to delete`}
                caption={caption(f)}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function fileWhen(f: CleanFile) {
  return <span title={formatWhen(f.lastModified)}>{formatShortDate(f.lastModified)}</span>;
}
