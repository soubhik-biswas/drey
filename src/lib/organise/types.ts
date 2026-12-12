export const KINDS = [
  "image",
  "raw",
  "video",
  "audio",
  "document",
  "spreadsheet",
  "presentation",
  "archive",
  "installer",
  "code",
  "font",
  "design",
  "other",
] as const;
export type Kind = (typeof KINDS)[number];

export const TONES = ["dark", "bright", "warm", "cool", "green", "neutral"] as const;
export type Tone = (typeof TONES)[number];

export type Orientation = "portrait" | "landscape" | "square";

export type FileFacts = {
  id: string;
  dir: string[];
  name: string;
  ext: string;
  kind: Kind;
  size: number;
  modified: number;
  taken?: number;
  camera?: string;
  hasLocation?: boolean;
  width?: number;
  height?: number;
  duration?: number;
  tone?: Tone;
  screenshot?: boolean;
  duplicateOf?: string;
  similarOf?: string;
  sharpness?: number;
  blurry?: boolean;
};

export type Condition =
  | { field: "kind"; op: "is" | "is-not"; value: Kind[] }
  | { field: "extension"; op: "is" | "is-not"; value: string[] }
  | { field: "name"; op: "contains" | "not-contains" | "starts-with" | "ends-with"; value: string }
  | { field: "size"; op: "over" | "under"; value: number }
  | { field: "date"; op: "before" | "after"; value: string }
  | { field: "date"; op: "older-than" | "newer-than"; value: number }
  | { field: "location"; op: "has" | "missing" }
  | { field: "tone"; op: "is"; value: Tone[] }
  | { field: "orientation"; op: "is"; value: Orientation }
  | { field: "screenshot"; op: "is" | "is-not" }
  | { field: "duplicate"; op: "is" | "is-not" }
  | { field: "similar"; op: "is" | "is-not" }
  | { field: "blurry"; op: "is" | "is-not" }
  | { field: "duration"; op: "over" | "under"; value: number }
  | { field: "folder"; op: "top" | "inside"; value?: string };

export type ConditionField = Condition["field"];

export type Action =
  | { type: "move"; to: string; rename?: string }
  | { type: "copy"; to: string; rename?: string }
  | { type: "rename"; rename: string }
  | { type: "tag"; tag: string }
  | { type: "flag" };

export type ActionType = Action["type"];

export type Rule = {
  id: string;
  name: string;
  enabled: boolean;
  match: "all" | "any";
  when: Condition[];
  then: Action;
};

export type RulePack = { version: 1; name: string; rules: Rule[] };

export type Place = { dir: string[]; name: string };

export type OpKind = "move" | "copy" | "rename" | "tag" | "flag";

export type PlannedOp = {
  fileId: string;
  ruleId: string;
  kind: OpKind;
  from: Place;
  to?: Place;
  tag?: string;
  size: number;
  renamedForClash?: boolean;
};

export type BlockedOp = { fileId: string; ruleId: string; name: string; reason: string };

export type FolderSummary = { path: string; dir: string[]; count: number; isNew: boolean; ruleId: string };

export type Plan = {
  ops: PlannedOp[];
  blocked: BlockedOp[];
  unmatched: number;
  alreadyInPlace: number;
  folders: FolderSummary[];
  clashes: number;
  byRule: Record<string, number>;
};

export type Facet = "exif" | "tone" | "duplicates" | "similar" | "sharpness" | "duration" | "dimensions";
