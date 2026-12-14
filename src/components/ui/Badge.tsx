import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type BadgeTone = "neutral" | "link" | "ok" | "warn" | "bad" | "shared" | "archive" | "freeze" | "locked" | "vault" | "trash";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "bg-sunken text-muted",
  link: "bg-selected text-link",
  ok: "bg-ok-tint text-ok",
  warn: "bg-warn-tint text-warn",
  bad: "bg-bad-tint text-bad",
  shared: "bg-group-sharing-tint text-group-sharing",
  archive: "bg-archive-tint text-archive",
  freeze: "bg-freeze-tint text-freeze",
  locked: "bg-locked-tint text-locked",
  vault: "bg-vault-tint text-vault",
  trash: "bg-trash-tint text-trash",
};

export function Badge({ tone = "neutral", icon, className, children }: { tone?: BadgeTone; icon?: IconName; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-caption font-semibold whitespace-nowrap", badgeTones[tone], className)}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

export type ChipProps = Omit<React.ComponentPropsWithRef<"button">, "children"> & {
  selected?: boolean;
  icon?: IconName;
  onRemove?: () => void;
  removeLabel?: string;
  children: React.ReactNode;
};

export function Chip({ selected, icon, onRemove, removeLabel, className, children, type, ...props }: ChipProps) {
  // A chip with a remove button is not itself pressable, so only its button answers the mouse.
  const cls = cn(
    "hit-area inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-small font-medium whitespace-nowrap transition-colors duration-(--duration-quick) ease-drey",
    selected ? "border-link bg-selected text-link" : cn("border-line-strong bg-surface text-ink", !onRemove && "hover:bg-sunken"),
    className,
  );
  if (onRemove) {
    return (
      <span className={cn(cls, "pr-1")}>
        {icon && <Icon name={icon} size={14} />}
        {children}
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove ${typeof children === "string" ? children : ""}`.trim()}
          className="hit-area inline-flex size-5 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
        >
          <Icon name="close" size={12} />
        </button>
      </span>
    );
  }
  return (
    <button type={type ?? "button"} aria-pressed={selected ?? undefined} className={cls} {...props}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </button>
  );
}

export type StorageState = "archive" | "freeze" | "locked" | "vault" | "trash";

const markInfo: Record<StorageState, { label: string; icon: IconName; cls: string }> = {
  archive: { label: "Archive", icon: "archive", cls: "bg-archive-tint text-archive" },
  freeze: { label: "Deep freeze", icon: "freeze", cls: "bg-freeze-tint text-freeze" },
  locked: { label: "Locked", icon: "locked", cls: "bg-locked-tint text-locked" },
  vault: { label: "Vault", icon: "vault", cls: "bg-vault-tint text-vault" },
  trash: { label: "In trash", icon: "trash", cls: "bg-trash-tint text-trash" },
};

export function StatusMark({ state, label, className }: { state: StorageState; label?: React.ReactNode; className?: string }) {
  const m = markInfo[state];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-[5px] rounded-sm border-[1.4px] border-current px-2 text-caption font-semibold whitespace-nowrap", m.cls, className)}>
      <Icon name={m.icon} size={16} />
      {label ?? m.label}
    </span>
  );
}

export type DotTone = "ok" | "warn" | "bad" | "info" | "busy" | "idle";

const dotColor: Record<DotTone, string> = {
  ok: "text-ok",
  warn: "text-warn",
  bad: "text-bad",
  info: "text-link",
  busy: "text-action",
  idle: "text-muted",
};

function DotShape({ tone }: { tone: DotTone }) {
  switch (tone) {
    case "ok":
      return <circle cx="6" cy="6" r="5" fill="currentColor" />;
    case "warn":
      return <path d="M6 1.2 11 10.4H1z" fill="currentColor" strokeLinejoin="round" />;
    case "bad":
      return <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="currentColor" />;
    case "info":
      return <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.8" />;
    case "busy":
      return (
        <>
          <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M6 1.8a4.2 4.2 0 0 1 0 8.4z" fill="currentColor" />
        </>
      );
    default:
      return <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.2 2" />;
  }
}

export function StatusDot({ tone, label, srLabel, className }: { tone: DotTone; label?: React.ReactNode; srLabel?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" className={cn("shrink-0", dotColor[tone])}>
        <DotShape tone={tone} />
      </svg>
      {label}
      {!label && srLabel && <span className="sr-only">{srLabel}</span>}
    </span>
  );
}
