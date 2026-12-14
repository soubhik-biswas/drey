import { formatShortDate, ROLE_LABEL } from "@/client/format";
import type { Share } from "@/components/ShareDialog";
import { folderName, readablePath } from "./folder-choice";

export type Via = { group: { id: number; name: string } } | null;
export type AccessItem = Share & { via: Via };

export type Cover = { id: number; role: string; path: string; from: string; via?: string; endsAt: number };

export type AccessNode = {
  bucketId: number;
  bucketName: string;
  path: string;
  label: string;
  items: AccessItem[];
  inherited: Cover | null;
  children: AccessNode[];
};

type Coverable = Pick<Share, "id" | "bucketId" | "bucketName" | "target" | "role" | "status" | "endsAt"> & { via?: Via };

// The same order roleAt uses: the highest role among every share that covers a path wins.
const RANK: Record<string, number> = { viewer: 1, uploader: 2, editor: 3 };
export const roleRank = (role: string) => RANK[role] ?? 0;

const live = (s: Pick<Share, "status">) => s.status !== "ended" && s.status !== "stopped";
const lifts = (s: Pick<Share, "status">) => live(s) && s.status !== "paused";
const isFolder = (path: string) => path === "" || path.endsWith("/");
const holds = (ancestor: string, path: string) => isFolder(ancestor) && path !== ancestor && path.startsWith(ancestor);

export function itemsOf(nodes: AccessNode[]): AccessItem[] {
  return nodes.flatMap((n) => [...n.items, ...itemsOf(n.children)]);
}

type CoverOptions = { except?: number; above?: boolean; lasting?: number };

// The highest live role that reaches `target` from a folder above it, or from another share on the same place unless `above` is set.
// With `lasting`, only shares that run at least until then count.
export function coveredBy(source: Coverable[] | AccessNode[], bucketId: number, target: string, opts: CoverOptions = {}): Cover | null {
  const items: Coverable[] = source.length && "children" in source[0] ? itemsOf(source as AccessNode[]) : (source as Coverable[]);
  let best: Coverable | null = null;
  for (const s of items) {
    if (s.bucketId !== bucketId || s.id === opts.except || !lifts(s)) continue;
    if (opts.lasting !== undefined && s.endsAt < opts.lasting) continue;
    if (!holds(s.target, target) && (opts.above || s.target !== target)) continue;
    if (!best || better(s, best)) best = s;
  }
  if (!best) return null;
  return {
    id: best.id,
    role: best.role,
    path: best.target,
    from: folderName(best.target, best.bucketName ?? ""),
    via: best.via?.group.name,
    endsAt: best.endsAt,
  };
}

// What stands in for a share: one that reaches as far and lasts as long if there is one, else the highest role that reaches it for a while.
export function coverOf(source: Coverable[] | AccessNode[], item: Coverable): Cover | null {
  const lasting = coveredBy(source, item.bucketId, item.target, { except: item.id, lasting: item.endsAt });
  if (lasting && roleRank(lasting.role) >= roleRank(item.role)) return lasting;
  return coveredBy(source, item.bucketId, item.target, { except: item.id });
}

// A folder above lifts the role shown on a share only when it lasts at least as long, so the role and the end date shown together are both true.
export function liftedBy(source: Coverable[] | AccessNode[], item: Coverable): Cover | null {
  if (!live(item)) return null;
  const cover = coveredBy(source, item.bucketId, item.target, { except: item.id, above: true, lasting: item.endsAt });
  return cover && roleRank(cover.role) > roleRank(item.role) ? cover : null;
}

// Ties go to the nearest folder, then to the person's own share over a group's, then to the one that lasts longer.
function better(a: Coverable, b: Coverable) {
  if (roleRank(a.role) !== roleRank(b.role)) return roleRank(a.role) > roleRank(b.role);
  if (a.target.length !== b.target.length) return a.target.length > b.target.length;
  if (!a.via !== !b.via) return !a.via;
  return a.endsAt > b.endsAt;
}

export function coverPhrase(cover: Cover, target: string): string {
  const role = ROLE_LABEL[cover.role] ?? cover.role;
  if (cover.path === target) return cover.via ? `${role} through ${cover.via}` : `${role} here`;
  const where = cover.path === "" ? `${role} on all of ${cover.from}` : `${role} through ${cover.from}`;
  return cover.via ? `${where}, from ${cover.via}` : where;
}

// Null when the share still adds something; otherwise says why it doesn't, and whether ending it loses nothing.
export function coverNote(item: Coverable, cover: Cover | null): { text: string; endable: boolean } | null {
  if (!cover || !live(item) || roleRank(cover.role) < roleRank(item.role)) return null;
  const phrase = coverPhrase(cover, item.target);
  const lasts = cover.endsAt >= item.endsAt;
  const until = lasts ? "" : ` until ${formatShortDate(cover.endsAt)}`;
  const text =
    roleRank(cover.role) > roleRank(item.role)
      ? `${phrase}${until}, so ${ROLE_LABEL[item.role] ?? item.role} here has no effect${lasts ? "" : " until then"}.`
      : `Already covered: ${phrase}${until}.`;
  return { text, endable: lasts };
}

const byLabel = (a: AccessNode, b: AccessNode) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });

export function buildAccessTree(items: AccessItem[]): AccessNode[] {
  const buckets = new Map<number, AccessItem[]>();
  for (const i of items) buckets.set(i.bucketId, [...(buckets.get(i.bucketId) ?? []), i]);
  const roots = [...buckets].map(([bucketId, list]) => {
    const bucketName = list[0].bucketName ?? "Storage";
    const root: AccessNode = { bucketId, bucketName, path: "", label: bucketName, items: [], inherited: null, children: [] };
    const nodes = new Map<string, AccessNode>([["", root]]);
    // Shorter paths first, so every folder above a path already has its node.
    const paths = [...new Set(list.map((i) => i.target))].filter(Boolean).sort((a, b) => a.length - b.length);
    for (const path of paths) {
      let parent = root;
      for (const n of nodes.values()) if (holds(n.path, path) && n.path.length > parent.path.length) parent = n;
      const node: AccessNode = { bucketId, bucketName, path, label: readablePath(path.slice(parent.path.length)), items: [], inherited: null, children: [] };
      parent.children.push(node);
      nodes.set(path, node);
    }
    for (const i of list) nodes.get(i.target)!.items.push(i);
    for (const n of nodes.values()) {
      n.items.sort((a, b) => Number(!!a.via) - Number(!!b.via));
      n.children.sort(byLabel);
      if (n.path) n.inherited = coveredBy(list, bucketId, n.path, { above: true });
    }
    return root;
  });
  return roots.sort(byLabel);
}
