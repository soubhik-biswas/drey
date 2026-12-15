import { cn } from "@/components/ui";

// Both notes are shared with the opening screen, which keeps the same room free so nothing shrinks when a note arrives.
export function PictureNote({ hidden, quiet }: { hidden?: boolean; quiet?: boolean }) {
  const Tag = hidden ? "div" : "figcaption";
  return (
    <Tag aria-hidden={hidden || undefined} className={cn("px-4 text-center text-caption text-muted", (hidden || quiet) && "invisible")}>
      You’re seeing a resized copy. Download gets the full-size original.
    </Tag>
  );
}

export function VideoNote({ hidden }: { hidden?: boolean }) {
  const Tag = hidden ? "div" : "figcaption";
  return (
    <Tag aria-hidden={hidden || undefined} className={cn("max-w-[560px] px-4 text-center text-small text-muted", hidden && "invisible")}>
      Plays straight from your storage. Jumping ahead only loads the part you need.
      <span className="mt-1 block">
        <strong className="font-semibold text-ink">Won’t play?</strong> Some formats, like HEVC on older browsers or MKV, can’t play here. Download it and open it in your video
        app.
      </span>
    </Tag>
  );
}
