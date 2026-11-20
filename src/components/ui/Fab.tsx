"use client";

import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type FabProps = Omit<React.ComponentPropsWithRef<"button">, "children"> & { icon?: IconName; label: string };

export function Fab({ icon = "plus", label, className, type, ...props }: FabProps) {
  return (
    <button
      type={type ?? "button"}
      aria-label={label}
      className={cn(
        "fixed right-5 bottom-[calc(96px+var(--tray-height,0px)+var(--safe-bottom))] z-30 inline-flex size-14 items-center justify-center rounded-[18px] bg-action text-on-action shadow-[0_8px_24px_rgba(20,27,43,.22)] transition-[background-color,scale] duration-(--duration-quick) ease-drey hover:bg-action-hover active:scale-[.94] disabled:opacity-45 md:hidden",
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={22} />
    </button>
  );
}
