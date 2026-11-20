import { Logo, Mascot, cn, type MascotPose } from "@/components/ui";

export function StatePage({
  pose,
  title,
  children,
  actions,
  note,
  chrome = false,
}: {
  pose: MascotPose;
  title: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  note?: React.ReactNode;
  chrome?: boolean;
}) {
  const body = (
    <div className={cn("mx-auto flex max-w-[640px] flex-col items-center px-6 text-center", chrome ? "pt-[88px] pb-12 max-sm:pt-10 max-sm:pb-8" : "py-10")}>
      <Mascot pose={pose} size={150} drawKey={`state:${pose}`} className="max-sm:size-[130px]" />
      <h1 className="mt-2.5 font-hand text-display text-ink max-sm:text-hand-lg">{title}</h1>
      {children && <p className="mt-2.5 max-w-[460px] text-body-lg text-muted">{children}</p>}
      {actions && <div className="mt-[22px] flex flex-wrap items-center justify-center gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch">{actions}</div>}
      {note && <div className="mt-3 text-small text-muted">{note}</div>}
    </div>
  );
  if (!chrome) return <section className="motion-safe:animate-rise-in">{body}</section>;
  return (
    <div className="min-h-dvh paper-dots text-ink">
      <header className="flex min-h-[calc(72px+var(--safe-top))] items-center px-8 pt-safe max-sm:px-4">
        <span className="inline-flex items-center gap-1.5">
          <Logo size={29} decorative />
          <span className="pt-[3px] font-hand text-[24px] leading-none font-bold tracking-[-0.01em]">drey</span>
        </span>
      </header>
      <main className="pb-safe">{body}</main>
    </div>
  );
}
