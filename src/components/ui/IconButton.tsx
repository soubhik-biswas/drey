import Link from "next/link";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { WaitMark } from "./Spinner";
import { Tooltip } from "./Tooltip";

export type IconButtonVariant = "ghost" | "outline" | "primary" | "danger" | "glass";

const variants: Record<IconButtonVariant, string> = {
  ghost: "border-transparent bg-transparent text-ink hover:bg-sunken",
  outline: "border-line bg-surface text-ink hover:bg-sunken",
  primary: "border-action bg-action text-on-action hover:bg-action-hover",
  danger: "border-transparent bg-transparent text-bad hover:bg-bad-tint",
  glass: "on-photo border-transparent hover:bg-glass-strong aria-expanded:bg-glass-strong",
};

export function iconButtonClass(opts: { variant?: IconButtonVariant; dense?: boolean; className?: string } = {}) {
  return cn(
    "hit-area inline-flex shrink-0 items-center justify-center border transition-[background-color,color,scale] duration-(--duration-quick) ease-drey active:scale-[.96] disabled:pointer-events-none disabled:opacity-45 aria-disabled:not-aria-busy:pointer-events-none aria-disabled:opacity-45",
    opts.dense ? "size-8 rounded-[8px]" : "size-10 rounded-md",
    variants[opts.variant ?? "ghost"],
    opts.className,
  );
}

type Common = {
  icon: IconName;
  label: string;
  variant?: IconButtonVariant;
  dense?: boolean;
  loading?: boolean;
  tooltip?: boolean;
  shortcut?: string;
  tooltipSide?: "top" | "bottom" | "left" | "right";
  className?: string;
};

type AsButton = Common & Omit<React.ComponentPropsWithRef<"button">, keyof Common | "children"> & { href?: undefined };
type AsLink = Common & Omit<React.ComponentPropsWithRef<"a">, keyof Common | "children"> & { href: string };

export type IconButtonProps = AsButton | AsLink;

export function IconButton(props: IconButtonProps) {
  const { icon, label, variant, dense, loading, tooltip = true, shortcut, tooltipSide, className, ...rest } = props;
  const cls = iconButtonClass({ variant, dense, className });
  const glyph = loading ? (
    <WaitMark size={dense ? 16 : 18} />
  ) : (
    <Icon name={icon} size={dense ? 16 : 18} />
  );
  let el: React.ReactElement<Record<string, unknown>>;
  if (rest.href !== undefined) {
    const { href, onClick, ...anchor } = rest as Omit<AsLink, keyof Common>;
    // Server pages render link buttons, so a handler is only attached when there is something to stop.
    const waiting = {
      "aria-busy": loading || undefined,
      "aria-disabled": loading || undefined,
      onClick: loading ? (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault() : onClick,
    };
    el = /^[a-z]+:/i.test(href) || anchor.download !== undefined ? (
      <a href={href} aria-label={label} className={cls} {...anchor} {...waiting}>
        {glyph}
      </a>
    ) : (
      <Link href={href} aria-label={label} className={cls} {...anchor} {...waiting}>
        {glyph}
      </Link>
    );
  } else {
    const { disabled, type, onClick, ...button } = rest as Omit<AsButton, keyof Common>;
    // A loading button stays enabled, even if the caller disables it, so it keeps focus; the click is swallowed instead.
    el = (
      <button
        type={type ?? "button"}
        aria-label={label}
        className={cls}
        disabled={disabled && !loading}
        aria-disabled={loading || undefined}
        aria-busy={loading || undefined}
        {...button}
        onClick={(e) => {
          if (loading) {
            e.preventDefault();
            return;
          }
          onClick?.(e);
        }}
      >
        {glyph}
      </button>
    );
  }
  if (!tooltip) return el;
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide}>
      {el}
    </Tooltip>
  );
}
