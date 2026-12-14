import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type Tone = "info" | "ok" | "warn" | "bad";

const surface: Record<Tone | "neutral", string> = {
  info: "bg-selected",
  ok: "bg-ok-tint",
  warn: "bg-warn-tint",
  bad: "bg-bad-tint",
  neutral: "border border-line bg-surface",
};

const ink: Record<Tone | "neutral", string> = {
  info: "text-link",
  ok: "text-ok",
  warn: "text-warn",
  bad: "text-bad",
  neutral: "text-muted",
};

export const toneIcon: Record<Tone | "neutral", IconName> = {
  info: "info",
  ok: "ok",
  warn: "warning",
  bad: "error",
  neutral: "info",
};

export type BannerProps = {
  tone?: Tone | "neutral";
  title?: React.ReactNode;
  icon?: IconName;
  action?: React.ReactNode;
  onDismiss?: () => void;
  // For a banner that is part of the page as it first appears, so it doesn't move while the page settles.
  still?: boolean;
  className?: string;
  children?: React.ReactNode;
};

export function Banner({ tone = "info", title, icon, action, onDismiss, still, className, children }: BannerProps) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-[12px] px-4 py-3.5 text-body text-ink", !still && "motion-safe:animate-rise-in", surface[tone], className)}
    >
      <Icon name={icon ?? toneIcon[tone]} size={18} className={cn("mt-px", ink[tone])} />
      <div className="min-w-0 flex-1 basis-48">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5")}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2 self-center max-sm:basis-full max-sm:pl-[30px]">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="hit-area -my-1 -mr-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted hover:bg-paper/60 hover:text-ink"
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}

export type InlinePanelProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  tone?: Tone | "neutral";
  icon?: IconName;
  footer?: React.ReactNode;
  onClose?: () => void;
  className?: string;
  children?: React.ReactNode;
};

export function InlinePanel({ title, description, tone = "neutral", icon, footer, onClose, className, children }: InlinePanelProps) {
  return (
    <section
      className={cn(
        "rounded-lg border border-line bg-surface p-5 shadow-sm motion-safe:animate-rise-in motion-safe:group-data-[leaving]/leave:animate-leave max-sm:p-4",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        {(icon || tone !== "neutral") && <Icon name={icon ?? toneIcon[tone]} size={18} className={cn("mt-1", ink[tone])} />}
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 text-ink">{title}</h2>
          {description && <p className="mt-0.5 text-body text-muted">{description}</p>}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="hit-area -mt-1 -mr-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted hover:bg-sunken hover:text-ink"
          >
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {children !== undefined && <div className="mt-4">{children}</div>}
      {footer && <div className="mt-5 flex flex-wrap justify-end gap-2 max-sm:flex-col max-sm:items-stretch">{footer}</div>}
    </section>
  );
}
