"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { usePageTitle, withSection } from "@/client/page-title";
import { reducedMotion } from "@/client/motion";
import { Banner, Button, Card, EmptyState, Icon, PageHeader, Skeleton, cn, toast } from "@/components/ui";
import { NewTagForm, type Storage } from "@/components/tags/NewTagForm";
import { SmartFolderEditor, type SmartFolder } from "@/components/tags/SmartFolderEditor";
import { TagView } from "@/components/tags/TagView";
import { TagDot, type TagInfo } from "@/components/tags/TagParts";

const ABOUT = "Tags are labels you put on files. Smart folders gather files by type, size, name or date, wherever they live.";

type Pick = { type: "folder"; id: number } | { type: "tag"; id: number } | { type: "new" } | null;

function readPick(): Pick {
  const q = new URLSearchParams(location.search);
  if (q.get("new") === "1") return { type: "new" };
  const folder = Number(q.get("folder"));
  if (Number.isInteger(folder) && folder > 0) return { type: "folder", id: folder };
  const tag = Number(q.get("tag"));
  if (Number.isInteger(tag) && tag > 0) return { type: "tag", id: tag };
  return null;
}

function writePick(p: Pick) {
  const url = !p ? "/tags" : p.type === "new" ? "/tags?new=1" : `/tags?${p.type}=${p.id}`;
  history.replaceState(history.state, "", url);
}

function pickTitle(pick: Pick, folders: SmartFolder[] | null, tags: TagInfo[] | null): string | null {
  if (pick?.type === "folder") return withSection(folders?.find((f) => f.id === pick.id)?.name, "Smart folders");
  if (pick?.type === "tag") return withSection(tags?.find((t) => t.id === pick.id)?.name, "Tags");
  return null;
}

const itemClass = (on: boolean) =>
  cn(
    "relative flex min-h-10 w-full items-center gap-3 rounded-md border-0 bg-transparent px-3 text-left text-body font-medium no-underline transition-[background-color,color] duration-(--duration-quick) ease-drey pointer-coarse:min-h-11",
    on ? "bg-selected font-semibold text-ink" : "text-ink hover:bg-sunken",
  );

export default function TagsPage() {
  const [folders, setFolders] = useState<SmartFolder[] | null>(null);
  const [tags, setTags] = useState<TagInfo[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [creatable, setCreatable] = useState<Storage[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pick, setPickState] = useState<Pick>(null);
  const detail = useRef<HTMLDivElement>(null);
  usePageTitle(pickTitle(pick, folders, tags));

  const load = useCallback(async () => {
    setError("");
    try {
      const [f, t] = await Promise.all([api<{ folders: SmartFolder[] }>("/smart-folders"), api<{ tags: TagInfo[]; canManage: boolean; creatable?: Storage[] }>("/tags")]);
      setFolders(f.folders);
      setTags(t.tags);
      setCanManage(t.canManage);
      setCreatable(t.creatable ?? []);
      return { folders: f.folders, tags: t.tags };
    } catch (err) {
      setError(errorText(err));
      return null;
    }
  }, []);

  useEffect(() => {
    void load().then((r) => {
      if (!r) return;
      const wanted = readPick();
      const valid =
        wanted &&
        (wanted.type === "new" || (wanted.type === "folder" ? r.folders.some((f) => f.id === wanted.id) : r.tags.some((t) => t.id === wanted.id)));
      setPickState(valid ? wanted : r.folders[0] ? { type: "folder", id: r.folders[0].id } : r.tags[0] ? { type: "tag", id: r.tags[0].id } : null);
    });
  }, [load, attempt]);

  const choose = (p: Pick, scroll = true) => {
    setPickState(p);
    writePick(p);
    if (scroll && window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => detail.current?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" }));
    }
  };

  const refreshCounts = () => void load();

  if (error && !folders) {
    return (
      <div className="page-wide">
        <PageHeader title="Tags and smart folders" description={ABOUT} />
        <Banner
          tone="bad"
          title="Couldn’t load your tags"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      </div>
    );
  }

  if (!folders || !tags) {
    return (
      <div className="page-wide" role="status" aria-label="Loading tags and smart folders">
        <PageHeader title="Tags and smart folders" description={ABOUT} />
        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="grid gap-4">
            <Skeleton className="h-44 w-full rounded-lg" />
            <Skeleton className="h-44 w-full rounded-lg" />
          </div>
          <Skeleton className="h-96 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  const nothing = !folders.length && !tags.length && pick?.type !== "new" && !creating;
  const showStorage = new Set(tags.map((t) => t.bucketId)).size > 1;
  const folder = pick?.type === "folder" ? folders.find((f) => f.id === pick.id) ?? null : null;
  const tag = pick?.type === "tag" ? tags.find((t) => t.id === pick.id) ?? null : null;

  if (nothing) {
    return (
      <div className="page-wide">
        <PageHeader title="Tags and smart folders" description={ABOUT} />
        <EmptyState
          pose="building"
          title="Nothing sorted yet"
          description="Tag files from their details, or make a smart folder that gathers files by type, size, name or date wherever they live."
          drawKey="tags-empty"
          actions={
            <>
              <Button type="button" variant="primary" icon="smart-folder" onClick={() => choose({ type: "new" }, false)}>
                New smart folder
              </Button>
              {creatable.length > 0 && (
                <Button type="button" icon="tag" onClick={() => setCreating(true)}>
                  New tag
                </Button>
              )}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="page-wide">
      <PageHeader title="Tags and smart folders" description="Gather files from anywhere in your storage without moving them." />
      <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="grid gap-4 max-lg:md:grid-cols-2">
          <Card as="section" padding="md" aria-labelledby="smart-title">
            <div className="flex items-center gap-2">
              <h2 id="smart-title" className="flex-1 text-h3 text-ink">
                Smart folders
              </h2>
            </div>
            {folders.length ? (
              <ul className="mt-3 grid gap-0.5">
                {folders.map((f) => {
                  const on = pick?.type === "folder" && pick.id === f.id;
                  return (
                    <li key={f.id}>
                      <button type="button" aria-current={on ? "true" : undefined} onClick={() => choose({ type: "folder", id: f.id })} className={itemClass(on)}>
                        <Icon name="smart-folder" size={16} className="text-muted" />
                        <span className="min-w-0 flex-1 ellipsis">{f.name}</span>
                        <span className="text-small font-normal text-muted tnum">
                          {f.count.toLocaleString("en-GB")}
                          <span className="sr-only"> files</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-body text-muted">Smart folders fill themselves with files that match your rules.</p>
            )}
            <Button type="button" size="sm" variant="ghost" icon="plus" className="mt-2" onClick={() => choose({ type: "new" })} disabled={pick?.type === "new"}>
              New smart folder
            </Button>
          </Card>

          <Card as="section" padding="md" aria-labelledby="tags-title">
            <h2 id="tags-title" className="text-h3 text-ink">
              Tags
            </h2>
            {tags.length ? (
              <ul className="mt-3 grid gap-0.5">
                {tags.map((t) => {
                  const on = pick?.type === "tag" && pick.id === t.id;
                  return (
                    <li key={t.id}>
                      <button type="button" aria-current={on ? "true" : undefined} onClick={() => choose({ type: "tag", id: t.id })} className={itemClass(on)}>
                        <TagDot colour={t.colour} />
                        <span className="min-w-0 flex-1">
                          <span className="block ellipsis">{t.name}</span>
                          {showStorage && <span className="block ellipsis text-caption font-normal text-muted">{t.bucketName}</span>}
                        </span>
                        <span className="text-small font-normal text-muted tnum">
                          {t.count.toLocaleString("en-GB")}
                          <span className="sr-only"> files</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              !creating && <p className="mt-2 text-body text-muted">No tags yet. Make one here, or open a file’s details and choose Add tags.</p>
            )}
            {creating ? (
              <NewTagForm
                storages={creatable}
                tags={tags}
                onCancel={() => setCreating(false)}
                onOpenExisting={(t) => {
                  setCreating(false);
                  choose({ type: "tag", id: t.id });
                }}
                onCreated={(t) => {
                  setCreating(false);
                  setTags((all) => [...(all ?? []).filter((x) => x.id !== t.id), t].sort((a, b) => a.name.localeCompare(b.name)));
                  choose({ type: "tag", id: t.id });
                  toast.ok(`Added the tag “${t.name}”`);
                }}
              />
            ) : (
              creatable.length > 0 && (
                <Button type="button" size="sm" variant="ghost" icon="plus" className="mt-2" onClick={() => setCreating(true)}>
                  New tag
                </Button>
              )
            )}
          </Card>
        </div>

        <div ref={detail} className="min-w-0 scroll-mt-4">
          <Card as="section" padding="md" aria-label={folder?.name ?? tag?.name ?? "New smart folder"}>
            {pick?.type === "new" ? (
              <>
                <h2 className="mb-4 text-h3 text-ink">New smart folder</h2>
                <SmartFolderEditor
                  key="new"
                  folder={null}
                  tags={tags}
                  onSaved={(f) => {
                    setFolders((all) => [...(all ?? []), f].sort((a, b) => a.name.localeCompare(b.name)));
                    choose({ type: "folder", id: f.id }, false);
                  }}
                  onDeleted={() => {}}
                  onCancel={() => choose(folders[0] ? { type: "folder", id: folders[0].id } : tags[0] ? { type: "tag", id: tags[0].id } : null, false)}
                />
              </>
            ) : folder ? (
              <SmartFolderEditor
                key={`folder-${folder.id}-${folder.updatedAt}`}
                folder={folder}
                tags={tags}
                onSaved={(f) => setFolders((all) => (all ?? []).map((x) => (x.id === f.id ? f : x)).sort((a, b) => a.name.localeCompare(b.name)))}
                onDeleted={(id) => {
                  const rest = folders.filter((x) => x.id !== id);
                  setFolders(rest);
                  choose(rest[0] ? { type: "folder", id: rest[0].id } : tags[0] ? { type: "tag", id: tags[0].id } : null, false);
                }}
                onCancel={() => {}}
              />
            ) : tag ? (
              <TagView
                tag={tag}
                tags={tags}
                canManage={canManage}
                showStorage={showStorage}
                onChanged={(t) => {
                  setTags((all) => (all ?? []).map((x) => (x.id === t.id ? t : x)).sort((a, b) => a.name.localeCompare(b.name)));
                  refreshCounts();
                }}
                onDeleted={(id) => {
                  const rest = tags.filter((x) => x.id !== id);
                  setTags(rest);
                  choose(folders[0] ? { type: "folder", id: folders[0].id } : rest[0] ? { type: "tag", id: rest[0].id } : null, false);
                  refreshCounts();
                }}
              />
            ) : (
              <EmptyState
                bare
                size="compact"
                pose="thinking"
                title="Pick something to open"
                description="Choose a smart folder or a tag on the left to see its files."
                drawKey="tags-pick"
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
