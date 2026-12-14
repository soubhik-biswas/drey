export type MoveMode = "move" | "copy";

// The dialog offers the one thing that was asked for; copying stands in only where moving is not allowed.
export function dialogAction(mode: MoveMode, canMove: boolean, canCopy: boolean): MoveMode | null {
  if (mode === "copy") return canCopy ? "copy" : null;
  return canMove ? "move" : canCopy ? "copy" : null;
}

export function dialogStatus(action: MoveMode | null, count: number, where: { inside: boolean; same: boolean }): string {
  if (where.inside) return "A folder can't go inside itself. Pick another folder.";
  if (action === "copy") return "Copies stay inside your storage, so nothing passes through this device. If a name is taken, Drey adds “(copy)” to it.";
  if (where.same) return `${count === 1 ? "It's" : "They're"} already here. Pick another folder.`;
  return "Drey copies each file, then removes the original.";
}
