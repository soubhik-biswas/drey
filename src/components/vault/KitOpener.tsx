"use client";

import { useEffect, useRef, useState } from "react";
import { formatBytes } from "@/client/format";
import { NotVaultFileError, normalizeRecoveryCode, recoverFile, WrongSecretError } from "@/client/vault-crypto";
import { Banner, Button, Card, CardHeader, Field, FileName, InlinePanel, Progress, Textarea, buttonClass, toast } from "@/components/ui";
import { saveBlob } from "./vault-client";
import { jumpTo } from "@/client/hash";

const ANCHOR = "recovery-kit";

type State = { phase: "idle" } | { phase: "working"; done: number } | { phase: "error"; message: string; fix: "code" | "file" | null };

export function KitOpener() {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [code, setCode] = useState("");
  const [state, setState] = useState<State>({ phase: "idle" });
  const picker = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.location.hash !== `#${ANCHOR}`) return;
    setOpen(true);
    jumpTo(root.current);
  }, []);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setState({ phase: "error", message: "Choose the encrypted file first.", fix: "file" });
      return;
    }
    try {
      normalizeRecoveryCode(code);
    } catch (err) {
      setState({ phase: "error", message: (err as Error).message, fix: "code" });
      return;
    }
    setState({ phase: "working", done: 0 });
    try {
      const r = await recoverFile(file, code, { onProgress: (done) => setState({ phase: "working", done }) });
      const name = r.name ?? `${file.name}.decrypted`;
      saveBlob(r.blob, name);
      toast.ok(`Decrypted ${name}`, { description: "It was saved on this device only." });
      setState({ phase: "idle" });
      setFile(null);
      setCode("");
    } catch (err) {
      if (err instanceof NotVaultFileError) setState({ phase: "error", message: err.message, fix: "file" });
      else if (err instanceof WrongSecretError) setState({ phase: "error", message: "That recovery code doesn’t open this file. It may belong to another vault or an older kit.", fix: "code" });
      else setState({ phase: "error", message: (err as Error).message || "Couldn’t decrypt this file.", fix: null });
    }
  };

  const pct = file && state.phase === "working" && file.size ? Math.min(100, Math.round((state.done / file.size) * 100)) : 0;

  if (!open) {
    return (
      <div ref={root} id={ANCHOR} className="mt-6 scroll-mt-24">
        <Card>
          <CardHeader
            level={2}
            title="Open a file with only the recovery kit"
            description="Vault files keep their own lock in your storage, so if Drey’s records are ever lost, the recovery code still opens them."
            actions={
              <Button type="button" size="sm" icon="key-lock" onClick={() => setOpen(true)}>
                Open a file
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div ref={root} id={ANCHOR} className="mt-6 scroll-mt-24">
      <InlinePanel
        title="Open a file with only the recovery kit"
        description="Download the encrypted file from the .drey/vault/ folder in your storage, then choose it here. It’s decrypted on this device and never uploaded."
        icon="key-lock"
        onClose={() => (setOpen(false), setState({ phase: "idle" }))}
      >
        <form onSubmit={run} className="flex max-w-[480px] flex-col gap-4" noValidate>
          <input
            ref={picker}
            type="file"
            hidden
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setState({ phase: "idle" });
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            {file ? <FileName name={file.name} sub={formatBytes(file.size)} className="min-w-0 flex-1" /> : <p className="flex-1 text-small text-muted">No file chosen yet.</p>}
            <button type="button" className={buttonClass({ size: "sm" })} onClick={() => picker.current?.click()}>
              {file ? "Choose another file" : "Choose the encrypted file"}
            </button>
          </div>
          <Field
            label="Recovery code"
            hint="It starts with VLT1. Dashes and spaces don’t matter."
            error={state.phase === "error" && state.fix === "code" ? state.message : undefined}
            fix={
              state.phase === "error" && state.fix === "code" ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => codeRef.current?.select()}>
                  Check the code
                </Button>
              ) : undefined
            }
          >
            <Textarea
              ref={codeRef}
              value={code}
              onChange={(e) => (setCode(e.target.value), state.phase === "error" && setState({ phase: "idle" }))}
              rows={3}
              spellCheck={false}
              autoCapitalize="characters"
              autoComplete="off"
              className="font-mono tracking-[0.04em] uppercase"
            />
          </Field>
          {state.phase === "error" && state.fix !== "code" && (
            <Banner
              tone="bad"
              action={
                state.fix === "file" ? (
                  <Button type="button" size="sm" onClick={() => picker.current?.click()}>
                    Choose another file
                  </Button>
                ) : undefined
              }
            >
              {state.message}
            </Banner>
          )}
          {state.phase === "working" && <Progress value={pct} label="Decrypting progress" />}
          <Button type="submit" icon="unlock" loading={state.phase === "working"} className="self-start max-sm:self-stretch">
            {state.phase === "working" ? `Decrypting · ${pct}%` : "Decrypt and save"}
          </Button>
        </form>
      </InlinePanel>
    </div>
  );
}
