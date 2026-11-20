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
