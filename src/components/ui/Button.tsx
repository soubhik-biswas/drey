import Link from "next/link";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { WaitMark } from "./Spinner";

export type ButtonVariant = "primary" | "default" | "ghost" | "danger";
export type ButtonSize = "sm" | "default" | "lg";

const base =
  "hit-area inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap border font-semibold leading-none no-underline transition-[background-color,border-color,color,opacity,scale,filter] duration-(--duration-quick) ease-drey active:scale-[.98] disabled:pointer-events-none disabled:opacity-45 aria-disabled:not-aria-busy:pointer-events-none aria-disabled:opacity-45";

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 rounded-[8px] px-3 text-[13px]",
  default: "h-10 rounded-md px-4 text-[14px]",
  lg: "h-12 rounded-[12px] px-[22px] text-[15px]",
};

const variants: Record<ButtonVariant, string> = {
  primary: "border-action bg-action text-on-action hover:border-action-hover hover:bg-action-hover",
  default: "border-line-strong bg-surface text-ink hover:bg-sunken",
  ghost: "border-transparent bg-transparent text-ink hover:bg-sunken",
  danger: "border-bad bg-bad text-on-action hover:brightness-[.92]",
};

export function buttonClass(opts: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {}) {
  return cn(base, sizes[opts.size ?? "default"], variants[opts.variant ?? "default"], opts.block && "w-full", opts.className);
}

type Common = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
  icon?: IconName;
  iconEnd?: IconName;
  className?: string;
  children?: React.ReactNode;
};

type AsButton = Common & Omit<React.ComponentPropsWithRef<"button">, keyof Common> & { href?: undefined };
type AsLink = Common & Omit<React.ComponentPropsWithRef<"a">, keyof Common> & { href: string; external?: boolean };

export type ButtonProps = AsButton | AsLink;

function Inner({ loading, icon, iconEnd, children, size }: Common) {
  const iconSize = size === "lg" ? 18 : 16;
  return (
    <>
      {loading ? (
        <WaitMark size={iconSize} />
      ) : (
        icon && <Icon name={icon} size={iconSize} />
      )}
      {children}
      {iconEnd && !loading && <Icon name={iconEnd} size={iconSize} />}
    </>
  );
}

export function Button(props: ButtonProps) {
  const { variant, size, block, loading, icon, iconEnd, className, children, ...rest } = props;
  const cls = buttonClass({ variant, size, block, className });
  const inner = <Inner loading={loading} icon={icon} iconEnd={iconEnd} size={size}>{children}</Inner>;
  if (rest.href !== undefined) {
    const { external, href, onClick, ...anchor } = rest as Omit<AsLink, keyof Common>;
    // Server pages render link buttons, so a handler is only attached when there is something to stop.
    const waiting = {
      "aria-busy": loading || undefined,
      "aria-disabled": loading || undefined,
      onClick: loading ? (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault() : onClick,
    };
    if (external || anchor.download !== undefined || /^[a-z]+:/i.test(href)) {
      return (
        <a href={href} className={cls} {...anchor} {...waiting}>
          {inner}
        </a>
      );
    }
    return (
      <Link href={href} className={cls} {...anchor} {...waiting}>
        {inner}
      </Link>
    );
  }
  const { disabled, onClick, ...button } = rest as Omit<AsButton, keyof Common>;
  // A loading button stays enabled, even if the caller disables it, so it keeps focus; preventDefault blocks a second submit.
  return (
    <button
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
      {inner}
    </button>
  );
}
