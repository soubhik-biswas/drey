"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/client/api";
import { Button, Dialog, DialogClose, Field, Icon, InlinePanel, Input, cn, iconButtonClass } from "@/components/ui";
import type { Crumb, Folder } from "./types";
import { nameOfKey, plural } from "./util";
import { MassDeleteGuard, useDeleteCheck } from "@/components/cost/MassDeleteGuard";

type FormPanelProps = {
  onSubmit: (value: string) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
};

export function NewFolderPanel({ onSubmit, onCancel, busy, error, where }: FormPanelProps & { where: string }) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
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
          <Input autoFocus data-autofocus="" required value={value} onChange={(e) => setValue(e.target.value)} placeholder="Holiday 2026" />
        </Field>
      </InlinePanel>
    </form>
  );
}

export function RenamePanel({ onSubmit, onCancel, busy, error, current }: FormPanelProps & { current: string }) {
  const [value, setValue] = useState(current);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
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
          <Input autoFocus data-autofocus="" required value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
      </InlinePanel>
    </form>
  );
}

// Matches the most items the server will undo in one go.
const UNDO_LIMIT = 1000;

export function DeletePanel({
  keys,
  bucketId,
  versioning,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  keys: string[];
  bucketId?: number;
  versioning: string | null;
  busy: boolean;
  error: string;
  onConfirm: (confirm?: string) => void;
  onCancel: () => void;
}) {
  const guard = useDeleteCheck(bucketId, keys);
  const { retry } = guard;
  // The server re-measures on delete; refresh the phrase if the counts moved since the panel opened.
  useEffect(() => {
    if (error) retry();
  }, [error, retry]);
  const many = keys.length !== 1;
  const what = many ? plural(keys.length, "item") : nameOfKey(keys[0]);
  const inside = keys.some((k) => k.endsWith("/")) ? " and everything inside" : "";
  return (
    <InlinePanel
      tone="bad"
      icon="trash"
      title={`Delete ${what}${inside}?`}
      description={
        versioning !== "Enabled"
          ? "“Keep deleted files” is off for this storage, so this can't be undone."
          : keys.length > UNDO_LIMIT
            ? "The owner can bring them back from Recently deleted."
            : `You can undo this straight after. Later, the owner can bring ${many ? "them" : "it"} back from Recently deleted.`
      }
      onClose={onCancel}
      footer={
        <>
          <Button type="button" onClick={onCancel} data-autofocus="">
            Cancel
          </Button>
          <Button type="button" variant="danger" icon="trash" loading={busy || guard.loading} disabled={!guard.ready} onClick={() => onConfirm(guard.confirm)}>
            {busy ? "Deleting" : "Delete"}
          </Button>
        </>
      }
    >
      {guard.needsConfirm || guard.error || error ? (
        <div className="flex flex-col gap-3">
          <MassDeleteGuard guard={guard} />
          {error && (
            <p role="alert" className="flex items-center gap-2 text-small text-bad">
              <Icon name="error" size={16} />
              {error}
            </p>
          )}
        </div>
      ) : undefined}
    </InlinePanel>
  );
}

type TreeNode = { prefix: string; name: string };
type Kids = TreeNode[] | "loading" | "error";

const toNodes = (folders: Folder[]): TreeNode[] => folders.map((f) => ({ prefix: f.key, name: f.name }));

const asFolder = (p: string) => {
  const t = p.replace(/^\/+/, "");
  return t === "" || t.endsWith("/") ? t : `${t}/`;
};

const rowButton = "hit-area flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-[8px] px-2.5 text-left text-body";

export function MoveDialog({
  open,
  bucketId,
  mode,
  keys,
  initial,
  onSubmit,
  onCopy,
  onCancel,
  busy,
  error,
  crumbs,
  folders,
  rootPrefix,
  canMove,
}: FormPanelProps & {
  open: boolean;
  mode: "move" | "copy";
  canMove: boolean;
  bucketId: number;
  keys: string[];
  initial: string;
  crumbs: Crumb[];
  folders: Folder[];
  rootPrefix: string;
  onCopy?: (dest: string) => void;
}) {
  const names = keys.map(nameOfKey);
  const description = names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${plural(names.length - 2, "more", "more")}`;
  const top = crumbs.find((c) => c.accessible && c.prefix.length >= rootPrefix.length);
  const root: TreeNode = top ? { prefix: top.prefix, name: top.name } : { prefix: initial, name: crumbs[crumbs.length - 1]?.name ?? "" };

  const [dest, setDest] = useState(initial);
  const [find, setFind] = useState("");
  const [kids, setKids] = useState<Record<string, Kids>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDest(initial);
      setFind("");
      setKids({ [initial]: toNodes(folders) });
      setExpanded(new Set(crumbs.filter((c) => c.prefix.length >= root.prefix.length && initial.startsWith(c.prefix)).map((c) => c.prefix)));
    }
  }

  const loadKids = useCallback(
    (p: string) => {
      setKids((k) => ({ ...k, [p]: "loading" }));
      api<{ folders: Folder[] }>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(p)}`).then(
        (r) => setKids((k) => ({ ...k, [p]: toNodes(r.folders) })),
        () => setKids((k) => ({ ...k, [p]: "error" })),
      );
    },
    [bucketId],
  );

  useEffect(() => {
    if (!open) return;
    for (const p of expanded) if (!(p in kids)) loadKids(p);
  }, [open, expanded, kids, loadKids]);

  const blocked = (p: string) => keys.some((k) => k.endsWith("/") && p.startsWith(k));
  const toggle = (p: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const target = asFolder(dest);
  const pick = (node: TreeNode, sub?: string) => {
    const on = target === node.prefix;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => setDest(node.prefix)}
        className={cn(rowButton, on ? "bg-selected font-semibold text-link" : "text-ink hover:bg-sunken")}
      >
        <Icon name={on ? "folder-open" : "folder"} size={16} className={on ? "text-link" : "text-muted"} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="ellipsis">{node.name}</span>
          {sub && <span className="font-mono text-caption font-normal text-muted ellipsis">{sub}</span>}
        </span>
        {on && <Icon name="check" size={16} />}
      </button>
    );
  };

  const rows: React.ReactNode[] = [];
  const walk = (node: TreeNode, depth: number) => {
    const isOpen = expanded.has(node.prefix);
    rows.push(
      <li key={node.prefix} className="flex items-center gap-1" style={{ paddingLeft: depth * 20 }}>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={`${isOpen ? "Hide" : "Show"} folders in ${node.name}`}
          onClick={() => toggle(node.prefix)}
          className={iconButtonClass({ variant: "ghost", dense: true, className: "shrink-0" })}
        >
          <Icon name={isOpen ? "chev-d" : "chev-r"} size={16} />
        </button>
        {pick(node)}
      </li>,
    );
    if (!isOpen) return;
    const k = kids[node.prefix];
    const indent = { paddingLeft: (depth + 1) * 20 + 36 };
    if (k === undefined || k === "loading") {
      rows.push(
        <li key={`${node.prefix}:loading`} style={indent} className="flex min-h-10 items-center gap-2 text-small text-muted">
          <Icon name="loading" size={16} className="motion-safe:animate-spin" />
          Loading folders
        </li>,
      );
    } else if (k === "error") {
      rows.push(
        <li key={`${node.prefix}:error`} style={indent} className="flex min-h-10 flex-wrap items-center gap-2 text-small text-bad">
          <Icon name="error" size={16} />
          Couldn&apos;t load the folders in {node.name}.
          <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={() => loadKids(node.prefix)}>
            Try again
          </Button>
        </li>,
      );
    } else {
      const shown = k.filter((n) => !blocked(n.prefix));
      if (!shown.length)
        rows.push(
          <li key={`${node.prefix}:none`} style={indent} className="flex min-h-10 items-center text-small text-muted">
            No folders inside
          </li>,
        );
      for (const n of shown) walk(n, depth + 1);
    }
  };
  walk(root, 0);

  const needle = find.trim().toLowerCase();
  const loaded = new Map<string, TreeNode>([[root.prefix, root]]);
  for (const k of Object.values(kids)) if (Array.isArray(k)) for (const n of k) if (!blocked(n.prefix)) loaded.set(n.prefix, n);
  const matches = needle ? [...loaded.values()].filter((n) => n.name.toLowerCase().includes(needle)) : [];
  const inside = blocked(target);
  const same = target === initial || inside;
  const copying = mode === "copy";
  const status = inside
    ? "A folder can't go inside itself. Pick another folder."
    : copying
      ? "Copies stay inside your storage, so nothing passes through this device. If a name is taken, Drey adds “(copy)” to it."
      : same
        ? onCopy
          ? "They're already here. Pick another folder, or copy them here."
          : "They're already here. Pick another folder."
        : "Drey copies each file, then removes the original.";

  const copyButton = onCopy && (
    <Button type="button" variant={copying || !canMove ? "primary" : "default"} icon="copy" disabled={busy || inside} onClick={() => onCopy(target)}>
      Copy here
    </Button>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onCancel()}
      size="wide"
      title={`${copying ? "Copy" : "Move"} ${plural(keys.length, "item")}`}
      description={description}
      footer={
        <>
          <DialogClose>Cancel</DialogClose>
          {!copying && copyButton}
          {canMove && (
            <Button type="button" variant={copying && onCopy ? "default" : "primary"} icon="move" loading={busy} disabled={same} onClick={() => onSubmit(target)}>
              {busy ? "Moving" : "Move here"}
            </Button>
          )}
          {copying && copyButton}
        </>
      }
    >
      <form
        id="move-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (copying && onCopy) {
            if (!inside) onCopy(target);
          } else if (canMove && !same && !busy) onSubmit(target);
        }}
        className="grid gap-3"
      >
        <Field label="Find a folder" labelHidden>
          <Input variant="search" icon="search" placeholder="Find a folder" value={find} onChange={(e) => setFind(e.target.value)} />
        </Field>
        <div className="h-[300px] overflow-y-auto overscroll-contain rounded-lg border border-line p-1.5 max-sm:h-[min(300px,40dvh)]">
          {needle ? (
            matches.length ? (
              <ul aria-label="Folders that match">
                {matches.map((n) => (
                  <li key={n.prefix} className="flex">
                    {pick(n, n.prefix ? `${root.name}/${n.prefix}` : root.name)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2.5 py-3 text-small text-muted">No open folder is called “{find.trim()}”. Open more folders, or type a path below.</p>
            )
          ) : (
            <ul aria-label="Folders">{rows}</ul>
          )}
        </div>
        <details className="group">
          <summary className="hit-area inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-sm text-small font-semibold text-link [&::-webkit-details-marker]:hidden">
            <Icon name="chev-r" size={16} className="transition-transform duration-(--duration-instant) ease-move group-open:rotate-90" />
            Type a path
          </summary>
          <div className="mt-2">
            <Field label="Folder path" hint="From the top of your storage, for example Photos/2026">
              <Input inputClassName="font-mono" value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Photos/2026/" icon="folder" />
            </Field>
          </div>
        </details>
        <p className="text-small text-muted">
          {status}
        </p>
        {error && (
          <p role="alert" className="flex items-center gap-2 text-small text-bad">
            <Icon name="error" size={16} />
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
