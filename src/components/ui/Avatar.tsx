import { cn } from "./cn";

const tints = ["bg-[#CFE3F5]", "bg-[#D9E9D4]", "bg-[#EBD9EE]", "bg-[#DAD6F0]", "bg-[#F3DFA6]", "bg-[#F5DCD2]"];

const sizes = { sm: "size-7 text-[11px]", md: "size-8 text-[11px]", lg: "size-[34px] text-[12px]", xl: "size-12 text-[15px]" } as const;

export function initials(name: string): string {
  const clean = name.includes("@") ? name.split("@")[0].replace(/[._-]+/g, " ") : name;
  const words = clean.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0][0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : (words[0][1] ?? "");
  return (first + last).toUpperCase();
}

function tintFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return tints[h % tints.length];
}

export type AvatarProps = { name: string; seed?: string; size?: keyof typeof sizes; here?: boolean; decorative?: boolean; className?: string };

export function Avatar({ name, seed, size = "md", here, decorative, className }: AvatarProps) {
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
      title={decorative ? undefined : name}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-[#141B2B]",
        sizes[size],
        tintFor(seed ?? name),
        here && "outline-2 outline-offset-2 outline-ok",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 3, size = "sm", className }: { people: { name: string; seed?: string }[]; max?: number; size?: keyof typeof sizes; className?: string }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className={cn("flex", className)}>
      {shown.map((p, i) => (
        <Avatar key={(p.seed ?? p.name) + i} name={p.name} seed={p.seed} size={size} className={cn("border-2 border-surface", i > 0 && "-ml-2")} />
      ))}
      {extra > 0 && (
        <span className={cn("-ml-2 inline-flex items-center justify-center rounded-full border-2 border-surface bg-sunken font-semibold text-muted", sizes[size])}>
          +{extra}
        </span>
      )}
    </span>
  );
}
