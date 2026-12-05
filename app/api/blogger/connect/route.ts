import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { encrypt } from "@/lib/crypto";
import { createClient } from "@/utils/supabase/server";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const BLOGGER_SCOPE = "https://www.googleapis.com/auth/blogger";
const STATE_COOKIE_NAME = "blogger_state";

function cleanEnv(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "");
}

function isHttpsRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const hostname =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim() ||
    req.nextUrl.hostname;
  return (
    forwardedProto === "https" ||
    req.nextUrl.protocol === "https:" ||
    (process.env.NODE_ENV === "production" &&
      !hostname.startsWith("localhost") &&
      !hostname.startsWith("127.0.0.1"))
  );
}

function getPublicOrigin(req: NextRequest): string {
  const forwardedHost = req.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const isHttps = isHttpsRequest(req);
  if (host) {
    return `${isHttps ? "https" : "http"}://${host}`;
  }
  return req.nextUrl.origin;
}

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const fail = (reason: string) =>
    NextResponse.redirect(
      new URL(`/studio?blogger=erro&reason=${encodeURIComponent(reason)}`, origin)
    );

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return fail("auth");
    }

    const clientId = cleanEnv(process.env.GOOGLE_CLIENT_ID);
    const clientSecret = cleanEnv(process.env.GOOGLE_CLIENT_SECRET);
    if (!clientId || !clientSecret) {
      return fail("env_oauth");
    }

    const serviceRoleKey =
      cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
      cleanEnv(process.env.SUPABASE_SECRET_KEY);
    if (!serviceRoleKey) {
      return fail("env_supabase_admin");
    }

    try {
      encrypt("preflight");
    } catch {
      return fail("env_encryption");
    }

    const redirectUri =
      cleanEnv(process.env.BLOGGER_REDIRECT_URI) ||
      new URL("/api/blogger/callback", origin).toString();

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
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return res;
  } catch (err) {
    console.error("[Blogger connect] error:", (err as Error)?.message ?? err);
    return fail("erro_interno");
  }
}
