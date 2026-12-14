import type { IconName } from "@/components/ui";

export type TileId = "cover" | "actions" | "continue" | "pinned" | "memory" | "suggestion" | "storage";
export type WideId = "cover" | "actions";
export type GridTileId = Exclude<TileId, WideId>;
export type Layout = { order: TileId[]; hidden: TileId[]; custom: boolean };

type Target = { bucketId: number; bucketName: string; target: string; targetType: "bucket" | "folder" | "file"; targetName: string; endsAt: number };

export type Suggestion =
  | ({ id: string; kind: "share-ending"; shareId: number; shareKind: "user" | "link"; who: string | null } & Target)
  | ({ id: string; kind: "access-ending"; shareId: number } & Target)
  | { id: string; kind: "duplicates"; extraCopies: number; wasted: number };

export type StorageGlance = { bytes: number; ready: number; archive: number; freeze: number; other: number; usd: number; storages: number };

export type StartId = "passkey" | "email" | "deleted" | "invite" | "album";
export type StartStep = { id: StartId; done: boolean };

type CoverBasics = { name: string; photos: number; videos: number; at: number; pictures: { bucketId: number; key: string }[] };
export type HomeCover = ({ kind: "album"; albumId: number } & CoverBasics) | ({ kind: "folder"; bucketId: number; bucketName: string; prefix: string } & CoverBasics);

export type HomeData = {
  layout: Layout;
  tiles: TileId[];
  suggestion: Suggestion | null;
  storage: StorageGlance | null;
  started?: StartStep[] | null;
  cover?: HomeCover | null;
  can?: { share: boolean };
};

export type Opened = { bucketId: number; bucketName: string; key: string; name: string; size: number; kind: string; folder: string; thumb: boolean; openedAt: number };

export const START_INFO: Record<StartId, { label: string; why: string; href: string; icon: IconName }> = {
  passkey: { label: "Add a passkey", why: "Sign in with your fingerprint, face or screen lock instead of typing a password.", href: "/account", icon: "passkey" },
  email: { label: "Set up email", why: "So Drey can send invites, sign-in links and password resets for you.", href: "/settings/email", icon: "mail" },
  deleted: { label: "Keep deleted files", why: "Anything deleted or replaced by mistake can be brought back.", href: "/settings/storage", icon: "restore" },
  invite: { label: "Invite someone", why: "Give family or a teammate their own sign-in to the folders you choose.", href: "/people", icon: "user-plus" },
  album: { label: "Make an album", why: "Gather photos from any folder in one place.", href: "/albums", icon: "album" },
};

export const TILE_INFO: Record<TileId, { label: string; description: string; icon: IconName }> = {
  cover: { label: "Cover photos", description: "Your newest album, or the photos you added last", icon: "photos" },
  actions: { label: "Quick actions", description: "Upload, start an album or share a folder in one press", icon: "plus" },
  continue: { label: "Continue where you left off", description: "Files you opened lately", icon: "recent" },
  pinned: { label: "Pinned", description: "Your starred files and folders", icon: "star" },
  memory: { label: "A memory", description: "Photos taken on this day in earlier years", icon: "sparkle" },
  suggestion: { label: "One suggestion", description: "Something worth a look, like a link that ends soon", icon: "wand" },
  storage: { label: "Storage at a glance", description: "What you store and roughly what it costs", icon: "meter" },
};
