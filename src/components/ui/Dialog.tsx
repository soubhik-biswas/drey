"use client";

import { useState } from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { Button, buttonClass, type ButtonVariant } from "./Button";
import { Banner } from "./Banner";
import { iconButtonClass } from "./IconButton";
import { useSingleDialog } from "./dialog-stack";

export type DialogSize = "default" | "wide" | "picker";

const widths: Record<DialogSize, string> = {
  default: "max-w-[480px]",
  wide: "max-w-[560px]",
  picker: "max-w-[720px]",
};

export type DialogProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactElement<Record<string, unknown>>;
  title: React.ReactNode;
  description?: React.ReactNode;
  size?: DialogSize;
  footer?: React.ReactNode;
  dismissible?: boolean;
  showClose?: boolean;
  initialFocus?: React.RefObject<HTMLElement | null>;
  className?: string;
  children?: React.ReactNode;
};

export function useDialogState(open: boolean | undefined, defaultOpen: boolean | undefined, onOpenChange?: (open: boolean) => void) {
  const [inner, setInner] = useState(!!defaultOpen);
  const isOpen = open ?? inner;
  const setOpen = (next: boolean) => {
    if (open === undefined) setInner(next);
    onOpenChange?.(next);
  };
  useSingleDialog(isOpen, () => setOpen(false));
  return [isOpen, setOpen] as const;
}

export function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  description,
  size = "default",
  footer,
  dismissible = true,
  showClose = true,
  initialFocus,
  className,
  children,
}: DialogProps) {
  const [isOpen, setOpen] = useDialogState(open, defaultOpen, onOpenChange);
  return (
    <BaseDialog.Root open={isOpen} onOpenChange={(o) => setOpen(o)} disablePointerDismissal={!dismissible}>
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-scrim transition-opacity duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit" />
        <BaseDialog.Popup
          initialFocus={initialFocus}
          className={cn(
            "fixed top-1/2 left-1/2 z-40 max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-7 text-ink shadow-xl outline-none transition-[opacity,scale] duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:scale-[.98] data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit max-sm:p-5",
            widths[size],
            className,
          )}
        >
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <BaseDialog.Title className="text-h2 text-ink max-sm:text-[22px] max-sm:leading-7">{title}</BaseDialog.Title>
              {description && <BaseDialog.Description className="mt-1.5 text-body text-muted">{description}</BaseDialog.Description>}
            </div>
            {showClose && (
              <BaseDialog.Close aria-label="Close" className={iconButtonClass({ dense: true, className: "-mt-1 -mr-2" })}>
                <Icon name="close" size={16} />
              </BaseDialog.Close>
            )}
          </div>
          {children !== undefined && <div className="mt-5">{children}</div>}
          {footer && <div className="mt-6 flex flex-wrap justify-end gap-2 max-sm:flex-col max-sm:items-stretch">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export function DialogClose({ children, variant = "default", className }: { children: React.ReactNode; variant?: ButtonVariant; className?: string }) {
  return <BaseDialog.Close className={buttonClass({ variant, className })}>{children}</BaseDialog.Close>;
}

export type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  onConfirm: () => unknown | Promise<unknown>;
  children?: React.ReactNode;
};

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, cancelLabel = "Cancel", tone = "primary", onConfirm, children }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setError(null);
        onOpenChange(o);
      }}
      title={title}
      description={description}
      footer={
        <>
          <DialogClose>{cancelLabel}</DialogClose>
          <Button variant={tone === "danger" ? "danger" : "primary"} loading={busy} onClick={run}>
            {error ? "Try again" : confirmLabel}
          </Button>
        </>
      }
    >
      {children || error ? (
        <div className="flex flex-col gap-3">
          {children}
          {error && <Banner tone="bad">{error}</Banner>}
        </div>
      ) : undefined}
    </Dialog>
  );
}
