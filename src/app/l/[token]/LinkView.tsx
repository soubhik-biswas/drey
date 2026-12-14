"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, ApiError, errorText, LINK_PAUSED_EVENT, setLinkToken } from "@/client/api";
import { linkAddress, linkBase, linkPlace } from "@/client/link-address";
import { formatDateTime, formatDay, formatEnds, formatShortDate, formatWhen, ROLE_TEXT } from "@/client/format";
import { Badge, Button, Field, IconButton, Input, Lockup, Mascot, Spinner, type MascotPose } from "@/components/ui";
import { Browser, type BrowserLinks } from "@/components/Browser";
import { Viewer } from "@/components/Viewer";
import { UploadPanel } from "@/components/UploadPanel";
import { roleOf } from "@/components/sharing/text";
import { AskAccessForm } from "@/components/access/AskAccess";

type Info = {
  state: "ok" | "paused" | "ended" | "stopped" | "unknown";
  dreyName: string;
  ownerName: string | null;
  ownerEmail?: string | null;
  pausedAt?: number;
  bucketId?: number;
  target?: string | null;
  targetName?: string;
  targetType?: string;
  role?: string;
  endsAt?: number;
  needsPassword?: boolean;
  unlocked?: boolean;
  allowDownload?: boolean;
  message?: string | null;
};

function NoteCard({ pose, title, children }: { pose: MascotPose; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="paper-dots min-h-dvh">
      <header className="flex h-[72px] items-center px-8 max-sm:px-4">
        <Lockup height={30} />
      </header>
      <main className="mx-auto max-w-[480px] px-6 pt-12 pb-16 max-sm:px-4 max-sm:pt-6">
        <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">
          <div className="flex flex-col items-center text-center">
            <Mascot pose={pose} size={96} drawKey={`link-${pose}`} />
            <h1 className="mt-2 text-h2 text-ink">{title}</h1>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function LinkView({ token }: { token: string }) {
  const params = useSearchParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const valid = /^[A-Za-z0-9_-]{1,128}$/.test(token);
  const safe = encodeURIComponent(token);

  const load = () => {
    setLinkToken(token);
    return api<Info>(`/links/${safe}`).then(setInfo, (e) => {
      setError(errorText(e));
      setBlocked(e instanceof ApiError && e.code === "address_blocked");
    });
  };

  useEffect(() => {
    if (valid) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    const onPaused = () => void load();
    window.addEventListener(LINK_PAUSED_EVENT, onPaused);
    return () => window.removeEventListener(LINK_PAUSED_EVENT, onPaused);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const base = linkBase(info?.target ?? "", info?.targetType);
  const links: BrowserLinks = useMemo(
    () => ({
      folder: (_b, prefix) => (info?.targetType === "file" ? `/l/${safe}` : linkAddress(safe, base, "in", prefix)),
      file: (_b, key) => linkAddress(safe, base, "file", key),
    }),
    [safe, base, info?.targetType],
  );

  if (!valid) {
    return (
      <NoteCard pose="confused" title="This link doesn't work">
        <p className="mt-2 text-center text-body-lg text-muted">Check that you copied the whole address.</p>
      </NoteCard>
    );
  }
  if (error && !info && blocked) {
    return (
      <NoteCard pose="guarding" title="This link isn't open to you">
        <p className="mt-2 text-center text-body-lg text-muted">{error}</p>
      </NoteCard>
    );
  }
  if (error && !info) {
    return (
      <NoteCard pose="confused" title="Couldn't open this link">
        <p className="mt-2 text-center text-body-lg text-muted">{error}</p>
        <Button variant="primary" size="lg" block icon="refresh" className="mt-5" type="button" onClick={() => (setError(""), void load())}>
          Try again
        </Button>
      </NoteCard>
    );
  }
  if (!info) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner size={24} label="Opening the link" />
      </main>
    );
  }

  const owner = info.ownerName ?? "The owner";

  if (info.state === "paused") {
    return (
      <NoteCard pose="sleeping" title="This link is paused for now">
        <p className="mt-2 text-center text-body-lg text-muted">
          {owner} paused it{info.pausedAt ? ` on ${formatDay(info.pausedAt)}` : ""}. It may come back; you’ll be able to use the same link. You can ask them for access below.
        </p>
        <AskAccessForm mode="link" linkToken={token} targetName={info.targetName ?? "this"} ownerName={info.ownerName} />
        <Button
          variant="ghost"
          block
          icon="refresh"
          className="mt-3"
          type="button"
          loading={checking}
          onClick={() => {
            setError("");
            setChecking(true);
            void load().finally(() => setChecking(false));
          }}
        >
          Check again
        </Button>
        {error && (
          <p role="alert" className="mt-3 text-center text-small text-bad">
            {error}
          </p>
        )}
        <p className="mt-5 text-center text-small text-muted">{info.dreyName}</p>
      </NoteCard>
    );
  }

  if (info.state !== "ok") {
    const unknown = info.state === "unknown";
    const stopped = info.state === "stopped";
    const title = unknown
      ? "This link doesn't work"
      : stopped
        ? "This link has been stopped"
        : info.endsAt
          ? `This link ended on ${formatDay(info.endsAt)}`
          : "This link has ended";
    return (
      <NoteCard pose={unknown ? "confused" : "goodbye"} title={title}>
        <p className="mt-2 text-center text-body-lg text-muted">
          {unknown
            ? "Check that you copied the whole address."
            : `${owner} ${stopped ? "stopped sharing" : "shared"} “${info.targetName}”${info.endsAt && !stopped ? " until then" : ""}. You can ask them for access below.`}
        </p>
        {!unknown && <AskAccessForm mode="link" linkToken={token} targetName={info.targetName ?? "this"} ownerName={info.ownerName} />}
        <p className="mt-5 text-center text-small text-muted">{info.dreyName}</p>
      </NoteCard>
    );
  }

  const endsAt = info.endsAt!;

  if (!info.unlocked) {
    return (
      <NoteCard pose="locked" title="This link has a password">
        <p className="mt-1.5 text-center text-body-lg text-muted">
          {owner} shared <b className="font-semibold text-ink">{info.targetName}</b> with a password. They can tell you what it is.
        </p>
        <p className="mt-2 text-center text-small text-muted">
          {roleOf(info.role)} · {formatEnds(endsAt)}
        </p>
        {info.message && <p className="mt-4 border-l-2 border-line-strong pl-3 text-small text-ink">“{info.message}”</p>}
        <form
          className="mt-5 flex flex-col"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            setUnlocking(true);
            try {
              await api(`/links/${safe}/unlock`, { body: { password } });
              await load();
            } catch (err) {
              setError(errorText(err));
            } finally {
              setUnlocking(false);
            }
          }}
        >
          <Field label="Password" error={error || undefined}>
            <Input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
              autoComplete="off"
              end={
                <IconButton
                  dense
                  variant="ghost"
                  icon={showPassword ? "eye-off" : "eye"}
                  label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                />
              }
            />
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={unlocking} className="mt-4">
            {unlocking ? "Opening" : "Open"}
          </Button>
        </form>
        <p className="mt-4 text-center text-small">
          <Link href={`/l/${token}/report`} className="text-muted underline underline-offset-3">
            Report this link
          </Link>
        </p>
      </NoteCard>
    );
  }

  const f = linkPlace(base, params.get("file"), params.get("f"));
  const p = linkPlace(base, params.get("in"), params.get("p"));
  const target = info.target ?? "";
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface px-8 max-sm:px-4">
        <Lockup height={26} />
        <span className="text-small text-muted ellipsis max-sm:hidden">Shared by {owner}</span>
        <span className="flex-1" />
        <span className="text-caption text-muted" title={formatDateTime(endsAt)}>
          Link ends {formatShortDate(endsAt)}
        </span>
      </header>
      <main className="mx-auto max-w-[1312px] px-16 py-8 max-lg:px-8 max-sm:px-4 max-sm:py-5">
        <div className="mb-5 flex flex-col gap-1.5">
          <p className="text-small text-muted sm:hidden">Shared by {owner}</p>
          <p className="flex flex-wrap items-center gap-2 text-body text-muted">
            <Badge tone="link">{roleOf(info.role)}</Badge>
            {info.allowDownload === false && <Badge icon="eye">View only</Badge>}
            <span>
              {info.allowDownload === false && info.role === "viewer" ? "Sees the files here." : ROLE_TEXT[info.role!]} {formatEnds(endsAt)}.
            </span>
          </p>
          {info.message && <p className="mt-2 max-w-[640px] border-l-2 border-line-strong pl-3 text-body text-ink">“{info.message}”</p>}
        </div>
        {info.targetType === "file" ? (
          <Viewer key={target} bucketId={info.bucketId!} fileKey={target} links={links} />
        ) : f ? (
          <Viewer key={f} bucketId={info.bucketId!} fileKey={f} links={links} />
        ) : (
          <Browser bucketId={info.bucketId!} prefix={p ?? target} links={links} rootPrefix={target} />
        )}
        <UploadPanel bottomBar={false} />
        <div className="mt-10 flex flex-col gap-1.5 border-t border-line pt-5 text-small text-muted">
          <p>
            Comes straight from {info.ownerName ? `${info.ownerName}’s` : "the owner’s"} storage. No account needed. This link stops working{" "}
            {formatWhen(endsAt, { style: "sentence" })}.
          </p>
          {info.allowDownload === false ? (
            <p>Downloads are turned off; you can view files here.</p>
          ) : (
            info.targetType !== "file" && <p>Download all saves each file, full size, into a folder you pick on your computer. Nothing is zipped or resized.</p>
          )}
          <p>
            <Link href={`/l/${token}/report`} className="text-link underline underline-offset-3">
              Report this link
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
