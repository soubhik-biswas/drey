"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatEnds, fromDateInput, toDateInput } from "@/client/format";
import { DEFAULT_FILE_LIMIT, DEFAULT_TOTAL_LIMIT } from "@/client/request-limits";
import { deviceTimeZone, zoneLabel } from "@/client/time-zones";
import { Banner, Button, Chip, Field, Icon, IconButton, Input, ListSkeleton, SectionTitle, Switch, Textarea } from "@/components/ui";
import { CopyLink } from "@/components/sharing/CopyLink";
import { DAY } from "@/components/sharing/text";
import { receivedText, requestEndsPhrase, RequestStatusBadge, type FileRequest } from "./RequestManage";
import { LimitFields, totalProblem } from "./RequestRules";

const PRESETS = [1, 7, 30, 90];

export function RequestForm({
  formId,
  bucketId,
  target,
  targetName,
  onBusy,
}: {
  formId: string;
  bucketId: number;
  target: string;
  targetName: string;
  onBusy: (busy: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [ends, setEnds] = useState(toDateInput(Date.now() + 7 * DAY));
  const [picking, setPicking] = useState(false);
  const [askName, setAskName] = useState(true);
  const [askEmail, setAskEmail] = useState(false);
  const [perPerson, setPerPerson] = useState(false);
  const [more, setMore] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [limit, setLimit] = useState(DEFAULT_FILE_LIMIT);
  const [total, setTotal] = useState(DEFAULT_TOTAL_LIMIT);
  const [error, setError] = useState("");
  const [made, setMade] = useState<FileRequest | null>(null);
  const [existing, setExisting] = useState<FileRequest[] | null>(null);
  const [loadError, setLoadError] = useState("");

  const load = () => {
    setLoadError("");
    return api<{ requests: FileRequest[] }>(`/file-requests?bucket=${bucketId}&target=${encodeURIComponent(target)}`).then(
      (r) => setExisting(r.requests.filter((x) => x.status !== "stopped" && x.status !== "ended")),
      (e) => setLoadError(errorText(e)),
    );
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, target]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMade(null);
    if (totalProblem(limit, total)) return;
    onBusy(true);
    try {
      const r = await api<{ request: FileRequest }>("/file-requests", {
        body: { bucket: bucketId, target, title, message, endsAt: fromDateInput(ends), askName: askName || perPerson, askEmail, perPersonFolder: perPerson, password, maxFileBytes: limit || null, maxTotalBytes: total || null },
      });
      setMade(r.request);
      setTitle("");
      setMessage("");
      setPassword("");
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      onBusy(false);
    }
  }

  const presetOn = (days: number) => ends === toDateInput(Date.now() + days * DAY);
  const custom = picking || !PRESETS.some(presetOn);
  const tz = zoneLabel(deviceTimeZone());

  return (
    <>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-small text-muted">
          Anyone with the link can add files to <span className="font-semibold text-ink">{targetName}</span>. They can&apos;t see what&apos;s already there, or
          what anyone else sent.
        </p>
        <Field label="What are you asking for?" optional hint="The heading people see on the page.">
          <Input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder={`Send your files for “${targetName}”`} />
        </Field>
        <Field label="Note for them" optional>
          <Textarea value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} rows={2} placeholder="Full size if you can. Thank you!" />
        </Field>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-small font-semibold text-ink">Takes files until</legend>
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((days) => (
              <Chip key={days} type="button" selected={!picking && presetOn(days)} onClick={() => (setPicking(false), setEnds(toDateInput(Date.now() + days * DAY)))}>
                {days} day{days === 1 ? "" : "s"}
              </Chip>
            ))}
            <Chip type="button" icon="calendar" selected={custom} onClick={() => setPicking(true)}>
              Pick a date
            </Chip>
          </div>
          {custom && (
            <Field label="End date" labelHidden className="w-[200px] max-sm:w-full">
              <Input type="date" required value={ends} min={toDateInput(Date.now() + DAY)} onChange={(e) => setEnds(e.target.value)} />
            </Field>
          )}
          <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-small text-ink" aria-live="polite">
            <Icon name="clock-end" size={16} className="mt-px shrink-0 text-muted" />
            <span>
              <span className="font-semibold">{ends ? formatEnds(fromDateInput(ends)) : "Pick an end date"}.</span>{" "}
              <span className="text-muted">Times are in {tz}. You can pause, extend or close it any time.</span>
            </span>
          </p>
        </fieldset>

        <div className="flex flex-col rounded-lg border border-line px-4 py-1">
          <Switch
            checked={askName || perPerson}
            disabled={perPerson}
            onCheckedChange={setAskName}
            label="Ask for their name"
            description={perPerson ? "Needed for a folder for each person." : "So you know who sent what."}
          />
          <Switch checked={askEmail} onCheckedChange={setAskEmail} label="Ask for their email" description="So you can write back." />
          <Switch
            checked={perPerson}
            onCheckedChange={setPerPerson}
            label="A folder for each person"
            description={perPerson ? `Files go in “${targetName}/Their name”.` : `Files go straight into “${targetName}”.`}
          />
        </div>

        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-2 p-0 text-small font-semibold text-ink">How much they can send</legend>
          <LimitFields fileLimit={limit} total={total} onFileLimit={setLimit} onTotal={setTotal} />
        </fieldset>

        <div>
          <Button type="button" variant="ghost" size="sm" icon={more ? "chev-d" : "chev-r"} aria-expanded={more} onClick={() => setMore(!more)}>
            More options
          </Button>
        </div>
        {more && (
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-paper p-4 motion-safe:animate-rise-in">
            <Field label="Password" optional hint="People need it to open the page. Tell them yourself.">
              <Input
                type={showPassword ? "text" : "password"}
                icon="key-lock"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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
          </div>
        )}

        {error && <Banner tone="bad">{error}</Banner>}
        {made && (
          <Banner tone="ok" title="Request link made">
            <span className="mb-2 block">Send it to anyone you want files from.</span>
            <CopyLink url={made.url} label="Request link" title={made.title} />
          </Banner>
        )}
      </form>

      <SectionTitle className="mt-6 mb-1">Open requests here</SectionTitle>
      {loadError ? (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : existing === null ? (
        <ListSkeleton rows={1} badge row="py-2.5" label="Loading requests" className="border-t border-line" />
      ) : existing.length ? (
        <ul className="m-0 list-none border-t border-line p-0">
          {existing.map((r) => (
            <li key={r.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-muted">
                <Icon name="inbox-in" size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink ellipsis">{r.title}</p>
                <p className="text-caption font-normal text-muted">
                  {receivedText(r)} · {requestEndsPhrase(r)}
                </p>
              </div>
              <RequestStatusBadge request={r} />
            </li>
          ))}
          <li className="border-t border-line pt-3">
            <Button href="/shares?tab=requests" variant="ghost" size="sm" iconEnd="chev-r">
              Pause, extend or close them on the Sharing page
            </Button>
          </li>
        </ul>
      ) : (
        <p className="border-t border-line pt-3 text-small text-muted">No open requests for this folder yet.</p>
      )}
    </>
  );
}
