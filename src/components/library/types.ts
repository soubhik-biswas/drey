export type FolderColor = "files" | "photos" | "sharing" | "protect" | "manage";

export type FolderLook = { color?: FolderColor; emoji?: string };

export type Folder = {
  key: string;
  name: string;
  items: number;
  bytes: number;
  lastModified: number | null;
  shared: number;
  starred?: boolean;
  archived?: boolean;
  covers?: string[];
  kinds?: string[];
  look?: FolderLook;
};

export type FileItem = {
  key: string;
  name: string;
  size: number;
  lastModified: number;
  takenAt?: number | null;
  kind: string;
  storageClass: string;
  archived: boolean;
  thumb: boolean;
  previewPending?: boolean;
  shared: number;
  uploadedBy: string | null;
  starred?: boolean;
  lockedUntil?: number | null;
  comingBack?: { state: "restoring" | "restored"; readyBy: number; expiresAt: number | null } | null;
};

export type Crumb = { name: string; prefix: string; accessible: boolean };

export type Listing = {
  checkedAt: number | null;
  canCheck: boolean;
  archived?: boolean;
  previews: { waiting: number; total: number };
  bucket: {
    id: number;
    name: string;
    only?: boolean;
    region: string;
    reachable: boolean;
    lastError: string | null;
    lastErrorCode: string | null;
    lastErrorAt: number | null;
    lastGoodScanAt: number | null;
    versioning: string | null;
  };
  prefix: string;
  role: string;
  you: string;
  can: { upload: boolean; modify: boolean; share: boolean; download: boolean; star?: boolean; keeping?: boolean };
  crumbs: Crumb[];
  folders: Folder[];
  files: FileItem[];
  error: string | null;
  scanning: boolean;
};

export type BrowserLinks = { folder: (bucketName: string, prefix: string) => string; file: (bucketName: string, key: string) => string };

export type Sort = "name" | "size" | "modified" | "taken";

export type ViewMode = "grid" | "list";

export type Panel = null | "folder" | "move" | "copy" | "delete" | "share" | "storage" | "bring-back" | "lock" | "rule" | "ask-move" | "look";
