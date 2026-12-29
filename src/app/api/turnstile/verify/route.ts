import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
    if (!secret) {
      return NextResponse.json(
        { success: false, error: "Cloudflare Turnstile is not configured on the server." },
        { status: 503 },
      );
    }

    const body = (await request.json().catch(() => null)) as
      | { token?: unknown }
      | null;
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 2048) {
      return NextResponse.json(
        { success: false, error: "A valid Cloudflare verification token is required." },
        { status: 400 },
      );
    }

    const form = new FormData();
    form.set("secret", secret);
    form.set("response", token);
    const remoteIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (remoteIp) form.set("remoteip", remoteIp);

    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form, cache: "no-store" },
    );
    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: "Cloudflare verification service is unavailable." },
        { status: 502 },
      );
    }

    const result = (await response.json()) as {
      success?: boolean;
      hostname?: string;
    };
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: "Cloudflare verification failed. Please try again." },
        { status: 403 },
      );
    }

    // Cloudflare's documented dummy testing secret always returns
    // hostname="example.com". Skip hostname comparison ONLY for that exact
    // test secret in non-production; keep strict host validation for all real
    // keys and for every production deployment.
    const isLocalDummyKeyTest =
      process.env.NODE_ENV !== "production" &&
      secret === "1x0000000000000000000000000000000AA";

    if (!isLocalDummyKeyTest) {
      const requestHost = (
        request.headers.get("x-forwarded-host") || request.headers.get("host") || ""
      ).split(",")[0].trim().split(":")[0].toLowerCase();
      const verifiedHost = (result.hostname || "").toLowerCase();
      if (requestHost && verifiedHost && requestHost !== verifiedHost) {
        return NextResponse.json(
          { success: false, error: "Cloudflare verification host did not match." },
          { status: 403 },
        );
      }
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Turnstile verification error:", error);
    return NextResponse.json(
      { success: false, error: "Could not verify this browser right now." },
      { status: 500 },
    );
  }
}
