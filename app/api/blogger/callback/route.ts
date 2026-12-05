import { timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";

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
    sameSite: isHttps ? "none" : "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function GET(req: NextRequest) {
  const fail = () => {
    const res = NextResponse.redirect(new URL("/studio?blogger=erro", req.url));
    clearStateCookie(res, req);
    return res;
  };

  try {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const cookieState = req.cookies.get(STATE_COOKIE_NAME)?.value;

    if (!code || !statesMatch(state, cookieState)) {
      return fail();
    }

    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return fail();
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    const redirectUri =
      process.env.BLOGGER_REDIRECT_URI?.trim() ||
      new URL("/api/blogger/callback", req.url).toString();

    if (!clientId || !clientSecret) {
      return fail();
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
      return fail();
    }

    const tok = (await tokenRes.json()) as {
      access_token?: unknown;
      refresh_token?: unknown;
    };

    if (
      typeof tok?.refresh_token !== "string" ||
      !tok.refresh_token ||
      typeof tok?.access_token !== "string" ||
      !tok.access_token
    ) {
      return fail();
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
    }

    const { error: upsertError } = await admin
      .from("blogger_connections")
      .upsert(
        {
          user_id: user.id,
          refresh_token_enc: encrypt(tok.refresh_token),
          blog_id: blogId,
          blog_name: blogName,
        },
        { onConflict: "user_id" }
      );

    if (upsertError) {
      return fail();
    }

    const okRes = NextResponse.redirect(new URL("/studio?blogger=ok", req.url));
    clearStateCookie(okRes, req);
    return okRes;
  } catch {
    return fail();
  }
}
