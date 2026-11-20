"use client";

import { formatBytes } from "@/client/format";
import { Icon, type IconName } from "@/components/ui";

function BarButton({ icon, children, onClick, disabled, busy }: { icon: IconName; children: React.ReactNode; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      className="hit-area inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-paper/25 px-3 text-small font-medium text-paper transition-colors duration-(--duration-instant) ease-drey hover:bg-paper/10 disabled:opacity-45 max-md:min-h-12 max-md:min-w-14 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:border-0 max-md:px-2 max-md:text-caption md:h-8"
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
  onRename,
  onDelete,
  onClear,
}: {
  count: number;
  bytes: number;
  busy: boolean;
  onShare?: () => void;
  onDownload?: () => void;
  onMove?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onClear: () => void;
}) {
  return (
    <div
      role="region"
      aria-label="Selection"
      className="fixed inset-x-3 bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom))] z-30 flex items-center gap-1.5 rounded-lg bg-ink p-2 pl-4 text-paper shadow-xl motion-safe:animate-rise-in max-md:flex-wrap md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:max-w-[calc(100vw-48px)] md:-translate-x-1/2"
    >
      <p className="mr-2.5 shrink-0 font-semibold max-md:w-full max-md:pt-1 max-md:text-small" aria-live="polite">
        {count.toLocaleString()} selected <span className="font-normal text-paper/70">· {formatBytes(bytes)}</span>
      </p>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto max-md:justify-between">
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
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          title="Clear selection"
          className="hit-area ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-paper hover:bg-paper/10 max-md:size-11"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
  );
}
