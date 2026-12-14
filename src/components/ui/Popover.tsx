"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import { cn } from "./cn";

export type PopoverProps = {
  trigger: React.ReactElement<Record<string, unknown>>;
  title?: React.ReactNode;
  description?: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children?: React.ReactNode;
};

export function Popover({ trigger, title, description, side = "bottom", align = "start", open, onOpenChange, className, children }: PopoverProps) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange ? (o) => onOpenChange(o) : undefined}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner side={side} align={align} sideOffset={8} collisionPadding={12} className="z-50">
          <BasePopover.Popup
            className={cn(
              "w-[min(360px,calc(100vw-24px))] origin-(--transform-origin) rounded-lg border border-line bg-surface p-4 text-ink shadow-lg outline-none transition-[opacity,scale] duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:scale-[.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit",
              className,
            )}
          >
            {title && <BasePopover.Title className="text-h3">{title}</BasePopover.Title>}
            {description && <BasePopover.Description className="mt-0.5 text-body text-muted">{description}</BasePopover.Description>}
            {children !== undefined && <div className={cn((title || description) && "mt-3")}>{children}</div>}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
