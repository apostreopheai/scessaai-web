import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Serve the existing ChatScreen route for /plugins while preserving /plugins
 * in the browser address bar. The ChatPage component decides which view to show.
 * This is a rewrite, not a separate Plugins page.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/chat";
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/plugins"],
};
