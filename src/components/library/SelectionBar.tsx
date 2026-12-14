"use client";

import { useRef } from "react";
import { formatBytes } from "@/client/format";
import { Icon, Menu, useEdgeFade, useFloatFloor, useMediaQuery, type IconName, type MenuAction } from "@/components/ui";
import { fitBar } from "./selection-actions";

const barButtonClass =
  "hit-area inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper transition-colors duration-(--duration-instant) ease-drey hover:bg-paper/10 disabled:opacity-45 aria-pressed:bg-paper/15 max-md:min-h-12 max-md:min-w-12 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:border-0 max-md:px-1 max-md:text-caption md:h-8";

const NARROW_SLOTS = 5;
const MID_SLOTS = 7;

function BarButton({
  icon,
  children,
  onClick,
  disabled,
  busy,
  pressed,
}: {
  icon: IconName;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      className={barButtonClass}
    >
      <Icon name={busy ? "loading" : icon} size={16} className={busy ? "motion-safe:animate-spin" : undefined} />
      {children}
    </button>
  );
}

type BarAction = { key: string; label: string; icon: IconName; onClick: () => void; disabled?: boolean; busy?: boolean; pressed?: boolean; spare?: boolean };

export function SelectionBar({
  count,
  bytes,
  busy,
  onShare,
  onDownload,
  onStar,
  starred,
  onTag,
  onAddToAlbum,
  onMove,
  onCopy,
  onRename,
  onDelete,
  onDetails,
  detailsOn,
  onClear,
}: {
  count: number;
  bytes: number;
  busy: boolean;
  onShare?: () => void;
  onDownload?: () => void;
  onStar?: () => void;
  starred?: boolean;
  onTag?: () => void;
  onAddToAlbum?: () => void;
  onMove?: () => void;
  onCopy?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onDetails?: () => void;
  detailsOn?: boolean;
  onClear: () => void;
}) {
  const narrow = useMediaQuery("(max-width: 1023.98px)");
  const mid = useMediaQuery("(max-width: 1279.98px)");
  const options: (BarAction | undefined)[] = [
    onShare && { key: "share", label: "Share", icon: "share", onClick: onShare },
    onDownload && { key: "download", label: "Download", icon: "download", onClick: onDownload, disabled: busy, busy },
    onStar && { key: "star", label: starred ? "Unstar" : "Star", icon: "star", onClick: onStar, spare: true },
    onTag && { key: "tag", label: "Tag", icon: "tag", onClick: onTag, spare: true },
    onAddToAlbum && { key: "album", label: "Add to album", icon: "album", onClick: onAddToAlbum, spare: true },
    onMove && { key: "move", label: "Move", icon: "move", onClick: onMove },
    onCopy && { key: "copy", label: "Copy", icon: "copy", onClick: onCopy, spare: true },
    onRename && { key: "rename", label: "Rename", icon: "rename", onClick: onRename, spare: true },
    onDelete && { key: "delete", label: "Delete", icon: "trash", onClick: onDelete },
    onDetails && { key: "details", label: "Details", icon: "info", onClick: onDetails, pressed: !!detailsOn, spare: true },
  ];
  const actions = options.filter((a): a is BarAction => !!a);
  const { inline, overflow } = fitBar(actions, narrow ? NARROW_SLOTS : mid ? MID_SLOTS : actions.length);
  const fade = useEdgeFade<HTMLDivElement>({ key: inline.length + overflow.length });
  const floorRef = useRef<HTMLDivElement>(null);
  useFloatFloor(floorRef);
  return (
    <div
      role="region"
      ref={floorRef}
      aria-label="Selection"
      className="fixed inset-x-3 bottom-[calc(var(--bottombar-space,0px)+12px+var(--safe-bottom)+var(--tray-height,0px))] z-30 flex items-center gap-1.5 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in motion-safe:group-data-[leaving]/leave:animate-leave max-md:flex-wrap md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom)+var(--tray-height,0px))] md:left-1/2 md:w-max md:max-w-[calc(100vw-48px)] md:-translate-x-1/2"
    >
      <p className="mr-2.5 shrink-0 font-semibold max-md:min-w-0 max-md:flex-1 max-md:text-small" aria-live="polite">
        {count.toLocaleString("en-GB")} selected <span className="font-normal text-paper/70">· {formatBytes(bytes)}</span>
      </p>
      <div ref={fade.ref} style={fade.style} className="-m-1 flex min-w-0 items-center gap-1.5 overflow-x-auto p-1 max-md:order-last max-md:w-full max-md:justify-between max-md:gap-1 md:flex-1">
        {inline.map((a) => (
          <BarButton key={a.key} icon={a.icon} onClick={a.onClick} disabled={a.disabled} busy={a.busy} pressed={a.pressed}>
            {a.label}
          </BarButton>
        ))}
        {overflow.length > 0 && (
          <Menu
            side="top"
            align="end"
            trigger={
              <button type="button" className={barButtonClass}>
                <Icon name="more" size={16} />
                More
              </button>
            }
            items={overflow.map((a): MenuAction => ({ label: a.pressed ? "Hide details" : a.label, icon: a.icon, onSelect: a.onClick, disabled: a.disabled }))}
          />
        )}
      </div>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear selection"
        title="Clear selection"
        className="hit-area inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-paper hover:bg-paper/10 max-md:size-11 md:ml-auto"
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
