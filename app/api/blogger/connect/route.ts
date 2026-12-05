import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const BLOGGER_SCOPE = "https://www.googleapis.com/auth/blogger";
const STATE_COOKIE_NAME = "blogger_state";

function isHttpsRequest(req: NextRequest): boolean {
  const hostname = req.nextUrl.hostname;
  return (
    req.headers.get("x-forwarded-proto") === "https" ||
    req.nextUrl.protocol === "https:" ||
    (process.env.NODE_ENV === "production" &&
      hostname !== "localhost" &&
      hostname !== "127.0.0.1")
  );
}

export async function GET(req: NextRequest) {
  const fail = (reason = "erro") =>
    NextResponse.redirect(
      new URL(`/studio?blogger=${encodeURIComponent(reason)}`, req.url)
    );

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return fail("erro");
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      return fail("erro");
    }

    const redirectUri =
      process.env.BLOGGER_REDIRECT_URI?.trim() ||
      new URL("/api/blogger/callback", req.url).toString();

    const state = randomBytes(32).toString("hex");
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: BLOGGER_SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });

    const authUrl = `${GOOGLE_AUTH_URL}?${params.toString()}`;
    const res = NextResponse.redirect(authUrl);
    const isHttps = isHttpsRequest(req);

    res.cookies.set(STATE_COOKIE_NAME, state, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      path: "/",
      maxAge: 600,
    });

    return res;
  } catch {
    return fail("erro");
  }
}
