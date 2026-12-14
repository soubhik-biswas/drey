"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { RetryButton } from "@/components/settings/RetryButton";
import { formatRelative, formatWhen } from "@/client/format";
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  EmptyState,
  Fab,
  Field,
  IconButton,
  InlinePanel,
  Input,
  Menu,
  PageHeader,
  Skeleton,
  SkeletonLines,
  LoadingRegion,
  StatusDot,
  Switch,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  type BadgeTone,
} from "@/components/ui";
import { WebhooksSkeleton } from "./loading";

type Delivery = {
  id: number;
  event: string;
  state: "pending" | "ok" | "failed";
  attempts: number;
  nextAt: number | null;
  statusCode: number | null;
  error: string | null;
  durationMs: number | null;
  createdAt: number;
  lastAttemptAt: number | null;
};
type Hook = {
  id: number;
  url: string;
  host: string;
  events: string[];
  enabled: boolean;
  pausedReason: string | null;
  createdAt: number;
  waiting: number;
  failing: number;
  lastDelivery: Delivery | null;
};
type Data = { webhooks: Hook[]; events: string[]; allowPrivate: boolean };

const EVENT_LABEL: Record<string, string> = {
  "file.uploaded": "File added",
  "file.deleted": "File deleted",
  "share.created": "Share created",
  "share.ended": "Share stopped",
  signin: "Someone signs in",
  ping: "Test",
};
const EVENT_HINT: Record<string, string> = {
  "file.uploaded": "An upload finishes, from anyone",
  "file.deleted": "Files or folders move to Recently deleted",
  "share.created": "You invite someone, make a link or share with a group",
  "share.ended": "You stop a share or a link",
  signin: "You or a guest signs in",
};

const COLUMNS = "minmax(0,1fr) 240px 170px 120px";
const PHONE_COLUMNS = "minmax(0,1fr) auto";

const eventsText = (events: string[]) => {
  const words = events.map((e) => EVENT_LABEL[e] ?? e);
  return words.length ? words[0] + (words.length > 1 ? ", " + words.slice(1).join(", ").toLowerCase() : "") : "Nothing";
};

function deliveryBadge(d: Delivery | null, enabled: boolean): { tone: BadgeTone; text: string } {
  if (!d) return { tone: "neutral", text: "No deliveries yet" };
  const when = formatRelative(d.lastAttemptAt ?? d.createdAt);
  if (d.state === "ok") return { tone: "ok", text: `${d.statusCode} · ${when}` };
  if (d.state === "pending") return { tone: "bad", text: enabled ? "Failed · retrying" : "Failed · paused" };
  return { tone: "bad", text: `Failed · ${d.statusCode ?? "no answer"}` };
}

function EventPicker({ value, onChange, events }: { value: string[]; onChange: (v: string[]) => void; events: string[] }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2 text-small font-semibold text-ink">Send when</legend>
      {events.map((e) => (
        <Checkbox
          key={e}
          checked={value.includes(e)}
          onCheckedChange={(on) => onChange(on ? events.filter((x) => x === e || value.includes(x)) : value.filter((x) => x !== e))}
          label={EVENT_LABEL[e] ?? e}
          description={EVENT_HINT[e]}
        />
      ))}
    </fieldset>
  );
}

function SignatureHelp() {
  return (
    <p className="text-small text-muted">
      Every request is a JSON POST. <span className="font-mono text-ink">X-Drey-Signature</span> holds <span className="font-mono">sha256=</span> and the HMAC-SHA256 of{" "}
      <span className="font-mono">timestamp.body</span> made with this secret; the timestamp is in <span className="font-mono text-ink">X-Drey-Timestamp</span>. Reject requests older than five minutes.
    </p>
  );
}

function SecretPanel({ secret, host, onDone }: { secret: string; host: string; onDone: () => void }) {
  return (
    <InlinePanel
      tone="ok"
      title="Copy the signing secret now"
      description={`Drey shows it once. Paste it where ${host} checks incoming requests.`}
      className="mb-4"
      footer={
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-2 max-sm:flex-col">
          <Input readOnly value={secret} inputClassName="font-mono" aria-label="Signing secret" className="min-w-0 flex-1" onFocus={(e) => e.currentTarget.select()} />
          <Button
            type="button"
            icon="copy"
            onClick={() =>
              navigator.clipboard.writeText(secret).then(
                () => toast.ok("Secret copied"),
                () => toast.error("Couldn't copy. Select the text and copy it yourself."),
              )
            }
          >
            Copy
          </Button>
        </div>
        <SignatureHelp />
      </div>
    </InlinePanel>
  );
}

function NewWebhook({ data, onCreated, onCancel }: { data: Data; onCreated: (hook: Hook, secret: string) => void; onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["file.uploaded"]);
  const [error, setError] = useState<{ field: "url" | "events" | "form"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!events.length) return setError({ field: "events", message: "Pick at least one event." });
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ webhook: Hook; secret: string }>("/webhooks", { body: { url, events } });
      onCreated(r.webhook, r.secret);
    } catch (err) {
      const message = errorText(err);
      setError({ field: /address|https?:\/\/|network/i.test(message) ? "url" : "form", message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-4">
      <InlinePanel
        title="New webhook"
        description="Drey posts a signed JSON message to this address each time a chosen event happens."
        icon="webhook"
        onClose={onCancel}
        footer={
          <>
            <Button type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" icon="plus" loading={busy}>
              {busy ? "Adding" : "Add webhook"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <Field
            label="Sends to"
            hint={data.allowPrivate ? "Any address works on this server, including ones inside your own network." : "A public https:// address. Addresses inside your own network are blocked."}
            error={error?.field === "url" ? error.message : undefined}
            fix={
              error?.field === "url" && url && !/^https?:\/\//i.test(url.trim()) ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => (setUrl("https://" + url.trim()), setError(null))}>
                  Add https://
                </Button>
              ) : undefined
            }
          >
            <Input ref={input} type="url" inputMode="url" required inputClassName="font-mono" placeholder="https://hooks.example.com/drey" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <div>
            <EventPicker value={events} onChange={(v) => (setEvents(v), error?.field === "events" && setError(null))} events={data.events} />
            {error?.field === "events" && (
              <p role="alert" className="mt-2 text-small text-bad">
                {error.message}
              </p>
            )}
          </div>
          {error?.field === "form" && <Banner tone="bad">{error.message}</Banner>}
        </div>
      </InlinePanel>
    </form>
  );
}

function DeliveryRow({ d, hookId, onResent }: { d: Delivery; hookId: number; onResent: () => void }) {
  const [busy, setBusy] = useState(false);
  const tone = d.state === "ok" ? "ok" : d.state === "pending" ? "warn" : "bad";
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api<{ delivery: Delivery }>(`/webhooks/${hookId}/deliveries/${d.id}/resend`, { body: {} });
      if (r.delivery.state === "ok") toast.ok(`Sent again · ${r.delivery.statusCode}`);
      else if (r.delivery.attempts === 0) toast("Queued. It goes out when you resume this webhook.");
      else toast.error("Sent again, still failing", { description: r.delivery.error ?? undefined });
      onResent();
    } catch (e) {
      toast.error("Couldn't send it again", { description: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const result = d.statusCode ? String(d.statusCode) : d.attempts ? "No answer" : "Waiting";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2.5 first:border-t-0">
      <StatusDot tone={tone} srLabel={d.state === "ok" ? "Delivered" : d.state === "pending" ? "Retrying" : "Failed"} />
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-baseline gap-x-2 text-small">
          <span className="font-semibold text-ink tnum">{result}</span>
          <span className="text-ink">{EVENT_LABEL[d.event] ?? d.event}</span>
          <span className="text-muted" title={formatWhen(d.createdAt, { relative: false })}>
            {formatWhen(d.lastAttemptAt ?? d.createdAt)}
          </span>
        </p>
        <p className="text-caption font-normal text-muted">
          {[
            d.attempts > 1 ? `${d.attempts} tries` : null,
            d.durationMs !== null ? `${d.durationMs} ms` : null,
            d.error,
            d.nextAt ? `Next try ${formatWhen(d.nextAt, { style: "sentence" })}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      {d.state !== "pending" && (
        <Button type="button" size="sm" variant="ghost" icon="redo" loading={busy} onClick={() => void resend()}>
          Resend
        </Button>
      )}
    </li>
  );
}

function EditWebhook({ hook, data, showLog, onChanged, onDeleted }: { hook: Hook; data: Data; showLog: boolean; onChanged: (h?: Hook) => void; onDeleted: () => void }) {
  const [url, setUrl] = useState(hook.url);
  const [events, setEvents] = useState(hook.events);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const [logError, setLogError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const dirty = url !== hook.url || events.join() !== hook.events.join();

  const loadLog = () =>
    api<{ deliveries: Delivery[] }>(`/webhooks/${hook.id}/deliveries`).then(
      (r) => (setDeliveries(r.deliveries), setLogError("")),
      (e) => setLogError(errorText(e)),
    );
  useEffect(() => {
    void loadLog();
  }, [hook.id, hook.lastDelivery?.id, hook.lastDelivery?.attempts]);
  useEffect(() => {
    if (showLog) log.current?.scrollIntoView({ block: "nearest" });
  }, [showLog]);

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("save", async () => {
      if (!events.length) throw new Error("Pick at least one event.");
      const r = await api<{ webhook: Hook }>(`/webhooks/${hook.id}`, { method: "PATCH", body: { url, events } });
      toast.ok("Webhook saved");
      onChanged(r.webhook);
    });

  const test = () =>
    run("test", async () => {
      const r = await api<{ delivery: Delivery; webhook: Hook }>(`/webhooks/${hook.id}/test`, { body: {} });
      if (r.delivery.state === "ok") toast.ok(`Test delivered · ${r.delivery.statusCode} in ${r.delivery.durationMs} ms`);
      else toast.error("The test didn't arrive", { description: r.delivery.error ?? undefined });
      onChanged(r.webhook);
      void loadLog();
    });

  return (
    <div className="flex flex-col gap-5">
      {secret && <SecretPanel secret={secret} host={hook.host} onDone={() => setSecret(null)} />}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
        <div className="flex flex-col gap-4">
          <Field label="Sends to" error={error && /address|https?:\/\/|network/i.test(error) ? error : undefined}>
            <Input type="url" inputMode="url" inputClassName="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Switch
            checked={hook.enabled}
            label="Sending"
            disabled={busy === "toggle"}
            description={hook.enabled ? "New events go out straight away." : hook.pausedReason === "failing" ? "Paused after a day of failed tries. Turn it on to send what's waiting." : "Paused. New events aren't sent."}
            onCheckedChange={(on) =>
              void run("toggle", async () => {
                const r = await api<{ webhook: Hook }>(`/webhooks/${hook.id}`, { method: "PATCH", body: { enabled: on } });
                toast(on ? "Webhook resumed" : "Webhook paused");
                onChanged(r.webhook);
              })
            }
          />
        </div>
        <EventPicker value={events} onChange={setEvents} events={data.events} />
      </div>

      {error && !/address|https?:\/\/|network/i.test(error) && <Banner tone="bad">{error}</Banner>}

      {confirm ? (
        <InlinePanel
          tone="bad"
          title={`Delete the webhook for ${hook.host}?`}
          description="Drey stops sending to it straight away and its delivery log is removed."
          footer={
            <>
              <Button type="button" onClick={() => setConfirm(false)}>
                Keep it
              </Button>
              <Button
                type="button"
                variant="danger"
                icon="trash"
                loading={busy === "delete"}
                onClick={() =>
                  void run("delete", async () => {
                    await api(`/webhooks/${hook.id}`, { method: "DELETE", body: {} });
                    toast.ok(`Deleted the webhook for ${hook.host}`);
                    onDeleted();
                  })
                }
              >
                {busy === "delete" ? "Deleting" : "Delete"}
              </Button>
            </>
          }
        />
      ) : (
        <div className="flex flex-wrap gap-2 max-sm:flex-col max-sm:items-stretch">
          <Button type="button" size="sm" icon="check" disabled={!dirty} loading={busy === "save"} onClick={() => void save()}>
            {busy === "save" ? "Saving" : "Save changes"}
          </Button>
          <Button type="button" size="sm" icon="send" loading={busy === "test"} onClick={() => void test()}>
            {busy === "test" ? "Sending test" : "Send test delivery"}
          </Button>
          <Button
            type="button"
            size="sm"
            icon="key-lock"
            loading={busy === "secret"}
            onClick={() =>
              void run("secret", async () => {
                setSecret((await api<{ secret: string }>(`/webhooks/${hook.id}/secret`, { body: {} })).secret);
              })
            }
          >
            Make a new secret
          </Button>
          <Button type="button" size="sm" variant="ghost" icon="trash" className="sm:ml-auto" onClick={() => setConfirm(true)}>
            Delete…
          </Button>
        </div>
      )}

      <div ref={log} className="scroll-mt-24">
        <p className="mb-1 text-label tracking-[0.06em] text-muted uppercase">Recent deliveries</p>
        {logError ? (
          <Banner
            tone="bad"
            action={<RetryButton onRetry={loadLog} />}
          >
            {logError}
          </Banner>
        ) : !deliveries ? (
          <LoadingRegion label="Loading deliveries">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 border-t border-line py-2.5 first-of-type:border-t-0">
                <Skeleton className="size-2.5 shrink-0 rounded-full" />
                <SkeletonLines lines={2} offset={i} first="h-3" rest="h-2.5" className="flex-1" />
              </div>
            ))}
          </LoadingRegion>
        ) : deliveries.length ? (
          <ul>
            {deliveries.map((d) => (
              <DeliveryRow key={d.id} d={d} hookId={hook.id} onResent={() => (void loadLog(), onChanged())} />
            ))}
          </ul>
        ) : (
          <p className="py-2 text-small text-muted">Nothing sent yet. Send a test delivery to check the address works.</p>
        )}
      </div>
    </div>
  );
}

export default function WebhooksPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ secret: string; host: string } | null>(null);
  const [open, setOpen] = useState<{ id: number; log: boolean } | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);

  const load = () =>
    api<Data>("/webhooks").then(
      (d) => (setData(d), setError("")),
      (e) => setError(errorText(e)),
    );
  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => clearInterval(t);
  }, []);

  const toggle = async (h: Hook) => {
    if (toggling !== null) return;
    setToggling(h.id);
    try {
      await api(`/webhooks/${h.id}`, { method: "PATCH", body: { enabled: !h.enabled } });
      toast(h.enabled ? `Paused ${h.host}` : `Resumed ${h.host}`);
      await load();
    } catch (e) {
      toast.error("Couldn't change it", { description: errorText(e) });
    } finally {
      setToggling(null);
    }
  };

  const failing = data?.webhooks.filter((h) => h.enabled && h.lastDelivery && h.lastDelivery.state !== "ok") ?? [];
  const paused = data?.webhooks.filter((h) => !h.enabled && h.pausedReason === "failing") ?? [];
  const startNew = () => (setCreating(true), setCreated(null), setOpen(null));

  return (
    <div className="pb-24 md:pb-0">
      <PageHeader
        title="Webhooks"
        description="Tell another service when files arrive, shares change or someone signs in."
        actions={
          !creating && (
            <Button variant="primary" icon="plus" className="max-md:hidden" onClick={startNew}>
              New webhook
            </Button>
          )
        }
      />
      {!creating && data && <Fab icon="plus" label="New webhook" onClick={startNew} />}

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={<RetryButton onRetry={load} />}
        >
          {error}
        </Banner>
      )}

      {created && <SecretPanel secret={created.secret} host={created.host} onDone={() => setCreated(null)} />}

      {creating && data && (
        <NewWebhook
          data={data}
          onCancel={() => setCreating(false)}
          onCreated={(hook, secret) => {
            setCreating(false);
            setCreated({ secret, host: hook.host });
            toast.ok(`Added ${hook.host}`);
            void load();
          }}
        />
      )}

      {failing.map((h) => (
        <Banner
          key={"f" + h.id}
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" onClick={() => setOpen({ id: h.id, log: true })}>
              See deliveries
            </Button>
          }
        >
          {h.host} didn&rsquo;t answer {h.failing} {h.failing === 1 ? "time" : "times"}. We&rsquo;ll keep retrying for 24 hours, then pause it.
        </Banner>
      ))}
      {paused.map((h) => (
        <Banner
          key={"p" + h.id}
          tone="warn"
          className="mb-4"
          action={
            <Button size="sm" icon="play" loading={toggling === h.id} onClick={() => void toggle(h)}>
              Resume
            </Button>
          }
        >
          {h.host} is paused after a day of failed deliveries.{h.waiting ? ` ${h.waiting} waiting to go out when you resume it.` : ""}
        </Banner>
      ))}

      {!data && !error && <WebhooksSkeleton label="Loading webhooks" />}

      {data && data.webhooks.length > 0 && (
        <Table label="Webhooks">
          <TableHeader columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className="tracking-[0.06em] uppercase">
            <TableHead>Sends to</TableHead>
            <TableHead hideOnPhone>When</TableHead>
            <TableHead hideOnPhone>Last delivery</TableHead>
            <TableHead align="end">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableHeader>
          {data.webhooks.map((h) => {
            const badge = deliveryBadge(h.lastDelivery, h.enabled);
            const expanded = open?.id === h.id;
            return (
              <div key={h.id}>
                <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} selected={expanded} className="py-2.5">
                  <TableCell>
                    <span className="flex min-w-0 flex-col">
                      <span className="font-mono text-small font-medium text-ink ellipsis" title={h.url}>
                        {h.url}
                      </span>
                      <span className="mt-1 flex flex-wrap gap-1.5 md:hidden">
                        <Badge tone={badge.tone}>{badge.text}</Badge>
                        {!h.enabled && <Badge tone="warn">Paused</Badge>}
                      </span>
                      <span className="mt-0.5 text-caption font-normal text-muted md:hidden">{eventsText(h.events)}</span>
                    </span>
                  </TableCell>
                  <TableCell hideOnPhone muted className="ellipsis">
                    {eventsText(h.events)}
                  </TableCell>
                  <TableCell hideOnPhone>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={badge.tone}>{badge.text}</Badge>
                      {!h.enabled && <Badge tone="warn">Paused</Badge>}
                    </span>
                  </TableCell>
                  <TableCell align="end">
                    <span className="flex items-center gap-1">
                      <Button size="sm" aria-expanded={expanded} aria-controls={`hook-${h.id}`} onClick={() => setOpen(expanded ? null : { id: h.id, log: false })}>
                        {expanded ? "Close" : "Edit"}
                      </Button>
                      <Menu
                        trigger={<IconButton icon="more" label={`More options for ${h.host}`} dense />}
                        align="end"
                        items={[
                          { label: h.enabled ? "Pause" : "Resume", icon: h.enabled ? "pause" : "play", disabled: toggling !== null, onSelect: () => void toggle(h) },
                          { label: "See deliveries", icon: "list", onSelect: () => setOpen({ id: h.id, log: true }) },
                        ]}
                      />
                    </span>
                  </TableCell>
                </TableRow>
                {expanded && (
                  <div role="row" id={`hook-${h.id}`} className="border-t border-line bg-paper px-4 py-4 motion-safe:animate-rise-in">
                    <div role="cell">
                      <EditWebhook
                        key={h.id}
                        hook={h}
                        data={data}
                        showLog={open.log}
                        onChanged={(next) => (next ? setData({ ...data, webhooks: data.webhooks.map((x) => (x.id === next.id ? next : x)) }) : void load())}
                        onDeleted={() => (setOpen(null), void load())}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Table>
      )}

      {data && !data.webhooks.length && !creating && (
        <EmptyState
          size="compact"
          pose="thinking"
          drawKey="webhooks"
          title="No webhooks yet"
          description="Add an address and Drey will post to it when files arrive, shares change or someone signs in."
        />
      )}

      {data && data.webhooks.length > 0 && (
        <div className="mt-4">
          <SignatureHelp />
        </div>
      )}
    </div>
  );
}
