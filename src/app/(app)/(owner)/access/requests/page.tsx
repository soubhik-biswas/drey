"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref, formatDateTime, formatEnds, formatWhen, ROLE_LABEL, ROLE_TEXT } from "@/client/format";
import { Avatar, Badge, Banner, Button, Card, EmptyState, Field, InlinePanel, PageHeader, Select, SkeletonRows, cn, toast } from "@/components/ui";
import { AccessTabs } from "@/components/access/AccessTabs";
import { CopyLink } from "@/components/sharing/CopyLink";

type Request = {
  id: number;
  bucketName: string;
  target: string;
  targetType: "bucket" | "folder" | "file";
  targetName: string;
  name: string;
  email: string;
  message: string | null;
  status: "open" | "approved" | "declined";
  guest: boolean;
  viaLink: boolean;
  createdAt: number;
  decidedAt: number | null;
};

const DAY = 86400_000;
const LENGTHS = [
  { value: 7, label: "1 week" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 365, label: "1 year" },
];

function hrefOf(r: Request) {
  return r.targetType === "file" ? fileHref(r.bucketName, r.target) : folderHref(r.bucketName, r.target);
}

function Approve({ request, onDone, onCancel }: { request: Request; onDone: (url: string | null) => void; onCancel: () => void }) {
  const [role, setRole] = useState("viewer");
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [base] = useState(() => Date.now());
  const endsAt = base + days * DAY;
  const roles = request.targetType === "file" ? ["viewer", "editor"] : ["viewer", "uploader", "editor"];

  const approve = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ url: string; emailed: boolean }>(`/access/requests/${request.id}/approve`, { body: { role, endsAt: Date.now() + days * DAY } });
      toast.ok(`${request.name} can now open ${request.targetName}`, { description: r.emailed ? "They got an email." : undefined });
      onDone(r.emailed ? null : r.url);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <InlinePanel
      title={`Share ${request.targetName} with ${request.name}`}
      description="Pick what they can do and when it ends. They get an invite the same way as when you share."
      onClose={onCancel}
      className="mt-3"
      footer={
        <>
          <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" type="button" variant="primary" loading={busy} onClick={() => void approve()}>
            {busy ? "Sharing" : "Say yes"}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-4">
        <Field label="Role" hint={ROLE_TEXT[role]}>
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Access lasts" hint={formatEnds(endsAt)} error={error || undefined}>
          <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            {LENGTHS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </InlinePanel>
  );
}

function RequestRow({
  request,
  onChange,
  approving,
  setApproving,
}: {
  request: Request;
  onChange: () => void;
  approving: boolean;
  setApproving: (on: boolean) => void;
}) {
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState<string | null>(null);
  const open = request.status === "open";

  const decline = async () => {
    setDeclining(true);
    setError("");
    try {
      const r = await api<{ emailed: boolean }>(`/access/requests/${request.id}/decline`, { body: {} });
      toast(`Said no to ${request.name}`, { description: r.emailed ? "They got an email." : request.guest ? "They’ll see it next time they look." : "Email isn’t set up, so they won’t hear back." });
      onChange();
    } catch (err) {
      setError(errorText(err));
      setDeclining(false);
    }
  };

  return (
    <Card as="li" padding="md" className={cn(!open && "text-muted")}>
      <div className="flex items-start gap-3 max-sm:flex-wrap">
        <Avatar name={request.name} seed={request.email} size="md" decorative />
        <div className="min-w-0 flex-1">
          <p className="text-body text-ink">
            <span className="font-semibold">{request.name}</span> <span className="text-muted">({request.email})</span> asked for{" "}
            <Link href={hrefOf(request)} className="font-semibold">
              {request.targetName}
            </Link>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-small text-muted">
            <span title={formatDateTime(request.createdAt)}>{formatWhen(request.createdAt)}</span>
            <span className="font-mono text-caption">
              {request.bucketName}/{request.target}
            </span>
            {request.guest ? <Badge>Guest</Badge> : request.viaLink ? <Badge>From a link</Badge> : null}
            {request.status === "approved" && (
              <Badge tone="ok" icon="check">
                Said yes{request.decidedAt ? ` · ${formatWhen(request.decidedAt)}` : ""}
              </Badge>
            )}
            {request.status === "declined" && <Badge tone="trash">Said no{request.decidedAt ? ` · ${formatWhen(request.decidedAt)}` : ""}</Badge>}
          </p>
          {request.message && <p className="mt-2 max-w-[60ch] rounded-md bg-sunken px-3 py-2 text-body text-ink">“{request.message}”</p>}
        </div>
        {open && !approving && (
          <div className="flex shrink-0 gap-2 max-sm:w-full max-sm:justify-end">
            <Button size="sm" type="button" variant="ghost" loading={declining} onClick={() => void decline()}>
              Say no
            </Button>
            <Button size="sm" type="button" icon="check" onClick={() => setApproving(true)}>
              Say yes
            </Button>
          </div>
        )}
      </div>
      {error && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button size="sm" type="button" onClick={() => void decline()}>
              Try again
            </Button>
          }
          onDismiss={() => setError("")}
        >
          {error}
        </Banner>
      )}
      {approving && open && (
        <Approve
          request={request}
          onCancel={() => setApproving(false)}
          onDone={(url) => {
            setApproving(false);
            if (url) setInvite(url);
            else onChange();
          }}
        />
      )}
      {invite && (
        <InlinePanel
          tone="ok"
          className="mt-3"
          title="Send them this invite"
          description="Email isn’t set up, so send this link to them yourself. It sets up their guest account."
          footer={
            <Button size="sm" type="button" onClick={() => (setInvite(null), onChange())}>
              Done
            </Button>
          }
        >
          <CopyLink url={invite} label="Invite link" />
        </InlinePanel>
      )}
    </Card>
  );
}

export default function AccessRequestsPage() {
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [approving, setApproving] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  // A failed load keeps its banner up while the next try runs.
  const load = () =>
    api<{ requests: Request[] }>("/access/requests").then(
      (r) => (setError(""), setRequests(r.requests)),
      (e) => setError(errorText(e)),
    );
  const retry = () => (setRetrying(true), void load().finally(() => setRetrying(false)));
  useEffect(() => {
    void load();
  }, []);
  const changed = () => (setVersion((v) => v + 1), void load());
  const open = requests?.filter((r) => r.status === "open") ?? [];
  const answered = requests?.filter((r) => r.status !== "open") ?? [];

  return (
    <div className="page-form flex flex-col gap-5">
      <PageHeader title="Requests" description="People who asked to see something. Saying yes shares it with the role and end date you pick." />
      <AccessTabs version={version} />
      {error && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" loading={retrying} onClick={retry}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {!requests && !error && <SkeletonRows rows={3} label="Loading requests" />}
      {requests && !open.length && (
        <EmptyState
          pose="sleeping"
          size="compact"
          title="Nobody is waiting"
          description="When someone opens a folder they can’t see, they can ask you here. You also get an email when email is set up."
          drawKey="access-requests-empty"
        />
      )}
      {open.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Waiting for you">
          {open.map((r) => (
            <RequestRow key={r.id} request={r} onChange={changed} approving={approving === r.id} setApproving={(on) => setApproving(on ? r.id : null)} />
          ))}
        </ul>
      )}
      {answered.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-label tracking-[0.06em] text-muted uppercase">Answered in the last 30 days</h2>
          <ul className="flex flex-col gap-3">
            {answered.map((r) => (
              <RequestRow key={r.id} request={r} onChange={changed} approving={false} setApproving={() => {}} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
