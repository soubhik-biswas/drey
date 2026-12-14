// Browsers treat "\" like "/" and drop tabs and newlines, so "/\evil.com" or "/\t/evil.com" would leave the site.
const SAME_SITE_PATH = /^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/;

export function safeNext(next: unknown, origin?: string): string {
  if (typeof next !== "string" || !SAME_SITE_PATH.test(next)) return "/";
  if (origin) {
    try {
      if (new URL(next, origin).origin !== origin) return "/";
    } catch {
      return "/";
    }
  }
  return next;
}

export const WANTED_PATH_HEADER = "x-drey-wanted-path";

// The page that was asked for, without the query the framework adds to its own background fetches.
export function wantedPath(pathname: string, search: string): string {
  const query = new URLSearchParams(search);
  query.delete("_rsc");
  const rest = query.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}

const NOT_WORTH_RETURNING_TO = /^\/(signin|setup|reset)(\/|\?|$)/;

// Where to send someone who must sign in first, remembering the page they wanted.
export function signInHref(wanted: unknown): string {
  const next = safeNext(wanted);
  if (next === "/" || next.length > 512 || NOT_WORTH_RETURNING_TO.test(next)) return "/signin";
  return `/signin?next=${encodeURIComponent(next)}`;
}
