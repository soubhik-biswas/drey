import { Lockup, cn } from "@/components/ui";

export function AuthShell({ width = "default", children }: { width?: "default" | "wide"; children: React.ReactNode }) {
  return (
    <div className="paper-dots flex min-h-dvh flex-col pb-safe">
      <header className="flex h-[72px] items-center px-8 pt-safe max-sm:hidden">
        <Lockup height={28} />
      </header>
      <main className={cn("mx-auto w-full flex-1 px-6 py-12 max-sm:px-4 max-sm:pt-[calc(20px+var(--safe-top))] max-sm:pb-6", width === "wide" ? "max-w-[520px]" : "max-w-[480px]")}>
        {children}
      </main>
    </div>
  );
}

export function AuthCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-lg border border-line bg-surface p-7 shadow-[0_10px_30px_rgba(20,27,43,.06)] motion-safe:animate-rise-in",
        "max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function AuthProblem({
  mascot,
  title,
  children,
  action,
  footnote,
}: {
  mascot: React.ReactNode;
  title: React.ReactNode;
  children: React.ReactNode;
  action: React.ReactNode;
  footnote?: React.ReactNode;
}) {
  return (
    <AuthCard>
      <div className="flex flex-col items-center text-center">
        {mascot}
        <h1 className="mt-2 text-h2 tracking-[-0.01em] text-ink">{title}</h1>
        <div className="mt-2 text-[15px] leading-[22px] text-muted">{children}</div>
        <div className="mt-[22px] flex w-full justify-center max-sm:mt-8">{action}</div>
        {footnote && <div className="mt-3.5 text-small text-muted">{footnote}</div>}
      </div>
    </AuthCard>
  );
}
