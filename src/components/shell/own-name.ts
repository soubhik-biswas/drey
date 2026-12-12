// The name an owner gave this Drey, or null while it is still just called Drey.
export function ownName(dreyName: string): string | null {
  const name = dreyName.trim();
  return name && name.toLowerCase() !== "drey" ? name : null;
}
