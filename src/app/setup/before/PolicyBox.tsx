"use client";

import { useState } from "react";
import { iamPolicyText } from "@/lib/iam-policy";
import { Button, Field, Input } from "@/components/ui";

export function PolicyBox() {
  const [storage, setStorage] = useState("");
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const text = iamPolicyText(storage);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      <Field label="Your storage name" hint="Type it here and it is filled into the permissions below.">
        <Input inputClassName="font-mono" value={storage} onChange={(e) => (setStorage(e.target.value), setCopied(null))} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="e.g. biswas-family-drive" />
      </Field>
      <pre tabIndex={0} aria-label="Permissions for Drey" className="max-h-72 overflow-auto rounded-md border border-line bg-sunken p-3 font-mono text-caption text-ink focus-visible:focus-ring">
        {text}
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" icon="copy" onClick={copy}>
          Copy permissions
        </Button>
        <p role="status" className="text-small text-muted">
          {copied === "yes" ? "Copied. Paste it into Amazon." : copied === "no" ? "Couldn't copy. Select the text above and copy it by hand." : ""}
        </p>
      </div>
    </div>
  );
}
