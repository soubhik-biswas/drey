"use client";

import { useEffect, useState } from "react";
import { Button, Card, CardHeader, Logo, StatusDot, toast } from "@/components/ui";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let captured: InstallPrompt | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    captured = e as InstallPrompt;
  });
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isApple() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

const appleSteps = [
  { title: "Tap Share", note: "At the bottom of Safari" },
  { title: "Tap Add to Home Screen", note: "Scroll down a little if you don’t see it" },
  { title: "Tap Add", note: "Drey appears next to your other apps" },
];

const otherSteps = [
  { title: "Open the browser menu", note: "The ⋮ or ⋯ button next to the address" },
  { title: "Choose Install app", note: "Some browsers call it Add to Home screen" },
  { title: "Confirm", note: "Drey opens in its own window from then on" },
];

export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [apple, setApple] = useState(false);
  const [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setInstalled(isStandalone());
    setApple(isApple());
    setOrigin(location.origin);
    setPrompt(captured);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      captured = e as InstallPrompt;
      setPrompt(captured);
    };
    const onInstalled = () => {
      captured = null;
      setPrompt(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    setBusy(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      captured = null;
      setPrompt(null);
      if (choice.outcome === "accepted") toast.ok("Drey is installing");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(origin);
      toast.ok("Link copied");
    } catch {
      toast.error("Couldn’t copy the link", { description: origin });
    }
  }

  const steps = apple ? appleSteps : otherSteps;

  return (
    <Card as="section" aria-labelledby="install-title">
      <CardHeader title={<span id="install-title">Install the app</span>} description="Install Drey like an app. No app store needed." />
      {installed ? (
        <div className="flex items-center gap-3 border-t border-line pt-3.5">
          <StatusDot tone="ok" label="Drey is installed on this device" />
        </div>
      ) : (
        <>
          <div className="flex items-start gap-4 border-t border-line pt-3.5">
            <div aria-hidden="true" className="hidden h-[100px] w-[150px] shrink-0 rounded-[12px] border border-line bg-paper p-2.5 sm:block">
              <span className="flex gap-1">
                <span className="size-2 rounded-full bg-line-strong" />
                <span className="size-2 rounded-full bg-line-strong" />
              </span>
              <span className="mt-3 flex justify-center">
                <Logo size={40} decorative />
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="text-body text-ink">Drey opens in its own window, and on your phone it shows up when you share files from other apps.</p>
              {prompt ? (
                <Button icon="download" onClick={install} loading={busy} className="self-start max-sm:self-stretch">
                  Install Drey
                </Button>
              ) : (
                <p className="text-small text-muted">Your browser hasn’t offered an install button here. Follow the steps below instead.</p>
              )}
            </div>
          </div>
          {!prompt && (
            <ol className="mt-2">
              {steps.map((s, i) => (
                <li key={s.title} className="flex items-center gap-3 border-t border-line py-3.5 first:border-t-0">
                  <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-[50%_46%_52%_48%] border-2 border-ink font-hand text-[16px] font-bold text-ink">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink">{s.title}</span>
                    <span className="block text-small text-muted">{s.note}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      {origin && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3.5">
          <p className="min-w-0 flex-1 text-small text-muted">
            On your phone, open <span className="font-mono text-ink">{origin}</span>
          </p>
          <Button size="sm" icon="copy" type="button" onClick={copyLink}>
            Copy link
          </Button>
        </div>
      )}
    </Card>
  );
}
