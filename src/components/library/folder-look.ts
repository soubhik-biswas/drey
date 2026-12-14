import type { FolderLook } from "./types";

export const FOLDER_COLOR_NAMES = { files: "Blue", photos: "Amber", sharing: "Green", protect: "Violet", manage: "Teal" } as const;

export const FOLDER_EMOJI = ["🧾", "🏖️", "🎓", "🏠", "🎂", "✈️", "📷", "💼"];

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

// The field holds one emoji, so whatever is typed or pasted last replaces what was there.
export function lastEmoji(text: string): string | null {
  const parts = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.trim())].map((p) => p.segment);
  const last = parts[parts.length - 1];
  return last && EMOJI.test(last) ? last : null;
}

export function lookWords(name: string, look: FolderLook | undefined): string {
  const color = look?.color ? FOLDER_COLOR_NAMES[look.color].toLowerCase() : "";
  if (color && look?.emoji) return `${name} is now ${color} with ${look.emoji}`;
  if (color) return `${name} is now ${color}`;
  if (look?.emoji) return `${name} now shows ${look.emoji}`;
  return `${name} is back to plain`;
}
