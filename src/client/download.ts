"use client";

import { downloadZip } from "client-zip";
import { api } from "./api";

type Entry = { key: string; path: string; size: number; url: string };

// Paths written by other tools can hold dot or empty segments; keep every entry inside the target.
export function safeEntryPath(path: string, index: number): string {
  return path.split(/[\\/]+/).filter((s) => s && s !== "." && s !== "..").join("/") || `file ${index + 1}`;
}

export async function downloadItems(bucketId: number, keys: string[], zipName: string, onStatus?: (s: string) => void) {
  const { files } = await api<{ files: Entry[] }>("/files/download-list", { body: { bucket: bucketId, keys } });
  if (!files.length) throw new Error("There's nothing to download here.");
  if (files.length === 1 && !keys[0].endsWith("/")) {
    const a = document.createElement("a");
    a.href = files[0].url;
    a.rel = "noopener";
    a.click();
    return;
  }
  const total = files.reduce((a, f) => a + f.size, 0);
  async function* inputs() {
    for (const [i, f] of files.entries()) {
      const name = safeEntryPath(f.path, i);
      onStatus?.(`Adding ${i + 1} of ${files.length}: ${name}`);
      const res = await fetch(f.url);
      if (!res.ok) throw new Error(`Your storage refused ${name} (${res.status}).`);
      yield { name, input: res, size: f.size };
    }
  }
  const zip = downloadZip(inputs());
  const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
  if (picker) {
    const handle = await picker({ suggestedName: zipName });
    const writable = await (handle as unknown as { createWritable: () => Promise<WritableStream> }).createWritable();
    await zip.body!.pipeTo(writable);
  } else {
    if (total > 2 * 1024 ** 3) throw new Error("This browser can only zip up to 2 GB at once. Pick fewer files, or use Chrome or Edge.");
    const blob = await zip.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = zipName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  onStatus?.("");
}

export async function saveToFolder(bucketId: number, keys: string[], onStatus?: (s: string) => void): Promise<boolean> {
  const picker = (window as unknown as { showDirectoryPicker?: (o?: unknown) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
  if (!picker) return false;
  const dir = await picker({ mode: "readwrite" });
  const { files } = await api<{ files: Entry[] }>("/files/download-list", { body: { bucket: bucketId, keys } });
  for (const [i, f] of files.entries()) {
    const name = safeEntryPath(f.path, i);
    onStatus?.(`Saving ${i + 1} of ${files.length}: ${name}`);
    const parts = name.split("/");
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const handle = await d.getFileHandle(parts[parts.length - 1], { create: true });
    const res = await fetch(f.url);
    if (!res.ok || !res.body) throw new Error(`Your storage refused ${name} (${res.status}).`);
    const writable = await (handle as unknown as { createWritable: () => Promise<WritableStream> }).createWritable();
    await res.body.pipeTo(writable);
  }
  onStatus?.(`Saved ${files.length} file${files.length === 1 ? "" : "s"}, full size.`);
  return true;
}
