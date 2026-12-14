import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { WANTED_PATH_HEADER, wantedPath } from "@/client/redirect";
import { policyMode, securityHeaders } from "@/lib/security-headers";

export function proxy(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const built = securityHeaders({
    nonce: randomBytes(18).toString("base64"),
    dev: process.env.NODE_ENV === "development",
    https: (forwarded ?? request.nextUrl.protocol.replace(":", "")) === "https",
    host: request.headers.get("x-forwarded-host")?.split(",")[0].trim() || request.headers.get("host") || "",
    publicUrl: process.env.DREY_PUBLIC_URL,
    mode: policyMode(process.env.DREY_CSP),
  });

  const headers = new Headers(request.headers);
  // Whatever the browser sent under these names is dropped: only this file may set them.
  headers.delete("content-security-policy");
  headers.delete("content-security-policy-report-only");
  for (const [name, value] of Object.entries(built.request)) headers.set(name, value);
  headers.set(WANTED_PATH_HEADER, wantedPath(request.nextUrl.pathname, request.nextUrl.search));

  const response = NextResponse.next({ request: { headers } });
  for (const [name, value] of Object.entries(built.response)) response.headers.set(name, value);
  return response;
}

// Calls to the API are left out: a request that passes through here has its body held in memory and cut at 10 MB.
export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|sw.js|manifest.webmanifest|icons.svg|icon.svg|icon-|favicon|apple-touch-icon|mascot/).*)"],
};
