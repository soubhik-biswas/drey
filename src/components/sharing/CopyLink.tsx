"use client";

import { useEffect, useRef, useState } from "react";
import { copied as copiedMotion, gsap, reducedMotion } from "@/client/motion";
import { buttonClass, IconButton, Input, toast } from "@/components/ui";

const COPY = "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2";
const TICK = "M20 6 9 17l-5-5";

export function CopyLink({ url, label = "Share link", title }: { url: string; label?: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  const [canSend, setCanSend] = useState(false);
  const pathRef = useRef<SVGPathElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCanSend(typeof navigator !== "undefined" && "share" in navigator);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      toast.error("Couldn't copy the link", { description: "Select the link and copy it yourself." });
      return;
    }
    setCopied(true);
    const path = pathRef.current;
    const mark = markRef.current;
    if (path && mark) {
      if (reducedMotion()) gsap.set(path, { attr: { d: TICK } });
      else copiedMotion(path, TICK, mark);
    }
    toast.ok("Link copied");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setCopied(false);
      if (pathRef.current) gsap.set(pathRef.current, { attr: { d: COPY } });
      if (markRef.current) gsap.set(markRef.current, { scaleX: 0 });
    }, 2400);
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Input
          readOnly
          value={url}
          aria-label={label}
          inputClassName="font-mono text-small text-muted"
          onFocus={(e) => e.currentTarget.select()}
        />
        <span ref={markRef} aria-hidden="true" className="pointer-events-none absolute inset-x-3 bottom-1.5 h-[3px] origin-left scale-x-0 rounded-full bg-marker" />
      </div>
      <button type="button" onClick={copy} className={buttonClass({ className: "min-w-[96px]" })}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path ref={pathRef} d={COPY} />
        </svg>
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
      {canSend && (
        <IconButton
          icon="send"
          variant="outline"
          label="Send with another app"
          onClick={() => navigator.share({ title, url }).catch(() => {})}
        />
      )}
    </div>
  );
}
