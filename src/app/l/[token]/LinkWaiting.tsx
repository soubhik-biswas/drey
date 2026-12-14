import { Lockup, Spinner } from "@/components/ui";

// What a link opens to is not known yet, so only the bar it will sit under is drawn.
export function LinkWaiting() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-16 items-center border-b border-line bg-surface px-8 max-sm:px-4">
        <Lockup height={26} />
      </header>
      <main className="grid min-h-[calc(100dvh-4rem)] place-items-center">
        <Spinner size={24} label="Opening the link" />
      </main>
    </div>
  );
}
