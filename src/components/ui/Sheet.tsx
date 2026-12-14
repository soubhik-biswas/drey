"use client";

import { useEffect, useRef } from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { gsap, sheetDrag } from "@/client/motion";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { iconButtonClass } from "./IconButton";
import { useDialogState } from "./Dialog";
import { useMediaQuery } from "./useMediaQuery";

export type SheetProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactElement<Record<string, unknown>>;
  title: React.ReactNode;
  description?: React.ReactNode;
  hideTitle?: boolean;
  side?: "auto" | "bottom" | "right";
  footer?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
};

export function Sheet({ open, defaultOpen, onOpenChange, trigger, title, description, hideTitle, side = "auto", footer, className, children }: SheetProps) {
  const [isOpen, setOpen] = useDialogState(open, defaultOpen, onOpenChange);
  const wide = useMediaQuery("(min-width: 768px)");
  const bottom = side === "bottom" || (side === "auto" && !wide);
  const popupRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  const hasFooter = !!footer;

  useEffect(() => {
    if (!isOpen || !bottom) return;
    let drag: ReturnType<typeof sheetDrag> | null = null;
    const frame = requestAnimationFrame(() => {
      const el = popupRef.current;
      if (!el) return;
      gsap.set(el, { y: 0 });
      const h = el.offsetHeight;
      // A half-open stop would push the footer's buttons off screen.
      const half = !hasFooter && h > window.innerHeight * 0.6 ? Math.round(h / 2) : 0;
      drag = sheetDrag(el, {
        handle: handleRef.current,
        scrim: scrimRef.current,
        stops: { full: 0, half, closed: h },
        onClose: () => setOpenRef.current(false),
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      drag?.kill();
    };
  }, [isOpen, bottom, hasFooter]);

  // Phone keyboards shrink only the visual viewport, so a bottom sheet would sit behind one; lift it above.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!isOpen || !bottom || !vv) return;
    const fit = () => {
      const el = popupRef.current;
      if (!el) return;
      const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      el.style.bottom = covered ? `${covered}px` : "";
      el.style.maxHeight = covered ? `${Math.round(vv.height * 0.92)}px` : "";
    };
    const frame = requestAnimationFrame(fit);
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      popupRef.current?.style.removeProperty("bottom");
      popupRef.current?.style.removeProperty("max-height");
    };
  }, [isOpen, bottom]);

  return (
    <BaseDialog.Root open={isOpen} onOpenChange={(o) => setOpen(o)}>
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop
          ref={scrimRef}
          className="fixed inset-0 z-40 bg-scrim transition-opacity duration-(--duration-sheet) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-base) data-[ending-style]:ease-exit"
        />
        <BaseDialog.Popup
          ref={popupRef}
          className={cn(
            "fixed z-40 flex flex-col bg-surface text-ink outline-none transition-[translate,opacity] duration-(--duration-sheet) ease-drey data-[ending-style]:duration-(--duration-base) data-[ending-style]:ease-exit motion-reduce:data-[ending-style]:translate-x-0 motion-reduce:data-[ending-style]:translate-y-0 motion-reduce:data-[ending-style]:opacity-0 motion-reduce:data-[starting-style]:translate-x-0 motion-reduce:data-[starting-style]:translate-y-0 motion-reduce:data-[starting-style]:opacity-0",
            bottom
              ? "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[24px] pb-safe shadow-[0_-12px_40px_rgba(20,27,43,.18)] data-[ending-style]:translate-y-full data-[starting-style]:translate-y-full"
              : "inset-y-0 right-0 w-[440px] max-w-full border-l border-line shadow-xl data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full",
            className,
          )}
        >
          {bottom && (
            <div ref={handleRef} className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing" aria-hidden="true">
              <span className="h-[5px] w-10 rounded-[3px] bg-line-strong" />
            </div>
          )}
          <div className={cn("flex shrink-0 items-start gap-3 px-5", bottom ? "pt-1 pb-3" : "pt-5 pb-4", hideTitle && "sr-only")}>
            <div className="min-w-0 flex-1">
              <BaseDialog.Title className={cn("text-h3 text-ink", bottom && "ellipsis")}>{title}</BaseDialog.Title>
              {description && <BaseDialog.Description className="mt-0.5 text-small text-muted">{description}</BaseDialog.Description>}
            </div>
            <BaseDialog.Close aria-label="Close" className={iconButtonClass({ dense: true, className: "-mr-1.5" })}>
              <Icon name="close" size={16} />
            </BaseDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
          {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 py-4 max-sm:flex-col max-sm:items-stretch">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
