"use client";

import Link from "next/link";
import { useState } from "react";
import { apiUrl, errorText } from "@/client/api";
import { Badge, Icon, IconButton, Menu, cardClass, cn, toast, type MenuEntry } from "@/components/ui";
import { RenamePlace } from "./RenamePlace";
import { monthRange, nameNote, photoCount, resetLabel, savePlace, type Place } from "./place";
import { softImage } from "@/client/soft-image";

export function PlaceCard({ place, canEdit, onChange }: { place: Place; canEdit: boolean; onChange: (p: Place | null, id: number) => void }) {
  const [renaming, setRenaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const href = `/places/${place.id}`;
  const note = nameNote(place);

  async function change(next: { name?: string | null; hidden?: boolean }, done: string, undo?: { hidden?: boolean; name?: string | null }) {
    setSaving(true);
    try {
      const saved = await savePlace(place.id, next);
      onChange(saved, place.id);
      if (undo) toast.undo(done, () => void change(undo, "Undone"));
      else toast.ok(done);
    } catch (err) {
      toast.error("Couldn't change this place", { description: errorText(err), action: { label: "Try again", onClick: () => void change(next, done, undo) } });
    } finally {
      setSaving(false);
    }
  }

  const items: MenuEntry[] = [
    { label: "Rename", icon: "rename", onSelect: () => setRenaming(true) },
    ...(place.renamed ? [{ label: resetLabel(place), icon: "undo" as const, onSelect: () => void change({ name: null }, "Name reset", { name: place.name }) }] : []),
    place.hidden
      ? { label: "Show place again", icon: "eye" as const, onSelect: () => void change({ hidden: false }, `${place.name} is back in Places`) }
      : { label: "Hide place", icon: "eye-off" as const, onSelect: () => void change({ hidden: true }, `${place.name} is hidden`, { hidden: false }) },
    "separator",
    { label: "Remove location from photos", icon: "pin-map", href: `${href}?remove=location` },
  ];

  return (
    <li
      aria-busy={saving || undefined}
      className={cn(cardClass({ padding: "none", interactive: !renaming }), "group relative flex flex-col aria-busy:opacity-60 motion-safe:animate-rise-in has-[a:focus-visible]:shadow-(--focus-ring)")}
    >
      <div className="aspect-[4/3] overflow-hidden rounded-t-[13px] bg-sunken">
        {place.cover?.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={softImage}
            src={apiUrl("/thumb", { bucket: place.cover.bucketId, key: place.cover.key })}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-opacity duration-(--duration-quick) ease-drey group-hover:opacity-90"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted">
            <Icon name="pin-map" size={28} />
          </span>
        )}
      </div>
      {renaming ? (
        <div className="p-4">
          <RenamePlace
            place={place}
            onCancel={() => setRenaming(false)}
            onSaved={(p) => {
              setRenaming(false);
              onChange(p, place.id);
              toast.ok(p.renamed ? `Renamed to ${p.name}` : `Back to ${p.name}`);
            }}
          />
        </div>
      ) : (
        <div className="flex items-start gap-2 p-4 pr-2">
          <div className="min-w-0 flex-1">
            <h2 className="ellipsis text-h3 text-ink">
              <Link href={href} className="text-ink no-underline after:absolute after:inset-0 after:content-[''] focus-visible:shadow-none">
                {place.name}
              </Link>
            </h2>
            <p className="mt-0.5 text-small text-muted">{photoCount(place.count)}</p>
            <p className="text-small text-muted">{monthRange(place.from, place.to)}</p>
            {note && <p className="text-caption text-muted">{note}</p>}
            {place.hidden && (
              <Badge tone="neutral" icon="eye-off" className="mt-2">
                Hidden
              </Badge>
            )}
          </div>
          {canEdit && (
            <div className="relative z-10">
              <Menu trigger={<IconButton icon="more" label={`More options for ${place.name}`} variant="ghost" />} items={items} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}
