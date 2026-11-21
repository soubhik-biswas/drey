import { getDb } from "./db";
import { notify } from "./notifications";
import { nameOf, parentOf } from "./paths";

const DAY = 86400_000;

type Album = { id: number; user_id: number; name: string };
type Contributor = { id: number; user_id: number | null; name: string; link_id: number | null };

const dedupeOf = (eventId: number) => `album:${eventId}`;

// One notification per batch of adds, the same batch the album's Latest list shows.
export function notifyAlbumAdd(album: Album, contributor: Contributor, eventId: number, bucketId: number, key: string) {
  if (contributor.user_id === album.user_id) return;
  const bucket = getDb().prepare("select name from buckets where id = ?").get(bucketId) as { name: string } | undefined;
  const lastName = nameOf(key);
  notify(
    album.user_id,
    "album_add",
    {
      albumId: album.id,
      albumName: album.name,
      contributorId: contributor.id,
      eventId,
      actor: contributor.name,
      via: contributor.link_id ? "link" : "person",
      count: 1,
      bucketId,
      bucketName: bucket?.name ?? "",
      lastKey: key,
      lastName,
      folder: parentOf(key),
      note: null,
    },
    {
      dedupe: dedupeOf(eventId),
      within: DAY,
      merge: (old) => ({ ...old, albumName: album.name, actor: contributor.name, count: Number(old.count ?? 1) + 1, lastKey: key, lastName, folder: parentOf(key) }),
    },
  );
}

export function attachAlbumNote(album: Album, eventId: number, note: string | null) {
  if (!note) return;
  const d = getDb();
  d.prepare("update notifications set payload = json_set(payload, '$.note', ?) where user_id = ? and dedupe = ?").run(note, album.user_id, dedupeOf(eventId));
  d.prepare("update notification_mail set payload = json_set(payload, '$.note', ?) where user_id = ? and dedupe = ? and sent_at is null").run(note, album.user_id, dedupeOf(eventId));
}
