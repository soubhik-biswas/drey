export type Shape = { w: number; h: number };

const shapes = new Map<string, Shape>();
const REMEMBERED = 2000;

const address = (src: string) => {
  try {
    return new URL(src, typeof location === "undefined" ? "http://drey" : location.href).href;
  } catch {
    return src;
  }
};

export function noteShape(src: string | null | undefined, w: number, h: number) {
  if (!src || !(w > 0 && h > 0)) return;
  if (shapes.size >= REMEMBERED) shapes.clear();
  shapes.set(address(src), { w, h });
}

export const shapeOf = (src: string | null | undefined): Shape | null => (src ? (shapes.get(address(src)) ?? null) : null);

export function noteImage(img: HTMLImageElement | null | undefined) {
  if (img?.complete && img.naturalWidth > 0) noteShape(img.currentSrc || img.src, img.naturalWidth, img.naturalHeight);
}

// Settles once the picture can be drawn without a blank frame, or when the wait is up, whichever comes first.
export function look(src: string, wait = 1200): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  return new Promise((done) => {
    const img = new Image();
    const timer = setTimeout(done, wait);
    const end = () => {
      clearTimeout(timer);
      noteImage(img);
      done();
    };
    img.src = src;
    if (typeof img.decode === "function") img.decode().then(end, end);
    else (img.onload = end), (img.onerror = end);
  });
}
