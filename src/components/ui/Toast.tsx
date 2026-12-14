"use client";

import { Toast as BaseToast } from "@base-ui/react/toast";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type ToastTone = "default" | "ok" | "bad" | "busy";

type ToastData = { tone: ToastTone; action?: { label: string; onClick: () => void }; timeout: number };

export type ToastOptions = {
  description?: React.ReactNode;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  timeout?: number;
  id?: string;
};

export const toastManager = BaseToast.createToastManager();

function show(title: React.ReactNode, opts: ToastOptions = {}): string {
  const tone = opts.tone ?? "default";
  const timeout = opts.timeout ?? (tone === "busy" ? 0 : opts.action ? 6000 : tone === "bad" ? 8000 : 4000);
  const data: ToastData = { tone, action: opts.action, timeout };
  return toastManager.add({ id: opts.id, title, description: opts.description, timeout, priority: tone === "bad" ? "high" : "low", data });
}

export const toast = Object.assign(show, {
  ok: (title: React.ReactNode, opts: Omit<ToastOptions, "tone"> = {}) => show(title, { ...opts, tone: "ok" }),
  error: (title: React.ReactNode, opts: Omit<ToastOptions, "tone"> = {}) => show(title, { ...opts, tone: "bad" }),
  busy: (title: React.ReactNode, opts: Omit<ToastOptions, "tone"> = {}) => show(title, { ...opts, tone: "busy" }),
  undo: (title: React.ReactNode, onUndo: () => void, opts: Omit<ToastOptions, "action"> = {}) =>
    show(title, { ...opts, action: { label: "Undo", onClick: onUndo }, timeout: opts.timeout ?? 6000 }),
  update: (id: string, title: React.ReactNode, opts: ToastOptions = {}) => {
    const tone = opts.tone ?? "default";
    const timeout = opts.timeout ?? (tone === "busy" ? 0 : opts.action ? 6000 : 4000);
    toastManager.update(id, { title, description: opts.description, timeout, data: { tone, action: opts.action, timeout } });
  },
  dismiss: (id?: string) => toastManager.close(id),
});

export function useToast() {
  return toast;
}

const toneIcon: Partial<Record<ToastTone, IconName>> = { ok: "ok", bad: "error" };

function ToastItem({ t }: { t: ReturnType<typeof BaseToast.useToastManager>["toasts"][number] }) {
  const data = (t.data ?? { tone: "default", timeout: 4000 }) as ToastData;
  const icon = toneIcon[data.tone];
  return (
    <BaseToast.Root
      toast={t}
      swipeDirection={["down", "right"]}
      className="pointer-events-auto relative flex min-h-12 items-center gap-3 overflow-hidden rounded-[12px] bg-ink py-1.5 pr-1.5 pl-4 text-body font-medium text-paper shadow-[0_12px_32px_rgba(20,27,43,.24)] transition-[opacity,translate] duration-(--duration-sheet) ease-drey data-[ending-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit data-[starting-style]:translate-y-3 data-[starting-style]:opacity-0 motion-reduce:data-[starting-style]:translate-y-0"
    >
      {data.tone === "busy" ? (
        <Icon name="loading" size={18} className="motion-safe:animate-spin" />
      ) : (
        icon && <Icon name={icon} size={18} />
      )}
      <div className="min-w-0 flex-1 py-1">
        <BaseToast.Title className="text-body font-medium">{t.title}</BaseToast.Title>
        {t.description && <BaseToast.Description className="text-small opacity-80">{t.description}</BaseToast.Description>}
      </div>
      {data.action && (
        <BaseToast.Action
          onClick={() => {
            data.action?.onClick();
            toastManager.close(t.id);
          }}
          className="h-9 shrink-0 rounded-[8px] px-3 font-bold text-paper underline underline-offset-3 hover:bg-paper/10 pointer-coarse:h-11"
        >
          {data.action.label}
        </BaseToast.Action>
      )}
      <BaseToast.Close aria-label="Dismiss" className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] text-paper/70 hover:bg-paper/10 hover:text-paper pointer-coarse:size-11">
        <Icon name="close" size={16} />
      </BaseToast.Close>
      {data.action && data.timeout > 0 && (
        <span
          aria-hidden="true"
          data-motion-keep=""
          className="absolute inset-x-0 bottom-0 h-[3px] origin-left animate-drain bg-paper/40 group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]"
          style={{ "--toast-time": `${data.timeout}ms` } as React.CSSProperties}
        />
      )}
    </BaseToast.Root>
  );
}

function ToastList() {
  const { toasts } = BaseToast.useToastManager();
  return toasts.map((t) => <ToastItem key={t.id} t={t} />);
}

export function ToastHost({ className }: { className?: string }) {
  return (
    <BaseToast.Provider toastManager={toastManager} limit={3}>
      <BaseToast.Portal>
        <BaseToast.Viewport
          className={cn(
            "group pointer-events-none fixed inset-x-0 bottom-[max(calc(var(--toast-offset)+var(--safe-bottom)),var(--float-floor,0px))] z-[60] mx-auto flex w-[min(480px,calc(100vw-32px))] flex-col gap-2 outline-none",
            className,
          )}
        >
          <ToastList />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}
