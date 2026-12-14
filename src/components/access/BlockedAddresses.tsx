"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatWhen } from "@/client/format";
import { Banner, Button, CardHeader, Field, Icon, Input, SkeletonRows, cardClass, toast } from "@/components/ui";
import { jumpTo } from "@/client/hash";

export type BlockedAddress = {
  id: number;
  address: string | null;
  fromReport: boolean;
  note: string | null;
  reportId: number | null;
  createdAt: number;
  refused: number;
  lastRefusedAt: number | null;
};

function refusedText(b: BlockedAddress) {
  if (!b.refused) return "Nothing turned away yet";
  const times = b.refused === 1 ? "once" : `${b.refused.toLocaleString("en-GB")} times`;
  return `Turned away ${times}${b.lastRefusedAt ? `, last ${formatWhen(b.lastRefusedAt, { style: "sentence" })}` : ""}`;
}

export function BlockedAddresses({
  blocked,
  error,
  onRetry,
  onChange,
}: {
  blocked: BlockedAddress[] | null;
  error: string;
  onRetry: () => void;
  onChange: (list: BlockedAddress[]) => void;
}) {
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<{ id: number; text: string } | null>(null);
  const section = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const loaded = !!blocked;
  useEffect(() => {
    if (loaded && location.hash === "#blocked") jumpTo(section.current);
  }, [loaded]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError("");
    setAdding(true);
    try {
      const r = await api<{ block: BlockedAddress; blocked: BlockedAddress[] }>("/access/blocked", { body: { address, note } });
      onChange(r.blocked);
      setAddress("");
      setNote("");
      toast.ok(`Blocked ${r.block.address}`, { description: "Visits and reports from there are turned away now." });
    } catch (err) {
      setAddError(errorText(err));
      input.current?.focus();
    } finally {
      setAdding(false);
    }
  };

  const unblock = async (b: BlockedAddress) => {
    setRowError(null);
    setBusy(b.id);
    try {
      const r = await api<{ blocked: BlockedAddress[] }>(`/access/blocked/${b.id}`, { method: "DELETE" });
      onChange(r.blocked);
      toast.ok(b.address ? `Unblocked ${b.address}` : "Unblocked the address");
    } catch (err) {
      setRowError({ id: b.id, text: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section ref={section} id="blocked" aria-labelledby="blocked-title" className={cardClass({ padding: "md", className: "scroll-mt-24" })}>
      <CardHeader
        title={<span id="blocked-title">Blocked addresses</span>}
        description="Nobody at these addresses can open your public links, ask for access through them, send files to your requests or report a link."
      />
      <div className="mt-4">
        {error ? (
          <Banner
            tone="bad"
            action={
              <Button size="sm" type="button" icon="refresh" onClick={onRetry}>
                Try again
              </Button>
            }
          >
            {error}
          </Banner>
        ) : blocked === null ? (
          <SkeletonRows rows={2} label="Loading blocked addresses" />
        ) : blocked.length === 0 ? (
          <p className="flex items-center gap-2 text-small text-muted">
            <Icon name="shield-check" size={16} />
            No addresses are blocked. Block one from a report&apos;s menu, or type it below.
          </p>
        ) : (
          <ul className="m-0 list-none p-0" aria-label="Blocked addresses">
            {blocked.map((b) => (
              <li key={b.id} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0">
                <div className="flex items-center gap-3 max-sm:flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-ink">
                      {b.address ? <span className="font-mono font-medium">{b.address}</span> : <span className="font-medium">The address a report came from</span>}
                    </p>
                    <p className="text-small text-muted" title={formatDateTime(b.createdAt)}>
                      {b.note ? `${b.note} · ` : ""}Blocked {formatWhen(b.createdAt, { style: "sentence" })} · {refusedText(b)}
                    </p>
                  </div>
                  <Button size="sm" type="button" icon="unlock" loading={busy === b.id} onClick={() => void unblock(b)}>
                    Unblock
                  </Button>
                </div>
                {rowError?.id === b.id && (
                  <p role="alert" className="flex items-center gap-2 text-small text-bad">
                    <Icon name="error" size={16} />
                    {rowError.text}
                    <Button size="sm" type="button" variant="ghost" onClick={() => void unblock(b)}>
                      Try again
                    </Button>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <form onSubmit={add} className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-start gap-3">
          <Field
            label="Block an address"
            hint="One address like 203.0.113.7, or a range like 203.0.113.0/24 or 203.0.113.*."
            error={addError || undefined}
            fix={
              addError && address.trim() ? (
                <Button size="sm" type="button" variant="ghost" onClick={() => (setAddress(""), setAddError(""), input.current?.focus())}>
                  Clear it
                </Button>
              ) : undefined
            }
            className="min-w-[220px] flex-1"
          >
            <Input
              ref={input}
              value={address}
              onChange={(e) => (setAddress(e.target.value), addError && setAddError(""))}
              placeholder="203.0.113.7"
              inputClassName="font-mono"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              maxLength={64}
              required
            />
          </Field>
          <Field label="Why" optional className="min-w-[200px] flex-1">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Kept sending reports" />
          </Field>
        </div>
        <div>
          <Button type="submit" icon="shield-check" loading={adding} disabled={!address.trim()}>
            {adding ? "Blocking" : "Block address"}
          </Button>
        </div>
      </form>
    </section>
  );
}
