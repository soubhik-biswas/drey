"use client";

import { useEffect, useRef } from "react";
import { Banner, Button, Icon, Logo, Progress, Switch, ThemeControl, toast } from "@/components/ui";
import { packFromHash } from "@/client/organise/share";
import { useOrganiser } from "./useOrganiser";
import { RulesPanel } from "./RulesPanel";
import { SortStage } from "./SortStage";
import { ApplyBar } from "./ApplyBar";
import { ResultPanel } from "./ResultPanel";
import { StartScreen } from "./StartScreen";
import { plural } from "./labels";

type Cloud = { bucket: number; prefix: string; name: string } | null;

export function OrganiseApp({ signedIn, cloud }: { signedIn: boolean; cloud: Cloud }) {
  const o = useOrganiser();
  const opened = useRef(false);
  const { loadPack, setError, openCloud, tryDemo } = o;
  const starters = useRef({ openCloud, tryDemo });
  starters.current = { openCloud, tryDemo };

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const fromLink = packFromHash(location.hash);
    if (fromLink && "pack" in fromLink) {
      loadPack(fromLink.pack);
      toast(`Rules from a link: “${fromLink.pack.name}”`, { description: "Choose a folder to see what they would do. Nothing runs until you apply.", tone: "ok" });
      history.replaceState(null, "", location.pathname + location.search);
    } else if (fromLink) {
      setError(`The rules in this link can't be used: ${fromLink.errors[0]}`);
    }
  }, [loadPack, setError]);

  // Runs on every mount: a remount cancels the first load, so the second one must start it again.
  useEffect(() => {
    const { openCloud: open, tryDemo: demo } = starters.current;
    if (cloud) void open(cloud.bucket, cloud.prefix, cloud.name);
    else if (new URLSearchParams(location.search).get("demo") === "1") void demo();
  }, [cloud]);

  const working = o.phase === "applying" || o.phase === "undoing";
  const finished = o.phase === "applied" || o.phase === "undone";
  const reading = o.phase === "scanning" || o.reading;
  const folderName = o.origin?.name || "this folder";

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a href="#main" className="sr-only z-50 rounded-md bg-surface px-4 py-2 shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4 md:px-6 lg:px-8">
        <a href="/organise" className="flex items-center gap-2.5 rounded-md text-ink no-underline" onClick={(e) => {
          if (o.phase !== "start" && !working) {
            e.preventDefault();
            o.reset();
          }
        }}>
          <Logo size={28} decorative />
          <span className="text-body-lg font-semibold">Smart Organise</span>
        </a>
        <nav className="flex items-center gap-2 sm:gap-4" aria-label="Smart Organise">
          <a href="/organise/privacy" className="text-small text-muted hover:text-ink max-sm:hidden">
            Privacy
          </a>
          <ThemeControl variant="segmented" className="max-md:hidden" />
          <Button size="sm" variant="ghost" href={signedIn ? "/home" : "/"}>
            {signedIn ? "Open Drey" : "Get Drey"}
          </Button>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 px-4 outline-none md:px-6 lg:px-8">
        {o.phase === "start" || o.phase === "preparing" || !o.origin ? (
          <StartScreen
            busy={o.busy}
            preparing={o.phase === "preparing"}
            error={o.error}
            resume={o.resume}
            recursive={o.recursive}
            onRecursive={o.changeRecursive}
            onChoose={o.chooseFolder}
            onDemo={o.tryDemo}
            onDrop={o.dropFolder}
            onContinue={o.continueRun}
            onDismiss={o.dismissResume}
            onClearError={() => o.setError(null)}
          />
        ) : (
          <div className="mx-auto max-w-[1440px] pt-6">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="text-caption font-semibold tracking-wide text-muted uppercase">{o.origin.kind === "drey" ? "Your storage" : o.origin.kind === "demo" ? "Sample files" : "On this computer"}</p>
                <h1 className="flex min-w-0 items-center gap-2 text-h1">
                  <Icon name="folder-open" size={28} className="shrink-0 text-brass" />
                  <span className="truncate">{folderName}</span>
                </h1>
                <p className="mt-1 text-small text-muted">
                  {o.phase === "scanning" ? "Looking through the folder…" : plural(o.files.length, "file")}
                  {o.scanNote.skipped > 0 && ` · ${plural(o.scanNote.skipped, "hidden or system item")} left alone`}
                  {o.scanNote.unreadable > 0 && ` · ${plural(o.scanNote.unreadable, "file")} couldn't be read`}
                  {o.scanNote.truncated && " · only the first 200,000 files are shown"}
                </p>
              </div>
              {!finished && (
                <div className="flex flex-wrap items-center gap-3">
                  <Switch checked={o.recursive} onCheckedChange={o.changeRecursive} disabled={working || o.origin.kind === "demo"} label="Include subfolders" />
                  <Button variant="ghost" icon="folder-open" onClick={o.chooseFolder} disabled={working}>
                    Choose another folder
                  </Button>
                </div>
              )}
            </div>
            {o.busy && !working && (
              <div className="mb-4 max-w-md" aria-live="polite">
                <p className="mb-1.5 text-small text-muted">
                  {o.busy.label}
                  {o.busy.total > 0 && ` · ${o.busy.done.toLocaleString("en-GB")} of ${o.busy.total.toLocaleString("en-GB")}`}
                  {o.busy.total === 0 && o.busy.done > 0 && ` · ${o.busy.done.toLocaleString("en-GB")} found`}
                </p>
                <Progress value={o.busy.total ? (o.busy.done / o.busy.total) * 100 : null} label={o.busy.label} />
              </div>
            )}
            {o.error && (
              <Banner tone="bad" className="mb-4" title="That didn't work" onDismiss={() => o.setError(null)}>
                {o.error}
              </Banner>
            )}
            {finished && o.summary ? (
              <ResultPanel
                mode={o.phase === "applied" ? "applied" : "undone"}
                summary={o.summary}
                plan={o.files.length ? o.plan : null}
                tiles={o.tiles}
                folderName={folderName}
                canFinish={!!o.run}
                onUndo={o.undo}
                onFinish={o.finish}
                onAgain={() => void o.rescan()}
                onOther={o.reset}
              />
            ) : (
              <>
                <div className="grid gap-8 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
                  <div className="lg:order-2">
                    <SortStage tiles={o.tiles} plan={o.plan} scanning={o.phase === "scanning"} folderName={folderName} facts={o.facts} />
                  </div>
                  <div className="lg:order-1">
                    <RulesPanel pack={o.pack} recipeId={o.recipeId} plan={o.plan} onRecipe={o.pickRecipe} onRules={o.setRules} onPack={o.loadPack} disabled={working} />
                  </div>
                </div>
                <ApplyBar
                  phase={o.phase}
                  origin={o.origin}
                  plan={o.plan}
                  busy={o.busy}
                  copyInstead={o.copyInstead}
                  onCopyInstead={o.setCopyInstead}
                  onApply={o.apply}
                  onStop={o.stop}
                  reading={reading}
                />
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
