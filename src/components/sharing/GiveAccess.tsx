"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { fromDateInput, ROLE_LABEL, ROLE_TEXT, toDateInput } from "@/client/format";
import { Banner, Button, Field, InlinePanel, Select, toast } from "@/components/ui";
import { coveredBy, coverPhrase, roleRank, type AccessItem } from "./access-tree";
import { EndsPresets, StorageField, useBuckets } from "./AccessFields";
import { FolderChoice } from "./FolderChoice";
import { folderName } from "./folder-choice";
import { DAY } from "./text";

export function GiveAccess({ email, who, access, onDone }: { email: string; who: string; access: AccessItem[]; onDone: () => void }) {
  const storage = useBuckets();
  const [picked, setPicked] = useState<number | null>(null);
  const [choice, setChoice] = useState<string | null>("");
  const [role, setRole] = useState("viewer");
  const [ends, setEnds] = useState(toDateInput(Date.now() + 30 * DAY));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const bucket = picked ?? storage.buckets?.[0]?.id ?? null;
  const storageName = storage.buckets?.find((b) => b.id === bucket)?.name ?? "";
  const cover = bucket && choice !== null && ends ? coveredBy(access, bucket, choice) : null;
  // Sharing the same place again would rewrite their own share there, which could lower its role or end it sooner.
  const own = choice !== null && access.find((a) => !a.via && a.bucketId === bucket && a.target === choice && a.status !== "ended" && a.status !== "stopped");
  const adds = !cover || roleRank(cover.role) < roleRank(role) || cover.endsAt < fromDateInput(ends);

  if (!open)
    return (
      <Button type="button" icon="plus" className="self-start" onClick={() => setOpen(true)}>
        Give access to more
      </Button>
    );

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!bucket || choice === null) return;
        setBusy(true);
        setError("");
        try {
          const r = await api<{ emailed: boolean }>("/shares", { body: { kind: "user", email, bucket, target: choice, role, endsAt: fromDateInput(ends) } });
          toast.ok(`${who} can open ${folderName(choice, storageName)}`, { description: r.emailed ? "They got an email about it." : undefined });
          setChoice("");
          setOpen(false);
          onDone();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <InlinePanel
        title="Give access to more"
        description="Pick a folder, a role and how long."
        icon="share"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => (setOpen(false), setError(""))}>
              Cancel
            </Button>
            <Button type="submit" variant={adds ? "primary" : "default"} icon="share" loading={busy} disabled={!bucket || choice === null || !ends || !!own}>
              {busy ? "Giving access" : adds ? "Give access" : "Give access anyway"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
            <StorageField {...storage} value={bucket} onChange={(id) => (setPicked(id), setChoice(""), setError(""))} />
            <FolderChoice key={bucket ?? 0} bucketId={bucket} storageName={storageName} value={choice} onChange={(c) => (setChoice(c), setError(""))} />
          </div>
          <Field label="Role" hint={ROLE_TEXT[role]} className="sm:max-w-60">
            <Select block value={role} onChange={(e) => setRole(e.target.value)}>
              {Object.keys(ROLE_TEXT).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
          <EndsPresets ends={ends} onChange={setEnds} />
          {own ? (
            <Banner tone="info" title="Already shared here">
              {who} already has their own access to {folderName(choice ?? "", storageName)}. Change its role or end date in the list above.
            </Banner>
          ) : (
            cover &&
            !adds &&
            choice !== null && (
              <Banner tone="warn" title="Already covered">
                {who} already has {coverPhrase(cover, choice)}, for at least as long, so this adds nothing.
              </Banner>
            )
          )}
          {error && <Banner tone="bad">{error}</Banner>}
        </div>
      </InlinePanel>
    </form>
  );
}
