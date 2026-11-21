"use client";

import { useId, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatEnds, ROLE_LABEL } from "@/client/format";
import { Button, Icon, InlinePanel, Select, toast } from "@/components/ui";
import { CopyLink } from "@/components/sharing/CopyLink";

export type RequestTarget = {
  id: number;
  name: string;
  targetName: string;
  targetType: "bucket" | "folder" | "file";
  guest?: boolean;
};

export type RequestOutcome = "approved" | "declined";

const DAY = 86400_000;
const LENGTHS = [
  { value: 7, label: "1 week" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 365, label: "1 year" },
];

function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function RequestActions({ request, primary = false, onDone }: { request: RequestTarget; primary?: boolean; onDone: (outcome: RequestOutcome) => void }) {
  const [role, setRole] = useState("viewer");
  const [days, setDays] = useState(30);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<"" | "approve" | "decline">("");
  const [error, setError] = useState<{ action: "approve" | "decline"; text: string } | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const ids = useId();
  const roles = request.targetType === "file" ? ["viewer", "editor"] : ["viewer", "uploader", "editor"];
  const endsAt = now + days * DAY;

  async function approve() {
    setBusy("approve");
    setError(null);
    try {
      const r = await api<{ url: string; emailed: boolean }>(`/access/requests/${request.id}/approve`, { body: { role, endsAt: Date.now() + days * DAY } });
      toast.ok(`${request.name} can now open ${request.targetName}`, { description: r.emailed ? "They got an email." : undefined });
      if (r.emailed) onDone("approved");
      else setInvite(r.url);
    } catch (e) {
      setError({ action: "approve", text: errorText(e) });
    } finally {
      setBusy("");
    }
  }

  async function decline() {
    setBusy("decline");
    setError(null);
    try {
      const r = await api<{ emailed: boolean }>(`/access/requests/${request.id}/decline`, { body: {} });
      toast(`Said no to ${request.name}`, {
        description: r.emailed ? "They got an email." : request.guest ? "They’ll see it next time they look." : "Email isn’t set up, so they won’t hear back.",
      });
      onDone("declined");
    } catch (e) {
      setError({ action: "decline", text: errorText(e) });
    } finally {
      setBusy("");
    }
  }

  if (invite) {
    return (
      <InlinePanel
        tone="ok"
        className="mt-2"
        title="Send them this invite"
        description="Email isn’t set up, so send this link yourself. It sets up their guest account."
        footer={
          <Button size="sm" type="button" onClick={() => onDone("approved")}>
            Done
          </Button>
        }
      >
        <CopyLink url={invite} label="Invite link" />
      </InlinePanel>
    );
  }

  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" variant={primary ? "primary" : "default"} icon="check" loading={busy === "approve"} disabled={!!busy} onClick={() => void approve()}>
          {busy === "approve" ? "Approving" : "Approve"}
        </Button>
        <Button size="sm" type="button" loading={busy === "decline"} disabled={!!busy} onClick={() => void decline()}>
          {busy === "decline" ? "Declining" : "Decline"}
        </Button>
      </div>
      <p className="flex flex-wrap items-center gap-x-1 text-caption font-normal text-muted">
        <span>
          As {ROLE_LABEL[role]} · {lower(formatEnds(endsAt))}
        </span>
        <button
          type="button"
          aria-expanded={changing}
          aria-controls={`${ids}-options`}
          onClick={() => setChanging((c) => !c)}
          className="hit-area rounded-xs bg-transparent px-1 text-caption font-semibold text-link underline underline-offset-2"
        >
          {changing ? "Done" : "Change"}
        </button>
      </p>
      {changing && (
        <div id={`${ids}-options`} className="flex flex-wrap gap-2 motion-safe:animate-rise-in">
          <label className="flex flex-col gap-1 text-caption text-muted">
            Role
            <Select size="sm" value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-caption text-muted">
            Access lasts
            <Select size="sm" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
              {LENGTHS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-small text-bad">
          <Icon name="error" size={16} />
          <span className="min-w-0 flex-1">{error.text}</span>
          <Button size="sm" type="button" variant="ghost" icon="refresh" onClick={() => void (error.action === "approve" ? approve() : decline())}>
            Try again
          </Button>
        </p>
      )}
    </div>
  );
}
