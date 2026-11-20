"use client";

import { Button, Dialog, DialogClose, Field, Icon, InlinePanel, Input, cn } from "@/components/ui";
import type { Crumb, Folder } from "./types";
import { nameOfKey, plural } from "./util";

type FormPanelProps = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
};

export function NewFolderPanel({ value, onChange, onSubmit, onCancel, busy, error, where }: FormPanelProps & { where: string }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <InlinePanel
        title="New folder"
        description={`It goes inside ${where}.`}
        icon="folder-plus"
        onClose={onCancel}
        footer={
          <>
            <Button type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" icon="folder-plus" loading={busy}>
              {busy ? "Creating" : "Create folder"}
            </Button>
          </>
        }
      >
        <Field label="Folder name" error={error || undefined}>
          <Input autoFocus data-autofocus="" required value={value} onChange={(e) => onChange(e.target.value)} placeholder="Holiday 2026" />
        </Field>
      </InlinePanel>
    </form>
  );
}

export function RenamePanel({ value, onChange, onSubmit, onCancel, busy, error, current }: FormPanelProps & { current: string }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <InlinePanel
        title={`Rename ${current}`}
        icon="rename"
        onClose={onCancel}
        footer={
          <>
            <Button type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" icon="check" loading={busy}>
              {busy ? "Renaming" : "Rename"}
            </Button>
          </>
        }
      >
        <Field label="New name" error={error || undefined}>
          <Input autoFocus data-autofocus="" required value={value} onChange={(e) => onChange(e.target.value)} />
        </Field>
      </InlinePanel>
    </form>
  );
}

export function DeletePanel({
  keys,
  versioning,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  keys: string[];
  versioning: string | null;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const many = keys.length !== 1;
  const what = many ? plural(keys.length, "item") : nameOfKey(keys[0]);
  const inside = keys.some((k) => k.endsWith("/")) ? " and everything inside" : "";
  return (
    <InlinePanel
      tone="bad"
      icon="trash"
      title={`Delete ${what}${inside}?`}
      description={
        versioning === "Enabled"
          ? "Versioning is on, so the owner can bring them back from Recently deleted."
          : "Versioning is off for this storage, so this can't be undone."
      }
      onClose={onCancel}
      footer={
        <>
          <Button type="button" onClick={onCancel} data-autofocus="">
            Cancel
          </Button>
          <Button type="button" variant="danger" icon="trash" loading={busy} onClick={onConfirm}>
            {busy ? "Deleting" : "Delete"}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="flex items-center gap-2 text-small text-bad">
          <Icon name="error" size={16} />
          {error}
        </p>
      ) : undefined}
    </InlinePanel>
  );
}

export function MoveDialog({
  open,
  keys,
  value,
  onChange,
  onSubmit,
  onCancel,
  busy,
  error,
  crumbs,
  folders,
  rootPrefix,
}: FormPanelProps & { open: boolean; keys: string[]; crumbs: Crumb[]; folders: Folder[]; rootPrefix: string }) {
  const names = keys.map(nameOfKey);
  const description = names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${plural(names.length - 2, "more", "more")}`;
  const picks = [
    ...crumbs.filter((c) => c.accessible && c.prefix.length >= rootPrefix.length).map((c, i) => ({ prefix: c.prefix, label: c.name, depth: i })),
    ...folders.filter((f) => !keys.includes(f.key)).map((f) => ({ prefix: f.key, label: f.name, depth: crumbs.length })),
  ];
  const minDepth = picks.length ? Math.min(...picks.map((p) => p.depth)) : 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onCancel()}
      size="wide"
      title={`Move ${plural(keys.length, "item")}`}
      description={description}
      footer={
        <>
          <DialogClose>Cancel</DialogClose>
          <Button type="submit" form="move-form" variant="primary" icon="move" loading={busy}>
            {busy ? "Moving" : "Move here"}
          </Button>
        </>
      }
    >
      <form
        id="move-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="grid gap-4"
      >
        <Field
          label="Move to folder"
          hint="Your storage can't move files in place, so Drey copies each one, then deletes the original."
          error={error || undefined}
        >
          <Input inputClassName="font-mono" autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Photos/2026/" icon="folder" />
        </Field>
        {picks.length > 0 && (
          <div>
            <p className="text-small font-semibold text-ink">Or pick a nearby folder</p>
            <ul className="mt-2 max-h-[300px] overflow-y-auto rounded-lg border border-line p-1.5">
              {picks.map((p) => {
                const on = value === p.prefix;
                return (
                  <li key={`${p.depth}:${p.prefix}`}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onChange(p.prefix)}
                      style={{ paddingLeft: 10 + (p.depth - minDepth) * 20 }}
                      className={cn(
                        "hit-area flex min-h-10 w-full items-center gap-2 rounded-[8px] pr-2.5 text-left text-body",
                        on ? "bg-selected font-semibold text-link" : "text-ink hover:bg-sunken",
                      )}
                    >
                      <Icon name={on ? "folder-open" : "folder"} size={16} className={on ? "text-link" : "text-muted"} />
                      <span className="min-w-0 flex-1 ellipsis">{p.label}</span>
                      {on && <Icon name="check" size={16} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </form>
    </Dialog>
  );
}
