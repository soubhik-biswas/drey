import type { IconName } from "@/components/ui";

export type TileId = "continue" | "pinned" | "memory" | "suggestion" | "storage";
export type Layout = { order: TileId[]; hidden: TileId[]; custom: boolean };

type Target = { bucketId: number; bucketName: string; target: string; targetType: "bucket" | "folder" | "file"; targetName: string; endsAt: number };

export type Suggestion =
  | ({ id: string; kind: "share-ending"; shareId: number; shareKind: "user" | "link"; who: string | null } & Target)
  | ({ id: string; kind: "access-ending"; shareId: number } & Target)
  | { id: string; kind: "duplicates"; extraCopies: number; wasted: number };

export type StorageGlance = { bytes: number; ready: number; archive: number; freeze: number; other: number; usd: number; storages: number };

export type HomeData = { layout: Layout; tiles: TileId[]; suggestion: Suggestion | null; storage: StorageGlance | null };

export const TILE_INFO: Record<TileId, { label: string; description: string; icon: IconName }> = {
  continue: { label: "Continue where you left off", description: "Files you opened lately", icon: "recent" },
  pinned: { label: "Pinned", description: "Your starred files and folders", icon: "star" },
  memory: { label: "A memory", description: "Photos taken on this day in earlier years", icon: "sparkle" },
  suggestion: { label: "One suggestion", description: "Something worth a look, like a link that ends soon", icon: "wand" },
  storage: { label: "Storage at a glance", description: "What you store and roughly what it costs", icon: "meter" },
};
