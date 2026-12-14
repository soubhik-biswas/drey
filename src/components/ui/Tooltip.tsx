"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

export type TooltipProps = {
  content: React.ReactNode;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  disabled?: boolean;
  children: React.ReactElement<Record<string, unknown>>;
};

export function Tooltip({ content, shortcut, side = "top", disabled, children }: TooltipProps) {
  return (
    <BaseTooltip.Root disabled={disabled}>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={8} collisionPadding={8} className="z-50">
          <BaseTooltip.Popup className="flex h-[30px] origin-(--transform-origin) items-center gap-1.5 rounded-[8px] bg-ink px-2.5 text-caption text-paper shadow-md transition-[opacity,scale] duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:scale-[.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit">
            {content}
            {shortcut && <span className="opacity-75">· {shortcut}</span>}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
