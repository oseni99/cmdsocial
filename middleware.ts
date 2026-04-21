import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getCanonicalAppRedirectUrl } from "@/lib/auth/canonical-host";

export function middleware(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.next();
  }

  const canonicalRedirectUrl = getCanonicalAppRedirectUrl(request.url);

  if (canonicalRedirectUrl) {
    return NextResponse.redirect(canonicalRedirectUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next|favicon.ico).*)"],
};
