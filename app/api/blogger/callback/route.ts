import { timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";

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

function statesMatch(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function clearStateCookie(res: NextResponse, req: NextRequest) {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(STATE_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const fail = (reason: string) => {
    const res = NextResponse.redirect(
      new URL(
        `/studio?blogger=erro&reason=${encodeURIComponent(reason)}`,
        origin
      )
    );
    clearStateCookie(res, req);
    return res;
  };

  try {
    const url = new URL(req.url);
    const oauthError = url.searchParams.get("error");
    if (oauthError) {
      console.error("[Blogger callback] Google OAuth error:", oauthError);
      if (oauthError === "access_denied") return fail("google_denied");
      if (oauthError === "org_internal") return fail("google_org_internal");
      if (oauthError === "redirect_uri_mismatch") {
        return fail("token_redirect_uri_mismatch");
      }
      const safeOauthError = oauthError
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 60);
      return fail(`google_${safeOauthError || "oauth"}`);
    }

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const cookieStore = await cookies();
    const cookieState =
      cookieStore.get(STATE_COOKIE_NAME)?.value ??
      req.cookies.get(STATE_COOKIE_NAME)?.value;

    if (!code) {
      return fail("missing_code");
    }
    if (!cookieState) {
      return fail("state_missing");
    }
    if (!statesMatch(state, cookieState)) {
      return fail("state_mismatch");
    }

    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return fail("auth");
    }

    const clientId = cleanEnv(process.env.GOOGLE_CLIENT_ID);
    const clientSecret = cleanEnv(process.env.GOOGLE_CLIENT_SECRET);
    const redirectUri =
      cleanEnv(process.env.BLOGGER_REDIRECT_URI) ||
      new URL("/api/blogger/callback", origin).toString();

    if (!clientId || !clientSecret) {
      return fail("env_oauth");
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      let tokenErrCode = "token_exchange";
      try {
        const errPayload = (await tokenRes.json()) as {
          error?: unknown;
          error_description?: unknown;
        };
        const gErr = typeof errPayload.error === "string" ? errPayload.error : "";
        console.error(
          "[Blogger callback] token exchange failed:",
          tokenRes.status,
          gErr,
          typeof errPayload.error_description === "string"
            ? errPayload.error_description
            : ""
        );
        if (gErr === "redirect_uri_mismatch") {
          tokenErrCode = "token_redirect_uri_mismatch";
        } else if (gErr === "invalid_client") {
          tokenErrCode = "token_invalid_client";
        } else if (gErr === "invalid_grant") {
          tokenErrCode = "token_invalid_grant";
        }
      } catch {
        console.error("[Blogger callback] token exchange HTTP", tokenRes.status);
      }
      return fail(tokenErrCode);
    }

    const tok = (await tokenRes.json()) as {
      access_token?: unknown;
      refresh_token?: unknown;
    };

    if (typeof tok?.access_token !== "string" || !tok.access_token) {
      return fail("token_exchange");
    }

    let refreshTokenEnc: string | null = null;
    if (typeof tok?.refresh_token === "string" && tok.refresh_token) {
      try {
        refreshTokenEnc = encrypt(tok.refresh_token);
      } catch (err) {
        console.error("[Blogger callback] encrypt error:", (err as Error)?.message);
        return fail("env_encryption");
      }
    } else {
      // Caso o Google não reenvie refresh_token numa reconexão, tenta manter o existente
      try {
        const { data: existing } = await admin
          .from("blogger_connections")
          .select("refresh_token_enc")
          .eq("user_id", user.id)
          .maybeSingle();
        if (
          existing &&
          typeof existing.refresh_token_enc === "string" &&
          existing.refresh_token_enc
        ) {
          refreshTokenEnc = existing.refresh_token_enc;
        }
      } catch {
        // Ignora e segue para retornar erro específico abaixo
      }
    }

    if (!refreshTokenEnc) {
      return fail("no_refresh_token");
    }

    let blogId: string | null = null;
    let blogName: string | null = null;

    const blogsRes = await fetch(
      "https://www.googleapis.com/blogger/v3/users/self/blogs",
      {
        headers: { Authorization: `Bearer ${tok.access_token}` },
      }
    );

    if (blogsRes.ok) {
      const blogs = (await blogsRes.json()) as {
        items?: Array<{ id?: unknown; name?: unknown }>;
      };
      const firstBlog = Array.isArray(blogs?.items) ? blogs.items[0] : undefined;
      if (typeof firstBlog?.id === "string" && firstBlog.id) {
        blogId = firstBlog.id;
      }
      if (typeof firstBlog?.name === "string" && firstBlog.name) {
        blogName = firstBlog.name;
      }
    } else {
      console.warn(
        "[Blogger callback] /users/self/blogs returned HTTP",
        blogsRes.status
      );
    }

    let upsertError: { code?: string; message?: string } | null = null;
    try {
      const result = await admin
        .from("blogger_connections")
        .upsert(
          {
            user_id: user.id,
            refresh_token_enc: refreshTokenEnc,
            blog_id: blogId,
            blog_name: blogName,
          },
          { onConflict: "user_id" }
        );
      upsertError = result.error;
    } catch (err) {
      console.error("[Blogger callback] admin client error:", (err as Error)?.message);
      return fail("env_supabase_admin");
    }

    if (upsertError) {
      console.error(
        "[Blogger callback] DB upsert error:",
        upsertError.code,
        upsertError.message
      );
      const msg = `${upsertError.code ?? ""} ${upsertError.message ?? ""}`.toLowerCase();
      if (
        upsertError.code === "42P01" ||
        upsertError.code === "PGRST205" ||
        msg.includes("does not exist") ||
        msg.includes("schema cache")
      ) {
        return fail("db_table_missing");
      }
      return fail("db_upsert");
    }

    const okRes = NextResponse.redirect(new URL("/studio?blogger=ok", origin));
    clearStateCookie(okRes, req);
    return okRes;
  } catch (err) {
    console.error("[Blogger callback] unexpected error:", (err as Error)?.message ?? err);
    return fail("erro_interno");
  }
}
