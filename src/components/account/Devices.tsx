"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, ApiError, errorText } from "@/client/api";
import { formatRelative, formatShortDate } from "@/client/format";
import { removeRows } from "@/client/motion";
import { Badge, Banner, Button, Card, CardHeader, Icon, ListSkeleton, toast, type IconName } from "@/components/ui";

type Session = {
  id: string;
  device: string;
  kind: "desktop" | "phone" | "tablet" | "other";
  ip: string | null;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
  method?: "password" | "passkey" | "email" | "password+code" | "email+code" | null;
};

const METHOD_TEXT: Record<NonNullable<Session["method"]>, string> = {
  password: "with a password",
  passkey: "with a passkey",
  email: "with an email link",
  "password+code": "with a password and a code",
  "email+code": "with an email link and a code",
};

const KIND_ICON: Record<Session["kind"], IconName> = { desktop: "devices", phone: "phone", tablet: "phone", other: "code" };

const devicesText = (n: number) => (n === 1 ? "1 other device" : `${n} other devices`);

function note(s: Session) {
  const active = s.current ? "Active now" : `Active ${formatRelative(s.lastSeenAt)}`;
  const how = s.method ? ` ${METHOD_TEXT[s.method]}` : "";
  return [active, `signed in ${formatShortDate(s.createdAt)}${how}`, s.ip].filter(Boolean).join(" · ");
}

export function Devices() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLSpanElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(() => {
    setLoadError("");
    api<{ sessions: Session[] }>("/me/sessions")
      .then((r) => setSessions(r.sessions))
      .catch((e) => setLoadError(errorText(e)));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  function animateOut(ids: string[], next: Session[]) {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-session]") ?? []);
    const gone = rows.filter((el) => ids.includes(el.dataset.session ?? ""));
    const rest = rows.filter((el) => !ids.includes(el.dataset.session ?? ""));
    const settle = () =>
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
      });
    if (!gone.length) {
      setSessions(next);
      return settle();
    }
    removeRows(gone, rest, () => {
      flushSync(() => setSessions(next));
      settle();
    });
  }

  async function signOut(s: Session) {
    setError(null);
    setBusy(s.id);
    try {
      const r = await api<{ sessions: Session[]; signedOut: boolean }>(`/me/sessions/${encodeURIComponent(s.id)}`, { method: "DELETE", body: {} });
      if (r.signedOut) return window.location.assign("/signin");
      animateOut([s.id], r.sessions);
      toast.ok(`Signed out ${s.device}.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "device_gone") {
        animateOut([s.id], (sessions ?? []).filter((x) => x.id !== s.id));
        toast(`${s.device} was already signed out.`);
      } else setError({ id: s.id, text: errorText(e) });
    } finally {
      setBusy("");
    }
  }

  async function signOutOthers() {
    setError(null);
    setBusy("others");
    try {
      const r = await api<{ count: number; sessions: Session[] }>("/me/sessions/signout-others", { body: {} });
      setConfirming(false);
      const keep = new Set(r.sessions.map((x) => x.id));
      animateOut((sessions ?? []).filter((x) => !keep.has(x.id)).map((x) => x.id), r.sessions);
      toast.ok(r.count ? `Signed out ${devicesText(r.count)}.` : "No other devices were signed in.");
    } catch (e) {
      setError({ id: "others", text: errorText(e) });
    } finally {
      setBusy("");
    }
  }

  const others = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <Card as="section" aria-labelledby="devices-title">
      <CardHeader
        title={
          <span id="devices-title" ref={headingRef} tabIndex={-1} className="outline-none">
            Devices
          </span>
        }
        description="Where you're signed in to Drey right now."
      />

      {loadError && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}

      {!sessions && !loadError && <ListSkeleton rows={2} action mark="size-9 rounded-[9px]" row="py-3" label="Loading your devices" className="border-t border-line" />}

      {sessions && (
        <ul ref={listRef} aria-label="Signed-in devices">
          {sessions.map((s) => (
            <li key={s.id} data-session={s.id} className="border-t border-line py-3">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-sunken text-muted">
                  <Icon name={KIND_ICON[s.kind]} size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="ellipsis font-semibold text-ink" title={s.device}>
                    {s.device}
                  </p>
                  <p className="text-small text-muted">{note(s)}</p>
                </div>
                {s.current ? (
                  <Badge tone="ok">This device</Badge>
                ) : (
                  <Button size="sm" type="button" loading={busy === s.id} disabled={!!busy} onClick={() => signOut(s)}>
                    Sign out<span className="sr-only"> {s.device}</span>
                  </Button>
                )}
              </div>
              {error?.id === s.id && (
                <Banner
                  tone="bad"
                  className="mt-3"
                  action={
                    <Button size="sm" type="button" onClick={() => signOut(s)}>
                      Try again
                    </Button>
                  }
                >
                  {error.text}
                </Banner>
              )}
            </li>
          ))}
        </ul>
      )}

      {sessions && others > 0 && !confirming && (
        <div className="flex border-t border-line pt-3">
          <Button type="button" variant="ghost" onClick={() => setConfirming(true)} disabled={!!busy} className="max-sm:w-full">
            Sign out everywhere else
          </Button>
        </div>
      )}

      {sessions && others > 0 && confirming && (
        <div
          role="group"
          aria-labelledby="signout-others-title"
          className="mt-1 flex flex-col gap-3 rounded-md border border-line bg-paper p-4 motion-safe:animate-rise-in"
        >
          <div>
            <p id="signout-others-title" className="font-semibold text-ink">
              Sign out {devicesText(others)}?
            </p>
            <p className="mt-0.5 text-small text-muted">
              Anyone using {others === 1 ? "it" : "them"} has to sign in again with a password or passkey. This device stays signed in.
            </p>
          </div>
          {error?.id === "others" && <Banner tone="bad">{error.text}</Banner>}
          <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col">
            <Button
              ref={cancelRef}
              type="button"
              variant="ghost"
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
              disabled={busy === "others"}
              className="max-sm:w-full"
            >
              Cancel
            </Button>
            <Button type="button" variant="danger" loading={busy === "others"} onClick={signOutOthers} className="max-sm:w-full">
              {error?.id === "others" ? "Try again" : `Sign out ${devicesText(others)}`}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
