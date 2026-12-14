"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { Button, Icon, Switch, toast } from "@/components/ui";

type State = { on: boolean; mail: boolean; address: boolean; minutes: number };

export function EmailLinksSwitch() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    try {
      setState(await api<State>("/settings/email-links"));
    } catch (err) {
      setError(errorText(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function change(on: boolean) {
    setBusy(true);
    setError("");
    try {
      setState(await api<State>("/settings/email-links", { method: "PATCH", body: { on } }));
      toast.ok(on ? "Email sign-in links are on." : "Email sign-in links are off.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const description = !state
    ? "A one-time link by email. Easy for guests."
    : !state.mail
      ? "Set up email first, under Email in Settings. Until then nobody sees this option."
      : !state.address
        ? "Set DREY_PUBLIC_URL on the server first, so the link in the email always points here. Until then nobody sees this option."
        : `A one-time link by email that works for ${state.minutes} minutes. Easy for guests.`;

  return (
    <div>
      <Switch label="Email sign-in links" description={description} checked={!!state?.on && state.mail && state.address} disabled={!state || !state.mail || !state.address} busy={busy} onCheckedChange={(on) => void change(on)} />
      {error && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-small text-bad">
          <Icon name="error" size={16} />
          <span className="min-w-0 flex-1">{error}</span>
          <Button size="sm" variant="ghost" type="button" onClick={() => void (state ? change(!state.on) : load())}>
            Try again
          </Button>
        </p>
      )}
    </div>
  );
}
