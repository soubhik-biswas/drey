"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Field, Icon, Input, Lockup, RadioGroup, Textarea } from "@/components/ui";

type Reason = "private" | "harmful" | "other";

const REASONS: { value: Reason; label: string; description: string }[] = [
  { value: "private", label: "It has my private photos", description: "Shared without my say-so" },
  { value: "harmful", label: "It’s harmful or illegal", description: "Abuse, violence, scams" },
  { value: "other", label: "Something else", description: "Tell the owner below" },
];

export function ReportForm({ token }: { token: string }) {
  const [reason, setReason] = useState<Reason | "">("");
  const [details, setDetails] = useState("");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) return setError("Pick what’s wrong.");
    if (reason === "other" && !details.trim()) return setError("Tell the owner what’s wrong in a few words.");
    setError("");
    setSending(true);
    try {
      const r = await api<{ ownerName: string | null }>(`/links/${token}/report`, { body: { reason, details, email } });
      setSent(r.ownerName ?? "The owner");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="paper-dots min-h-dvh">
      <header className="flex h-[72px] items-center px-8 pt-safe max-sm:px-4">
        <Lockup height={30} />
      </header>
      <main className="mx-auto max-w-[520px] px-6 pt-12 pb-16 max-sm:px-4 max-sm:pt-6">
        <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">
          {sent ? (
            <div role="status" className="flex flex-col items-center gap-2 text-center">
              <span className="grid size-12 place-items-center rounded-full bg-ok-tint text-ok">
                <Icon name="ok" size={22} />
              </span>
              <h1 className="text-h2 text-ink">Thanks for telling us</h1>
              <p className="text-body-lg text-muted">{sent} will see your report and can pause or end the link straight away.</p>
              <Button href={`/l/${token}`} className="mt-3">
                Back to the link
              </Button>
            </div>
          ) : (
            <form onSubmit={send} className="flex flex-col gap-5" noValidate>
              <div>
                <h1 className="text-h2 text-ink">Report this link</h1>
                <p className="mt-1.5 text-body-lg text-muted">Tell the owner of this Drey what’s wrong. Reports go to them, not to us.</p>
              </div>
              <RadioGroup<Reason | "">
                label="What’s wrong?"
                options={REASONS}
                value={reason}
                onValueChange={(v) => (setReason(v), setError(""))}
                name="reason"
              />
              <Field label="Anything to add?" optional={reason !== "other"}>
                <Textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} />
              </Field>
              <Field label="Your email" optional hint="Only if you want the owner to be able to reply.">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </Field>
              {error && <Banner tone="bad">{error}</Banner>}
              <Button type="submit" variant="primary" size="lg" block loading={sending}>
                {sending ? "Sending" : "Send report"}
              </Button>
              <p className="text-center text-small">
                <a href={`/l/${token}`} className="text-muted underline underline-offset-3">
                  Back to the link
                </a>
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
