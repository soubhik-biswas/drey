"use client";

import { formatDateTime, formatRelative } from "@/client/format";
import { Avatar, Badge, Card, IconButton, Menu, type MenuEntry } from "@/components/ui";
import type { Contributor, LatestAdd } from "./types";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function PeopleAdding({
  contributors,
  open,
  onRemove,
  onRestore,
}: {
  contributors: Contributor[];
  open: boolean;
  onRemove?: (c: Contributor) => void;
  onRestore?: (c: Contributor) => void;
}) {
  return (
    <Card as="section" padding="md" aria-labelledby="people-adding">
      <h2 id="people-adding" className="text-h3 text-ink">
        People adding
      </h2>
      {!contributors.length ? (
        <p className="mt-3 text-small text-muted">{open ? "No one has added photos yet. New ones show up here as they arrive." : "No one has added photos to this album."}</p>
      ) : (
        <ul className="mt-2">
          {contributors.map((c) => {
            const menu: MenuEntry[] = [
              ...(c.count ? [{ label: "Remove this person’s photos", icon: "close" as const, danger: true, onSelect: () => onRemove?.(c) }] : []),
              ...(c.stopped ? [{ label: "Let them add again", icon: "upload" as const, onSelect: () => onRestore?.(c) }] : []),
            ];
            return (
              <li key={c.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                <Avatar name={c.name} size="md" />
                <span className="min-w-0 flex-1">
                  <b className="block ellipsis font-semibold text-ink">{c.name}</b>
                  <span className="text-small text-muted">
                    Added {c.count.toLocaleString("en-GB")} · {c.via === "link" ? "By link" : "Invited"}
                  </span>
                </span>
                {c.stopped && <Badge tone="warn">Stopped</Badge>}
                {onRemove && menu.length > 0 && <Menu trigger={<IconButton icon="more" label={`Options for ${c.name}`} dense variant="ghost" />} items={menu} align="end" />}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function LatestAdds({ latest }: { latest: LatestAdd[] }) {
  return (
    <Card as="section" padding="md" aria-labelledby="album-latest">
      <h2 id="album-latest" className="text-h3 text-ink">
        Latest
      </h2>
      {!latest.length ? (
        <p className="mt-3 text-small text-muted">Nothing new yet.</p>
      ) : (
        <ul className="mt-2">
          {latest.map((e) => (
            <li key={e.id} className="border-t border-line py-3 first:border-t-0">
              <p className="text-body leading-relaxed text-ink">
                <b className="font-semibold">{e.name.split(" ")[0]}</b> added {plural(e.count, "photo")}
                {e.note && (
                  <>
                    {" "}
                    and wrote <q className="font-hand text-[16px] leading-[1.3]">{e.note}</q>
                  </>
                )}
              </p>
              <time dateTime={new Date(e.at).toISOString()} title={formatDateTime(e.at)} className="text-small text-muted">
                {formatRelative(e.at)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
