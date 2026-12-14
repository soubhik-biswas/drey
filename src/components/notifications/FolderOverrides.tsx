"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { folderHref } from "@/client/format";
import { Banner, Button, Field, Icon, IconButton, Input, LoadingRegion, Segmented, Select, Skeleton, toast } from "@/components/ui";
import { jumpTo } from "@/client/hash";

type Mode = "mute" | "always";
type Rule = { id: number; bucketId: number; bucketName: string; prefix: string; mode: Mode; createdAt: number; found: boolean };
type Storage = { id: number; name: string };
type RowError = { id: number; text: string; retry: () => void };

const MODES = [
  { value: "mute" as const, label: "Mute", icon: "bell-off" as const },
  { value: "always" as const, label: "Always show", icon: "bell" as const },
];

const placeOf = (r: Pick<Rule, "bucketName" | "prefix">) => (r.prefix ? `${r.bucketName}/${r.prefix.replace(/\/$/, "")}` : r.bucketName);
const shortName = (r: Pick<Rule, "bucketName" | "prefix">) => (r.prefix ? r.prefix.replace(/\/$/, "").split("/").pop()! : r.bucketName);

function savedMessage(r: Pick<Rule, "bucketName" | "prefix">, mode: Mode) {
  return mode === "mute" ? `${shortName(r)} is muted` : `You’ll always see updates about ${shortName(r)}`;
}

export function FolderOverrides({ onClose }: { onClose: () => void }) {
  const ids = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [storage, setStorage] = useState<Storage[]>([]);
  const [loadError, setLoadError] = useState("");
  const [bucket, setBucket] = useState("");
  const [folder, setFolder] = useState("");
  const [mode, setMode] = useState<Mode>("mute");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<RowError | null>(null);

  const load = useCallback(() => {
    setLoadError("");
    Promise.all([api<{ folders: Rule[] }>("/notifications/folders"), api<{ buckets: Storage[] }>("/buckets")]).then(
      ([f, b]) => {
        setRules(f.folders);
        setStorage(b.buckets.map((s) => ({ id: s.id, name: s.name })));
        setBucket((cur) => cur || (b.buckets[0] ? String(b.buckets[0].id) : ""));
      },
      (e) => setLoadError(errorText(e)),
    );
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (location.hash === "#notification-folders") jumpTo(heading.current);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!bucket) return;
    setAdding(true);
    setAddError("");
    try {
      const r = await api<{ id: number; folders: Rule[] }>("/notifications/folders", { body: { bucket: Number(bucket), folder, mode } });
      setRules(r.folders);
      setFolder("");
      const made = r.folders.find((x) => x.id === r.id);
      toast.ok(made ? savedMessage(made, mode) : "Saved");
    } catch (err) {
      setAddError(errorText(err));
    } finally {
      setAdding(false);
    }
  }

  async function change(rule: Rule, next: Mode) {
    setRowError(null);
    setBusy(rule.id);
    setRules((cur) => cur?.map((x) => (x.id === rule.id ? { ...x, mode: next } : x)) ?? cur);
    try {
      const r = await api<{ folders: Rule[] }>(`/notifications/folders/${rule.id}`, { method: "PATCH", body: { mode: next } });
      setRules(r.folders);
      toast.ok(savedMessage(rule, next));
    } catch (err) {
      setRules((cur) => cur?.map((x) => (x.id === rule.id ? { ...x, mode: rule.mode } : x)) ?? cur);
      setRowError({ id: rule.id, text: errorText(err), retry: () => void change(rule, next) });
    } finally {
      setBusy(null);
    }
  }

  async function restore(rule: Rule) {
    try {
      const r = await api<{ folders: Rule[] }>("/notifications/folders", { body: { bucket: rule.bucketId, folder: rule.prefix, mode: rule.mode } });
      setRules(r.folders);
    } catch (err) {
      toast.error("Couldn’t bring the setting back", { description: errorText(err), action: { label: "Try again", onClick: () => void restore(rule) } });
    }
  }

  async function remove(rule: Rule) {
    setRowError(null);
    setBusy(rule.id);
    try {
      const r = await api<{ folders: Rule[] }>(`/notifications/folders/${rule.id}`, { method: "DELETE" });
      setRules(r.folders);
      toast.undo(`${shortName(rule)} follows your usual settings again`, () => void restore(rule));
    } catch (err) {
      setRowError({ id: rule.id, text: errorText(err), retry: () => void remove(rule) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="notification-folders" aria-labelledby={`${ids}-title`} className="mt-4 scroll-mt-24 border-t border-line pt-4 motion-safe:animate-rise-in">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 ref={heading} id={`${ids}-title`} className="scroll-mt-24 text-h3 text-ink">
            Folder settings
          </h3>
          <p className="mt-0.5 text-small text-muted">
            Mute a busy folder, or make sure you always hear about one, even for kinds you’ve turned off above. The closest folder wins. Urgent ones, like storage
            problems and big deletions, still come through.
          </p>
        </div>
        <IconButton icon="close" label="Hide folder settings" variant="ghost" onClick={onClose} />
      </div>

      {loadError && (
        <Banner
          tone="bad"
          className="mt-3"
          title="Couldn’t load folder settings"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}

      {!rules && !loadError && (
        <LoadingRegion label="Loading folder settings" className="mt-3 flex flex-col gap-3">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-5 rounded-xs" />
              <Skeleton className="h-3.5 w-56 max-w-full" />
              <Skeleton className="ml-auto h-9 w-40 rounded-md" />
            </div>
          ))}
        </LoadingRegion>
      )}

      {rules && (
        <>
          {rules.length === 0 ? (
            <p className="mt-3 rounded-md bg-sunken px-4 py-3 text-small text-muted">No folder has its own setting yet. Every folder follows the switches above.</p>
          ) : (
            <ul className="mt-3" aria-label="Folders with their own setting">
              {rules.map((r) => (
                <li key={r.id} className="border-t border-line py-3 first:border-t-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Icon name={r.mode === "mute" ? "bell-off" : "bell"} size={18} className="shrink-0 text-muted" />
                    <div className="min-w-0 flex-1 basis-48">
                      <Link href={folderHref(r.bucketName, r.prefix)} className="block font-mono text-small break-all text-ink no-underline hover:underline">
                        {placeOf(r)}
                      </Link>
                      <span className="block text-caption font-normal text-muted">
                        {r.prefix ? "This folder and everything in it" : "Everything in this storage"}
                        {!r.found && " · nothing here yet"}
                      </span>
                    </div>
                    <Segmented<Mode> aria-label={`Setting for ${placeOf(r)}`} value={r.mode} onValueChange={(v) => v !== r.mode && busy === null && void change(r, v)} options={MODES} />
                    <IconButton icon="trash" label={`Remove the setting for ${placeOf(r)}`} variant="ghost" loading={busy === r.id} onClick={() => void remove(r)} />
                  </div>
                  {rowError?.id === r.id && (
                    <Banner
                      tone="bad"
                      className="mt-2"
                      action={
                        <Button size="sm" type="button" icon="refresh" onClick={rowError.retry}>
                          Try again
                        </Button>
                      }
                    >
                      {rowError.text}
                    </Banner>
                  )}
                </li>
              ))}
            </ul>
          )}

          {storage.length === 0 ? (
            <p className="mt-3 text-small text-muted">Connect storage first, then you can pick a folder here.</p>
          ) : (
            <form onSubmit={add} className="mt-4 grid gap-3 rounded-lg border border-line p-4 max-sm:p-3 sm:grid-cols-2">
              {storage.length > 1 && (
                <Field label="Storage">
                  <Select block value={bucket} onChange={(e) => setBucket(e.target.value)}>
                    {storage.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field
                label="Folder"
                optional
                hint="A folder path, like Family/Wedding. Leave it empty for the whole storage."
                error={addError}
                fix={
                  addError ? (
                    <Button size="sm" type="button" variant="ghost" onClick={() => (setFolder(""), setAddError(""))}>
                      Clear the path
                    </Button>
                  ) : undefined
                }
                className={storage.length > 1 ? undefined : "sm:col-span-2"}
              >
                <Input
                  icon="folder"
                  value={folder}
                  onChange={(e) => (setFolder(e.target.value), addError && setAddError(""))}
                  inputClassName="font-mono"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  maxLength={1024}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <Segmented<Mode> aria-label="Setting for the new folder" value={mode} onValueChange={setMode} options={MODES} />
                <Button type="submit" icon="plus" loading={adding} className="max-sm:w-full sm:ml-auto">
                  {adding ? "Adding" : "Add folder"}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
