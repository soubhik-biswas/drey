"use client";

import { formatBytes } from "@/client/format";
import { Icon, type IconName } from "@/components/ui";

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
      className="hit-area inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper transition-colors duration-(--duration-instant) ease-drey hover:bg-paper/10 disabled:opacity-45 aria-pressed:bg-paper/15 max-md:min-h-12 max-md:min-w-12 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:border-0 max-md:px-1 max-md:text-caption md:h-8"
    >
      <Icon name={busy ? "loading" : icon} size={16} className={busy ? "motion-safe:animate-spin" : undefined} />
      {children}
    </button>
  );
}

export function SelectionBar({
  count,
  bytes,
  busy,
  onShare,
  onDownload,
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
  onMove?: () => void;
  onCopy?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onDetails?: () => void;
  detailsOn?: boolean;
  onClear: () => void;
}) {
  return (
    <div
      role="region"
      aria-label="Selection"
      className="fixed inset-x-3 bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom)+var(--tray-height,0px))] z-30 flex items-center gap-1.5 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in max-md:flex-wrap md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom)+var(--tray-height,0px))] md:left-1/2 md:max-w-[calc(100vw-48px)] md:-translate-x-1/2"
    >
      <p className="mr-2.5 shrink-0 font-semibold max-md:min-w-0 max-md:flex-1 max-md:text-small" aria-live="polite">
        {count.toLocaleString()} selected <span className="font-normal text-paper/70">· {formatBytes(bytes)}</span>
      </p>
      <div className="-m-1 flex min-w-0 items-center gap-1.5 overflow-x-auto p-1 max-md:order-last max-md:w-full max-md:justify-between max-md:gap-1 md:flex-1">
        {onShare && (
          <BarButton icon="share" onClick={onShare}>
            Share
          </BarButton>
        )}
        {onDownload && (
          <BarButton icon="download" onClick={onDownload} disabled={busy} busy={busy}>
            Download
          </BarButton>
        )}
        {onMove && (
          <BarButton icon="move" onClick={onMove}>
            Move
          </BarButton>
        )}
        {onCopy && (
          <BarButton icon="copy" onClick={onCopy}>
            Copy
          </BarButton>
        )}
        {onRename && (
          <BarButton icon="rename" onClick={onRename}>
            Rename
          </BarButton>
        )}
        {onDelete && (
          <BarButton icon="trash" onClick={onDelete}>
            Delete
          </BarButton>
        )}
        {onDetails && (
          <BarButton icon="info" onClick={onDetails} pressed={!!detailsOn}>
            Details
          </BarButton>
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
