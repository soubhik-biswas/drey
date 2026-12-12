export type GroupTone = "files" | "photos" | "sharing" | "protect" | "manage" | "danger";

// The acorn's cap takes the hue and its body and props take the tint.
export const GROUP_ART: Record<GroupTone, string> = {
  files: "[--action:var(--group-files)] [--surface:var(--group-files-tint)]",
  photos: "[--action:var(--group-photos)] [--surface:var(--group-photos-tint)]",
  sharing: "[--action:var(--group-sharing)] [--surface:var(--group-sharing-tint)]",
  protect: "[--action:var(--group-protect)] [--surface:var(--group-protect-tint)]",
  manage: "[--action:var(--group-manage)] [--surface:var(--group-manage-tint)]",
  danger: "[--action:var(--bad)] [--surface:var(--bad-tint)]",
};
