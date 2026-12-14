const shown = new Set<string>();
const REMEMBERED = 4000;

// A picture that is already loaded, or was shown earlier in this visit, appears at once.
export function softImage(el: HTMLImageElement | null) {
  if (!el || el.complete || shown.has(el.src)) return;
  el.style.opacity = "0";
  const settle = (e: Event) => {
    el.style.opacity = "";
    if (e.type !== "load") return;
    if (shown.size >= REMEMBERED) shown.clear();
    shown.add(el.src);
    const css = getComputedStyle(el);
    el.animate(
      { opacity: [0, 1] },
      { duration: parseFloat(css.getPropertyValue("--duration-base")) || 200, easing: css.getPropertyValue("--ease-drey").trim() || "ease-out" },
    );
  };
  el.addEventListener("load", settle, { once: true });
  el.addEventListener("error", settle, { once: true });
}
