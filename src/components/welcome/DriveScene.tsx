"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui";
import { themeOf } from "@/client/welcome/art";
import { createWelcomeStage } from "@/client/welcome/stage";

// The drive half of the welcome screen on its own, for pages that sit beside it.
export function DriveScene() {
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const root = document.documentElement;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const theme = () => themeOf(root, dark.matches);
    const scene = createWelcomeStage(el, { theme: theme(), solo: true });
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
    <div ref={stage} className="wl" data-solo="true" data-mode="desktop" data-active="" data-primary="l" data-rm="false">
      <div className="wl-half wl-l paper-dots" data-w="half-l">
        <canvas className="wl-cv" data-w="cv-l" aria-hidden="true" />
        <div className="wl-copy">
          <p className="wl-head">
            Yours to <span className="marker">keep</span>.
          </p>
        </div>
        <div className="wl-ctl" data-w="ctl-l">
          <button type="button" className="wl-ic" data-w="pause-l" data-paused="false" aria-label="Pause drive animation">
            <span className="wl-ic-in">
              <Icon name="pause" size={16} className="wl-pause" />
              <Icon name="play" size={16} className="wl-play" />
            </span>
          </button>
        </div>
      </div>
      <div hidden data-w="half-r">
        <canvas data-w="cv-r" />
        <div data-w="ctl-r">
          <button type="button" data-w="pause-r" tabIndex={-1} />
          <button type="button" data-w="sort" tabIndex={-1} />
          <button type="button" data-w="replay" tabIndex={-1} />
        </div>
      </div>
    </div>
  );
}
