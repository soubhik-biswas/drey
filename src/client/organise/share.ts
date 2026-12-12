"use client";

import { validatePack } from "@/lib/organise/schema";
import type { RulePack } from "@/lib/organise/types";

const MAX_LINK_BYTES = 16_000;

function toBase64Url(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// The pack rides in the URL fragment, which browsers never send to the server.
export function packLink(pack: RulePack): string | null {
  const encoded = toBase64Url(JSON.stringify(pack));
  if (encoded.length > MAX_LINK_BYTES) return null;
  return `${location.origin}/organise#pack=${encoded}`;
}

export function packFromHash(hash: string): { pack: RulePack } | { errors: string[] } | null {
  const m = /(?:^#|&)pack=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return null;
  if (m[1].length > MAX_LINK_BYTES) return { errors: ["This rule link is too long to be a rule pack."] };
  try {
    const v = validatePack(JSON.parse(fromBase64Url(m[1])));
    return v.ok ? { pack: v.value } : { errors: v.errors };
  } catch {
    return { errors: ["This rule link is damaged. Ask for the link again."] };
  }
}

export async function packFromFile(file: File): Promise<{ pack: RulePack } | { errors: string[] }> {
  if (file.size > 200_000) return { errors: ["That file is too big to be a rule pack."] };
  try {
    const v = validatePack(JSON.parse(await file.text()));
    return v.ok ? { pack: v.value } : { errors: v.errors };
  } catch {
    return { errors: ["That file isn't a rule pack. Rule packs are .json files saved from Smart Organise."] };
  }
}

export function downloadPack(pack: RulePack) {
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${pack.name.replace(/[\\/:*?"<>|]/g, "-") || "Rules"}.drey-rules.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
