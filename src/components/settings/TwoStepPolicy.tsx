"use client";

import { useEffect, useId, useState } from "react";
import { ApiError, api, errorText } from "@/client/api";
import { formatDay, formatWhen } from "@/client/format";
import { Avatar, Badge, Banner, Button, Card, CardHeader, ConfirmDialog, Icon, RadioGroup, Select, Switch, toast } from "@/components/ui";
import { ChoicesSkeleton } from "./waiting";

type Policy = "off" | "owner" | "editors" | "everyone";
type Person = {
  id: number;
  name: string;
  email: string;
  role: "owner" | "guest";
  enabled: boolean;
  required: boolean;
  deadline: number | null;
  exempt?: boolean;
  passkey?: boolean;
};
type Exempt = { id: number; name: string; email: string; at: number };
type Data = { policy: Policy; graceDays: number; since: number; ownerEnabled: boolean; people: Person[]; remind?: boolean; mail?: boolean; exempt?: Exempt[] };

const OPTIONS: { value: Policy; label: React.ReactNode; description: string }[] = [
  { value: "off", label: "Everyone chooses", description: "Two-step sign-in is up to each person." },
  { value: "owner", label: "Only me", description: "You always use a passkey or a code. Guests choose." },
  {
    value: "editors",
    label: (
      <span className="flex flex-wrap items-center gap-2">
        Me and editors <Badge tone="ok">Recommended</Badge>
      </span>
    ),
    description: "Anyone who can change or delete files.",
  },
  { value: "everyone", label: "Everyone", description: "Guests too. They see a notice until they set it up." },
];

const GRACE = [0, 3, 7, 14, 30];

export function TwoStepPolicy({ timeZone }: { timeZone?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [policy, setPolicy] = useState<Policy>("off");
  const [grace, setGrace] = useState(7);
  const [remind, setRemind] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState<{ text: string; code?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState<Person | null>(null);
  const [more, setMore] = useState(false);
  const moreId = useId();

  const apply = (d: Data) => {
    setData(d);
    setPolicy(d.policy);
    setGrace(d.graceDays);
    setRemind(!!d.remind);
  };
  const load = () => {
    setLoadError("");
    api<Data>("/settings/two-step").then(apply, (e) => setLoadError(errorText(e)));
  };
  useEffect(load, []);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = data?.mail ? { policy, graceDays: grace, remind } : { policy, graceDays: grace };
      apply(await api<Data>("/settings/two-step", { method: "PATCH", body }));
      toast.ok("Two-step policy saved.");
    } catch (e) {
      setError({ text: errorText(e), code: e instanceof ApiError ? e.code : undefined });
    } finally {
      setBusy(false);
    }
  }

  const header = <CardHeader title="Two-step policy" description="Who has to enter a code from an authenticator app after their password." />;

  if (!data)
    return (
      <Card as="section" padding="lg" id="two-step" className="scroll-mt-6">
        {header}
        {loadError ? (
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
        ) : (
          <ChoicesSkeleton label="Loading the two-step policy" />
        )}
      </Card>
    );

  const changed = policy !== data.policy || grace !== data.graceDays || (!!data.mail && remind !== !!data.remind);
  const waiting = data.people.filter((p) => p.required && !p.enabled);
  const guests = data.people.filter((p) => p.role === "guest");
  const tz = { timeZone };

  return (
    <Card as="section" padding="lg" id="two-step" className="scroll-mt-6">
      {header}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex flex-col gap-5"
      >
        <RadioGroup<Policy> label="Who must use a second step" variant="cards" options={OPTIONS} value={policy} onValueChange={setPolicy} name="two-step-policy" />

        {policy !== "off" && !data.ownerEnabled && (
          <Banner tone="warn" action={<Button size="sm" href="/account#two-step">Set it up for me</Button>}>
            Turn on two-step sign-in for your own account first, so you can’t lock yourself out.
          </Banner>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
          <div className="min-w-0 flex-1 basis-56">
            <label htmlFor="two-step-grace" className="font-semibold text-ink">
              Time to set it up
            </label>
            <p className="text-small text-muted">People see a notice until then. After it, they can only reach My account until they turn it on.</p>
          </div>
          <Select id="two-step-grace" value={grace} onChange={(e) => setGrace(Number(e.target.value))}>
            {GRACE.map((d) => (
              <option key={d} value={d}>
                {d === 0 ? "No extra time" : `${d} days`}
              </option>
            ))}
          </Select>
        </div>

        {data.mail && (
          <div className="border-t border-line pt-4">
            <Switch
              label="Remind them by email"
              description={
                policy === "off" || policy === "owner"
                  ? "Only used when guests have to use two-step sign-in."
                  : grace === 0
                    ? "With no extra time there’s nothing to remind them about."
                    : "Drey emails people who still have to set it up, at most every 3 days until their time runs out."
              }
              checked={remind}
              onCheckedChange={setRemind}
            />
          </div>
        )}

        {error && (
          <Banner
            tone="bad"
            action={
              error.code === "owner_two_step_off" ? (
                <Button size="sm" href="/account#two-step">
                  Set it up for me
                </Button>
              ) : (
                <Button size="sm" type="button" onClick={() => void save()}>
                  Try again
                </Button>
              )
            }
          >
            {error.text}
          </Banner>
        )}

        <div className="flex justify-end max-sm:flex-col max-sm:items-stretch">
          <Button type="submit" loading={busy} disabled={!changed || (policy !== "off" && !data.ownerEnabled)}>
            {busy ? "Saving" : "Save"}
          </Button>
        </div>
      </form>

      <div className="mt-6 border-t border-line pt-4">
        <Button variant="ghost" size="sm" type="button" iconEnd="chev-d" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}>
          More options
        </Button>
        {more && (
          <div id={moreId} className="mt-3 motion-safe:animate-rise-in">
            <ExemptOne guests={guests} exempt={data.exempt ?? []} onData={setData} timeZone={timeZone} />
          </div>
        )}
      </div>

      {guests.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="font-semibold text-ink">People</p>
          <p className="text-small text-muted">
            {waiting.length === 0 ? "Everyone who has to use it has set it up." : `${waiting.length} still ${waiting.length === 1 ? "has" : "have"} to set it up.`}
          </p>
          <ul className="mt-3 rounded-md border border-line">
            {guests.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-3 py-2.5 first:border-t-0">
                <Avatar name={p.name || p.email} seed={p.email} size="sm" decorative />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="ellipsis font-medium text-ink">{p.name}</p>
                  <p className="ellipsis text-small text-muted">
                    {p.enabled
                      ? "Two-step sign-in is on"
                      : p.exempt
                        ? "Exempt from the policy"
                        : p.required && p.passkey
                          ? "Passkey sign-ins count. Password sign-ins need a code."
                          : p.required && p.deadline
                            ? p.deadline > Date.now()
                              ? `Has until ${formatWhen(p.deadline, { style: "sentence", ...tz })}`
                              : "Paused until they set it up"
                            : "Not using it"}
                  </p>
                </div>
                {p.enabled ? (
                  <>
                    <Badge tone="ok" icon="check">On</Badge>
                    <Button size="sm" variant="ghost" type="button" onClick={() => setResetting(p)}>
                      Turn off<span className="sr-only"> for {p.name}</span>
                    </Button>
                  </>
                ) : p.exempt ? (
                  <Badge tone="neutral">Exempt</Badge>
                ) : p.required && p.passkey ? (
                  <Badge tone="link" icon="passkey">Passkey</Badge>
                ) : p.required ? (
                  <Badge tone={p.deadline && p.deadline <= Date.now() ? "bad" : "warn"}>{p.deadline && p.deadline <= Date.now() ? "Paused" : "Waiting"}</Badge>
                ) : (
                  <Badge tone="neutral">Off</Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={!!resetting}
        onOpenChange={(open) => !open && setResetting(null)}
        title={`Turn off two-step sign-in for ${resetting?.name ?? ""}?`}
        description="Use this when they’ve lost their phone and their recovery codes. Their password alone signs them in. If your policy covers them, they’re asked to set it up again."
        confirmLabel="Turn off"
        tone="danger"
        onConfirm={async () => {
          if (!resetting) return;
          apply(await api<Data>(`/people/${resetting.id}/two-step/off`, { body: {} }));
          toast.ok(`Two-step sign-in is off for ${resetting.name}.`);
        }}
      />
    </Card>
  );
}

function ExemptOne({ guests, exempt, onData, timeZone }: { guests: Person[]; exempt: Exempt[]; onData: (d: Data) => void; timeZone?: string }) {
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ text: string; retry: () => void } | null>(null);
  const choices = guests.filter((p) => !p.exempt);

  async function run(key: string, call: () => Promise<Data>, ok: string) {
    setBusy(key);
    setError(null);
    try {
      onData(await call());
      toast.ok(ok);
      return true;
    } catch (e) {
      setError({ text: errorText(e), retry: () => void run(key, call, ok) });
      return false;
    } finally {
      setBusy("");
    }
  }

  async function add() {
    const person = choices.find((p) => String(p.id) === pick);
    if (!person) return;
    const done = await run("add", () => api<Data>("/settings/two-step/exempt", { body: { userId: person.id } }), `${person.name} no longer has to use two-step sign-in.`);
    if (done) setPick("");
  }

  const remove = (p: Exempt) =>
    void run(`remove:${p.id}`, () => api<Data>(`/settings/two-step/exempt/${p.id}`, { method: "DELETE", body: {} }), `The policy covers ${p.name} again.`);

  return (
    <section aria-labelledby="exempt-title" className="rounded-md border border-line p-4">
      <h3 id="exempt-title" className="text-body font-semibold text-ink">
        Exempt one person
      </h3>
      <p className="text-small text-muted">They don’t have to use two-step sign-in, whatever the policy says. It lasts until you include them again, and then they get the usual time to set it up.</p>

      {choices.length > 0 ? (
        <form
          className="mt-3 flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Select aria-label="Person to exempt" value={pick} onChange={(e) => setPick(e.target.value)} className="min-w-0 flex-1 basis-56 max-sm:w-full">
            <option value="">Choose a person</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.email})
              </option>
            ))}
          </Select>
          <Button type="submit" disabled={!pick || !!busy} loading={busy === "add"}>
            {busy === "add" ? "Exempting" : "Exempt"}
          </Button>
        </form>
      ) : (
        <p className="mt-3 flex items-center gap-2 text-small text-muted">
          <Icon name="info" size={16} />
          {guests.length === 0 ? "Nobody to exempt yet. People you share with show up here." : "Everyone you share with is exempt already."}
        </p>
      )}

      {error && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button size="sm" type="button" onClick={error.retry}>
              Try again
            </Button>
          }
        >
          {error.text}
        </Banner>
      )}

      {exempt.length > 0 && (
        <ul aria-label="Exempt people" className="mt-3 rounded-md border border-line">
          {exempt.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-3 py-2.5 first:border-t-0">
              <Avatar name={p.name || p.email} seed={p.email} size="sm" decorative />
              <div className="min-w-0 flex-1 basis-40">
                <p className="ellipsis font-medium text-ink">{p.name}</p>
                <p className="ellipsis text-small text-muted">Exempt since {formatDay(p.at, { timeZone })}</p>
              </div>
              <Button size="sm" variant="ghost" type="button" onClick={() => remove(p)} loading={busy === `remove:${p.id}`} disabled={!!busy}>
                Include again<span className="sr-only"> {p.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
