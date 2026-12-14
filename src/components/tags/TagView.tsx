"use client";

import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Field, IconButton, InlinePanel, Input, Menu, cn, toast } from "@/components/ui";
import { MatchList, type MatchItem } from "./MatchList";
import { countLabel } from "./SmartFolderEditor";
import { TAG_COLOUR_NAME, TAG_SWATCH, TagDot, type TagInfo } from "./TagParts";

type Mode = null | "rename" | "colour" | "delete";

export function TagView({
  tag,
  tags,
  canManage,
  showStorage,
  onChanged,
  onDeleted,
}: {
  tag: TagInfo;
  tags: TagInfo[];
  canManage: boolean;
  showStorage: boolean;
  onChanged: (t: TagInfo) => void;
  onDeleted: (id: number) => void;
}) {
  const [result, setResult] = useState<{ items: MatchItem[]; total: number; bytes: number } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<Mode>(null);
  const [name, setName] = useState(tag.name);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  useEffect(() => {
    let live = true;
    setResult(null);
    setError("");
    api<{ items: MatchItem[]; total: number; bytes: number }>(`/tags/${tag.id}/files`).then(
      (r) => live && setResult(r),
      (err) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [tag.id, attempt]);

  useEffect(() => {
    setMode(null);
    setName(tag.name);
    setActionError("");
  }, [tag.id, tag.name]);

  const open = (m: Mode) => {
    setActionError("");
    setName(tag.name);
    setMode(m);
  };

  const update = async (body: { name?: string; colour?: string }) => {
    setBusy(true);
    setActionError("");
    try {
      const r = await api<{ tag: TagInfo }>(`/tags/${tag.id}`, { method: "PATCH", body });
      onChanged(r.tag);
      setMode(null);
      toast.ok(body.name ? `Renamed to “${r.tag.name}”` : "Colour changed");
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const destroy = async () => {
    setBusy(true);
    setActionError("");
    try {
      await api(`/tags/${tag.id}`, { method: "DELETE" });
      toast.ok(`Deleted the tag “${tag.name}”`);
      onDeleted(tag.id);
    } catch (err) {
      setActionError(errorText(err));
      setBusy(false);
    }
  };

  const errorBanner = actionError && (
    <Banner tone="bad" className="mt-3">
      {actionError}
    </Banner>
  );

  return (
    <div>
      <div className="flex items-center gap-3">
        <TagDot colour={tag.colour} className="size-3.5" />
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 break-words text-ink">{tag.name}</h2>
          <p className="text-small text-muted">
            {result ? countLabel(result.total, result.bytes) : error ? "Couldn’t count the files" : "Counting files…"}
            {showStorage && ` · ${tag.bucketName}`}
          </p>
        </div>
        {canManage && (
          <Menu
            align="end"
            trigger={<IconButton icon="more" label={`More options for ${tag.name}`} variant="ghost" />}
            items={[
              { label: "Rename", icon: "rename", onSelect: () => open("rename") },
              { label: "Change colour", icon: "palette", onSelect: () => open("colour") },
              "separator",
              { label: "Delete tag", icon: "trash", danger: true, onSelect: () => open("delete") },
            ]}
          />
        )}
      </div>

      {mode === "rename" && (
        <InlinePanel
          className="mt-4"
          title="Rename tag"
          onClose={() => setMode(null)}
          footer={
            <>
              <Button type="button" onClick={() => setMode(null)}>
                Cancel
              </Button>
              <Button type="submit" form="rename-tag" variant="primary" loading={busy} disabled={!name.trim() || name.trim() === tag.name}>
                Rename
              </Button>
            </>
          }
        >
          <form
            id="rename-tag"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && name.trim() !== tag.name) void update({ name: name.trim() });
            }}
          >
            <Field label="Name" error={actionError}>
              <Input autoFocus value={name} maxLength={40} onChange={(e) => (setName(e.target.value), setActionError(""))} />
            </Field>
          </form>
        </InlinePanel>
      )}

      {mode === "colour" && (
        <InlinePanel className="mt-4" title="Tag colour" onClose={() => setMode(null)}>
          <div role="radiogroup" aria-label="Tag colour" className="flex flex-wrap gap-2">
            {Object.keys(TAG_SWATCH).map((c) => {
              const on = c === tag.colour;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={busy}
                  onClick={() => !on && update({ colour: c })}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-md border bg-surface px-3 text-small font-medium text-ink hover:bg-sunken disabled:opacity-60",
                    on ? "border-link bg-selected" : "border-line-strong",
                  )}
                >
                  <TagDot colour={c} className="size-3.5" />
                  {TAG_COLOUR_NAME[c]}
                </button>
              );
            })}
          </div>
          {errorBanner}
        </InlinePanel>
      )}

      {mode === "delete" && (
        <InlinePanel
          className="mt-4"
          tone="warn"
          title={`Delete the tag “${tag.name}”?`}
          description={`It comes off ${result ? countLabel(result.total, result.bytes).split(" · ")[0] : "every file that has it"}. The files themselves stay where they are.`}
          onClose={() => setMode(null)}
          footer={
            <>
              <Button type="button" onClick={() => setMode(null)}>
                Keep it
              </Button>
              <Button type="button" variant="danger" loading={busy} onClick={destroy}>
                Delete tag
              </Button>
            </>
          }
        >
          {errorBanner}
        </InlinePanel>
      )}

      <div className="mt-4">
        {error ? (
          <Banner
            tone="bad"
            action={
              <Button type="button" size="sm" onClick={() => setAttempt((a) => a + 1)}>
                Try again
              </Button>
            }
          >
            {error}
          </Banner>
        ) : (
          <MatchList result={result} tags={tagMap} listLabel={tag.name} emptyTitle="No files with this tag" emptyText="Open a file’s details and add this tag to see it here." />
        )}
      </div>
    </div>
  );
}
