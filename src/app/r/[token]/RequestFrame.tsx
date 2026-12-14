import { Lockup, Spinner, cn } from "@/components/ui";

export function RequestFrame({ children, width = "max-w-[600px]" }: { children: React.ReactNode; width?: string }) {
  return (
    <div className="paper-dots min-h-dvh">
      <header className="flex h-[72px] items-center px-8 max-sm:px-4">
        <Lockup height={30} />
      </header>
      <main className={cn("mx-auto px-6 pt-12 pb-16 max-sm:px-4 max-sm:pt-4 max-sm:pb-0", width)}>
        <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">{children}</div>
      </main>
    </div>
  );
}

export function RequestOpening() {
  return (
    <div className="grid min-h-56 place-items-center">
      <Spinner size={24} label="Opening the request" />
    </div>
  );
}

export function RequestWaiting() {
  return (
    <RequestFrame>
      <RequestOpening />
    </RequestFrame>
  );
}
