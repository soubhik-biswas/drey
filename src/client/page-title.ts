import { useEffect, useRef } from "react";

// The part after the last " · " is this Drey's own name, which the server put there.
export function titleWith(name: string, current: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) return current;
  const cut = current.lastIndexOf(" · ");
  return cut < 0 ? `${clean} · ${current}` : `${clean}${current.slice(cut)}`;
}

// A tag or smart folder is opened inside its list page, so the tab names both.
export const withSection = (name: string | null | undefined, section: string) => (name?.trim() ? `${name.trim()} · ${section}` : null);

export function usePageTitle(name: string | null | undefined) {
  const plain = useRef<string | null>(null);
  useEffect(() => {
    if (name) {
      plain.current ??= document.title;
      document.title = titleWith(name, plain.current);
    } else if (plain.current !== null) {
      document.title = plain.current;
    }
  }, [name]);
}
