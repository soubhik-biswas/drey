export type ActivityPlace = { action: string; bucket_name: string | null; key: string | null };

export type ActivityLine = { verb: string; path: string; tail: string };

const nameOf = (key: string) => key.replace(/\/$/, "").split("/").pop() ?? key;

function parentName(key: string, storage: string | null): string {
  const parts = key.replace(/\/$/, "").split("/");
  parts.pop();
  return parts.pop() ?? storage ?? "your storage";
}

// The storage's name only helps when there is more than one; a lone one is noise in every line.
export function activityPath(r: ActivityPlace, manyStorages: boolean): string {
  if (!r.key) return r.bucket_name ?? "";
  return manyStorages && r.bucket_name ? `${r.bucket_name}/${r.key}` : r.key;
}

export function activityLine(r: ActivityPlace, label: string, manyStorages: boolean): ActivityLine {
  if (r.action === "request.upload" && r.key) {
    return { verb: "sent", path: nameOf(r.key), tail: `to “${parentName(r.key, r.bucket_name)}” through a file request` };
  }
  return { verb: label, path: activityPath(r, manyStorages), tail: "" };
}

export function manyStorages(rows: { bucket_name: string | null }[]): boolean {
  return new Set(rows.map((r) => r.bucket_name).filter(Boolean)).size > 1;
}
