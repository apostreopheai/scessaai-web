
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();

  url.pathname = "/chat";

  return NextResponse.rewrite(url);
}

export const config = {
  matcher: [
    "/plugins/:path*",
    "/library/:path*",
    "/images/:path*",
    "/projects/:path*",
  ],
};
