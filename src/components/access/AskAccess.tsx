"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatWhen } from "@/client/format";
import { paperPlane } from "@/client/motion-sharing";
import { Banner, Button, Field, Icon, Input, Mascot, Spinner, Textarea } from "@/components/ui";
import { signOut } from "@/components/shell/nav";

type Mine = { status: "open" | "approved" | "declined"; createdAt: number; decidedAt: number | null };

type Props =
  { mode: "guest"; bucketId: number; target: string; targetName: string } | { mode: "link"; linkToken: string; targetName: string; ownerName: string | null };

export function AskAccessForm(props: Props & { compact?: boolean }) {
  const [owner, setOwner] = useState(props.mode === "link" ? props.ownerName : null);
  const [me, setMe] = useState("");
  const [mine, setMine] = useState<Mine | null>(null);
  const [checking, setChecking] = useState(props.mode === "guest");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sentAt, setSentAt] = useState<number | null>(null);
  const plane = useRef<HTMLSpanElement>(null);
  const trail = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (!sentAt || !plane.current) return;
    const tl = paperPlane(plane.current, trail.current);
    return () => {
      tl.progress(1).kill();
    };
  }, [sentAt]);

  const guestKey = props.mode === "guest" ? `${props.bucketId}:${props.target}` : "";
  useEffect(() => {
    if (props.mode !== "guest") return;
    let live = true;
    api<{ ownerName: string | null; email: string; requests: Mine[] }>(
      `/access/requests/mine?bucket=${props.bucketId}&target=${encodeURIComponent(props.target)}`,
    ).then(
      (r) => {
        if (!live) return;
        setOwner(r.ownerName);
        setMe(r.email);
        setMine(r.requests[0] ?? null);
        setChecking(false);
      },
      () => live && setChecking(false),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestKey]);

  const who = owner ?? "The owner";
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSending(true);
    try {
      const body = props.mode === "guest" ? { bucket: props.bucketId, target: props.target, message } : { linkToken: props.linkToken, name, email, message };
      const r = await api<{ createdAt: number; ownerName: string | null }>("/access/requests", { body });
      if (r.ownerName) setOwner(r.ownerName);
      setSentAt(r.createdAt);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  };

  if (checking) return <Spinner size={20} label="Checking for an earlier request" className="mx-auto mt-5 text-muted" />;

  const waiting = sentAt ?? (mine?.status === "open" ? mine.createdAt : null);
  if (waiting) {
    return (
      <div role="status" className="mt-5 flex flex-col items-center gap-1.5 text-center motion-safe:animate-rise-in">
        <span className="relative grid size-10 place-items-center">
          {sentAt && (
            <svg aria-hidden="true" viewBox="0 0 80 40" className="pointer-events-none absolute top-1/2 right-1/2 h-10 w-20 overflow-visible text-line-strong">
              <path ref={trail} d="M8 36Q40-14 78 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0" />
            </svg>
          )}
          <span ref={plane} className="relative grid size-10 place-items-center rounded-full bg-ok-tint text-ok">
            <Icon name="send" size={18} />
          </span>
        </span>
        <p className="text-body-lg font-semibold text-ink">Asked {formatWhen(waiting, { style: "sentence" })}</p>
        <p className="max-w-[40ch] text-body text-muted">
          {who} gets a note and can say yes in one tap.{" "}
          {props.mode === "guest" ? "It shows up under Shared with you once they do." : "If they say yes, you’ll get an invite by email."}
        </p>
      </div>
    );
  }

  return (
    <form className="mt-5 flex flex-col gap-4 text-left" onSubmit={send}>
      {mine?.status === "declined" && (
        <Banner tone="neutral" title={`${who} said no${mine.decidedAt ? ` ${formatWhen(mine.decidedAt, { style: "sentence" })}` : ""}`}>
          You can ask again if something has changed. Say why in the message.
        </Banner>
      )}
      {props.mode === "link" && (
        <>
          <Field label="Your name">
            <Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
          </Field>
          <Field label="Your email" hint="If they say yes, the invite goes here.">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </Field>
        </>
      )}
      <Field label="Message" optional error={error || undefined}>
        <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} placeholder={`Say why you need ${props.targetName}`} />
      </Field>
      <Button type="submit" variant="primary" size="lg" block loading={sending}>
        {sending ? "Asking" : "Ask for access"}
      </Button>
      {props.mode === "guest" && me && (
        <p className="text-center text-small text-muted">
          Signed in as {me} ·{" "}
          <button type="button" className="text-link underline underline-offset-3 hit-area" onClick={() => void signOut()}>
            Switch account
          </button>
        </p>
      )}
    </form>
  );
}

export function AskAccessCard({ bucketId, target, targetName }: { bucketId: number; target: string; targetName: string }) {
  return (
    <div className="mx-auto w-full max-w-[480px] py-6">
      <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">
        <div className="flex flex-col items-center text-center">
          <Mascot pose="locked" size={96} drawKey="ask-access" />
          <h1 className="mt-2 text-h2 text-ink">You need access to {targetName}</h1>
          <p className="mt-1.5 text-body-lg text-muted">Ask the owner. They get a note and can say yes in one tap.</p>
        </div>
        <AskAccessForm mode="guest" bucketId={bucketId} target={target} targetName={targetName} />
      </div>
    </div>
  );
}
