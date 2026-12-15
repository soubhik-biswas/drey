import { api, apiUrl } from "@/client/api";
import { keepFresh } from "@/client/keep-fresh";
import { look } from "@/client/media-shape";
import { fileKind } from "@/components/ui/file-kind";
import type { Detail } from "./detail";

const idOf = (bucketId: number, key: string) => `${bucketId}\n${key}`;

const details = keepFresh<Detail>((id) => {
  const cut = id.indexOf("\n");
  return api<Detail>(`/object?bucket=${id.slice(0, cut)}&key=${encodeURIComponent(id.slice(cut + 1))}`);
});

export const detailOf = (bucketId: number, key: string, opts?: { fresh?: boolean }) => details.get(idOf(bucketId, key), opts);

export const readyDetail = (bucketId: number, key: string) => details.ready(idOf(bucketId, key));

// Asked ahead of a press, so the file is ready by the time it is opened. A failure here is the opening's to report.
export function warmDetail(bucketId: number, key: string) {
  detailOf(bucketId, key).catch(() => undefined);
}

const DRAWN = new Set(["image", "video"]);

// A picture or video is shown once its small copy can be drawn; anything else has nothing to wait for.
export function firstLook(d: Detail): Promise<void> {
  if (!d.thumb || !DRAWN.has(fileKind(d.name))) return Promise.resolve();
  return look(apiUrl("/thumb", { bucket: d.bucket.id, key: d.key }));
}
