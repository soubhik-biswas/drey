export type ThemeChoice = "auto" | "light" | "dark";
export type Density = "comfortable" | "compact";

const THEME_KEY = "drey-theme";
const DENSITY_KEY = "drey-density";
const EVENT = "drey-theme-change";

export const THEME_COLORS = { light: "#F7F5F0", dark: "#0F131A" } as const;

export const themeBootScript = `(function(){try{var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")d.setAttribute("data-theme",t);if(localStorage.getItem("${DENSITY_KEY}")==="compact")d.setAttribute("data-density","compact")}catch(e){}})();`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

export function getTheme(): ThemeChoice {
  const t = read(THEME_KEY);
  return t === "light" || t === "dark" ? t : "auto";
}

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolvedTheme(choice: ThemeChoice = getTheme()): "light" | "dark" {
  if (choice === "auto") return systemPrefersDark() ? "dark" : "light";
  return choice;
}

function syncThemeColor(choice: ThemeChoice) {
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    const media = meta.dataset.media ?? meta.getAttribute("media") ?? "";
    if (meta.dataset.media === undefined) meta.dataset.media = media;
    if (choice === "auto") {
      if (media) meta.setAttribute("media", media);
      meta.content = media.includes("dark") ? THEME_COLORS.dark : THEME_COLORS.light;
    } else {
      meta.removeAttribute("media");
      meta.content = THEME_COLORS[choice];
    }
  });
}

export function applyTheme(choice: ThemeChoice) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (choice === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  syncThemeColor(choice);
}

export function setTheme(choice: ThemeChoice) {
  write(THEME_KEY, choice === "auto" ? null : choice);
  const run = () => applyTheme(choice);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!reduce && doc.startViewTransition) doc.startViewTransition(run);
  else run();
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function getDensity(): Density {
  return read(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
}

export function setDensity(density: Density) {
  write(DENSITY_KEY, density === "compact" ? "compact" : null);
  if (density === "compact") document.documentElement.setAttribute("data-density", "compact");
  else document.documentElement.removeAttribute("data-density");
  window.dispatchEvent(new CustomEvent(EVENT));
}

// Calls back when the choice changes here, in another tab, or when the system scheme flips.
export function subscribeTheme(callback: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_KEY) applyTheme(getTheme());
    if (e.key === DENSITY_KEY) document.documentElement.toggleAttribute("data-density", false);
    if (e.key === DENSITY_KEY && getDensity() === "compact") document.documentElement.setAttribute("data-density", "compact");
    if (e.key === THEME_KEY || e.key === DENSITY_KEY) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", callback);
  };
}
