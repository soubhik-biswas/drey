"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { StatePage } from "./StatePage";
import { useClaimPrimary } from "./primary-store";

export function ErrorView({ error, reset, chrome }: { error: Error & { digest?: string }; reset: () => void; chrome?: boolean }) {
  const [copied, setCopied] = useState(false);
  useClaimPrimary(!chrome);
  useEffect(() => {
    console.error(error);
  }, [error]);
  const ref = error.digest;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ref ?? "");
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <StatePage
      chrome={chrome}
      pose="confused"
      title="That didn’t work"
      actions={
        <>
          {chrome && (
            <Button href="/" size="lg">
              Go to your files
            </Button>
          )}
          <Button type="button" variant="primary" size="lg" icon="refresh" onClick={() => reset()}>
            Try again
          </Button>
        </>
      }
      note={
        ref ? (
          <span className="inline-flex flex-wrap items-center justify-center gap-2">
            <span>
              Error reference <span className="font-mono text-ink">{ref}</span>
            </span>
            <Button type="button" variant="ghost" size="sm" icon={copied ? "check" : "copy"} onClick={copy} aria-live="polite">
              {copied ? "Copied" : "Copy reference"}
            </Button>
          </span>
        ) : undefined
      }
    >
      Something went wrong while loading this. Your files are fine. Try again{ref ? ". If it keeps happening, the reference below points to the details in the server log." : "."}
    </StatePage>
  );
}
