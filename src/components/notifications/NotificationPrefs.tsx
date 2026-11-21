"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Card, CardHeader, Skeleton, Switch, toast } from "@/components/ui";

type Pref = { type: string; label: string; description: string; inApp: boolean };

export function NotificationPrefs() {
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState<{ type: string; inApp: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState("");

  const load = useCallback(() => {
    setLoadError("");
    api<{ preferences: Pref[] }>("/notifications/preferences").then(
      (r) => setPrefs(r.preferences),
      (e) => setLoadError(errorText(e)),
    );
  }, []);
  useEffect(load, [load]);

  async function change(type: string, inApp: boolean) {
    setSaveError(null);
    setSaving(type);
    setPrefs((prev) => prev?.map((p) => (p.type === type ? { ...p, inApp } : p)) ?? prev);
    try {
      const r = await api<{ preferences: Pref[] }>("/notifications/preferences", { method: "PATCH", body: { type, inApp } });
      setPrefs(r.preferences);
      toast.ok(inApp ? "You’ll see these in Drey" : "These won’t show in Drey");
    } catch (e) {
      setPrefs((prev) => prev?.map((p) => (p.type === type ? { ...p, inApp: !inApp } : p)) ?? prev);
      setSaveError({ type, inApp, text: errorText(e) });
    } finally {
      setSaving("");
    }
  }

  return (
    <Card as="section" aria-labelledby="notifications-title" id="notifications" className="scroll-mt-24">
      <CardHeader title={<span id="notifications-title">Notifications</span>} description="Choose what shows under the bell. Changes save straight away." />
      {loadError && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}
      {!prefs && !loadError && (
        <div className="flex flex-col gap-4 py-2" aria-busy="true" aria-label="Loading notification settings">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-64 max-w-full" />
              </div>
              <Skeleton className="h-[22px] w-9 rounded-full" />
            </div>
          ))}
        </div>
      )}
      {prefs && (
        <div>
          <p className="pb-1 text-label tracking-[0.06em] text-muted uppercase">Show in Drey</p>
          {prefs.map((p) => (
            <div key={p.type} className="border-t border-line py-3 first-of-type:border-t-0">
              <Switch
                checked={p.inApp}
                disabled={saving === p.type}
                onCheckedChange={(on) => void change(p.type, on)}
                label={p.label}
                description={p.description}
              />
              {saveError?.type === p.type && (
                <div className="mt-2">
                  <Banner
                    tone="bad"
                    action={
                      <Button size="sm" type="button" icon="refresh" onClick={() => void change(saveError.type, saveError.inApp)}>
                        Try again
                      </Button>
                    }
                  >
                    {saveError.text}
                  </Banner>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
