"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Icon, Logo } from "@/components/ui";
import { themeOf } from "@/client/welcome/art";
import { BEFORE_YOU_START } from "@/lib/iam-policy";
import { createWelcomeStage } from "@/client/welcome/stage";

function PauseButton({ which, label }: { which: "l" | "r"; label: string }) {
  return (
    <button type="button" className="wl-ic" data-w={`pause-${which}`} data-paused="false" aria-label={`Pause ${label}`}>
      <span className="wl-ic-in">
        <Icon name="pause" size={16} className="wl-pause" />
        <Icon name="play" size={16} className="wl-play" />
      </span>
    </button>
  );
}

export function WelcomeStage({ onStart }: { onStart: () => void }) {
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const root = document.documentElement;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const theme = () => themeOf(root, dark.matches);
    const scene = createWelcomeStage(el, { theme: theme() });
    const retheme = () => scene.setTheme(theme());
    const watch = new MutationObserver(retheme);
    watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    dark.addEventListener("change", retheme);
    return () => {
      watch.disconnect();
      dark.removeEventListener("change", retheme);
      scene.destroy();
    };
  }, []);

  return (
    <main ref={stage} className="wl" data-mode="desktop" data-active="" data-primary="l" data-rm="false">
      <section className="wl-half wl-l paper-dots" data-w="half-l" aria-labelledby="wl-drive">
        <canvas className="wl-cv" data-w="cv-l" aria-hidden="true" />
        <Logo size={46} draw title="Drey" className="wl-logo" />
        <div className="wl-copy">
          <h1 id="wl-drive" className="wl-head">
            Yours to <span className="marker">keep</span>.
          </h1>
          <button type="button" className="wl-btn" onClick={onStart}>
            Set up Drey
          </button>
          <p className="wl-tiny">
            5 minutes once you have Amazon storage ·{" "}
            <Link href={BEFORE_YOU_START} className="wl-link">
              What to have ready
            </Link>
          </p>
        </div>
        <div className="wl-ctl" data-w="ctl-l">
          <PauseButton which="l" label="drive animation" />
        </div>
      </section>
      <section className="wl-half wl-r" data-w="half-r" aria-labelledby="wl-organise">
        <canvas className="wl-cv" data-w="cv-r" aria-hidden="true" />
        <span className="wl-new">
          <Icon name="sparkle" size={14} className="text-brass" />
          New
        </span>
        <div className="wl-copy">
          <h2 id="wl-organise" className="wl-head">
            Tidy in <span className="marker">seconds</span>.
          </h2>
          <Link href="/organise" className="wl-btn wl-desktop">
            <Icon name="wand" size={18} />
            Try Smart Organise
          </Link>
          <Link href="/organise?demo=1" className="wl-btn wl-phone">
            <Icon name="wand" size={18} />
            Try with sample photos
          </Link>
          <p className="wl-tiny">No account · nothing uploaded</p>
        </div>
        <div className="wl-ctl" data-w="ctl-r">
          <button type="button" className="wl-chip wl-sort" data-w="sort">
            <span className="wl-chip-in">
              <Icon name="wand" size={16} />
              Sort
            </span>
          </button>
          <button type="button" className="wl-chip" data-w="replay" aria-label="Replay">
            <span className="wl-chip-in">
              <Icon name="refresh" size={16} />
              <span className="wl-label">Replay</span>
            </span>
          </button>
          <PauseButton which="r" label="Smart Organise animation" />
        </div>
      </section>
    </main>
  );
}
