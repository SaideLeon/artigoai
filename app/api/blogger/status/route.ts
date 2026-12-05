import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import {
  BloggerTokenError,
  fetchUserBloggerBlogs,
  isSameOriginRequest,
  isValidBloggerBlogId,
  refreshBloggerAccessToken,
  type BloggerBlogSummary,
} from "@/lib/blogger";

export async function GET(req: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { authenticated: false, connected: false, blogs: [] },
        { status: 401 }
      );
    }

    const { data: row, error: dbErr } = await admin
      .from("blogger_connections")
      .select("blog_id, blog_name, refresh_token_enc, created_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (dbErr) {
      return NextResponse.json(
        {
          authenticated: true,
          connected: false,
          blogs: [],
          erro: "Não foi possível consultar a conexão do Blogger.",
        },
        { status: 500 }
      );
    }

    if (!row || !row.refresh_token_enc) {
      return NextResponse.json({
        authenticated: true,
        connected: false,
        needsReconnect: false,
        blogId: null,
        blogName: null,
        blogs: [],
      });
    }

    const fallbackBlogs: BloggerBlogSummary[] = row.blog_id
      ? [{ id: row.blog_id, name: row.blog_name || "Meu Blog" }]
      : [];

    const shouldRefreshBlogs =
      req.nextUrl.searchParams.get("refresh") === "1" || !row.blog_id;

    if (!shouldRefreshBlogs) {
      return NextResponse.json({
        authenticated: true,
        connected: true,
        needsReconnect: false,
        blogId: row.blog_id,
        blogName: row.blog_name,
        blogs: fallbackBlogs,
        createdAt: row.created_at,
      });
    }

    try {
      const refreshToken = decrypt(row.refresh_token_enc);
      const accessToken = await refreshBloggerAccessToken(refreshToken);
      const blogs = await fetchUserBloggerBlogs(accessToken);

      let activeBlogId = row.blog_id;
      let activeBlogName = row.blog_name;

      if (blogs.length > 0) {
        const matched = blogs.find((b) => b.id === row.blog_id) ?? blogs[0];
        activeBlogId = matched.id;
        activeBlogName = matched.name;

        if (activeBlogId !== row.blog_id || activeBlogName !== row.blog_name) {
          await admin
            .from("blogger_connections")
            .update({ blog_id: activeBlogId, blog_name: activeBlogName })
            .eq("user_id", user.id);
        }
      }

      return NextResponse.json({
        authenticated: true,
        connected: true,
        needsReconnect: false,
        blogId: activeBlogId,
        blogName: activeBlogName,
        blogs: blogs.length > 0 ? blogs : fallbackBlogs,
        createdAt: row.created_at,
      });
    } catch (err) {
      if (err instanceof BloggerTokenError && err.needsReconnect) {
        return NextResponse.json({
          authenticated: true,
          connected: false,
          needsReconnect: true,
          blogId: row.blog_id,
          blogName: row.blog_name,
          blogs: [],
          erro: err.message,
        });
      }

      return NextResponse.json({
        authenticated: true,
        connected: true,
        needsReconnect: false,
        blogId: row.blog_id,
        blogName: row.blog_name,
        blogs: fallbackBlogs,
        createdAt: row.created_at,
      });
    }
  } catch (e) {
    return NextResponse.json(
      {
        authenticated: false,
        connected: false,
        blogs: [],
        erro: (e as Error).message,
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ erro: "Origem não autorizada." }, { status: 403 });
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ erro: "Sessão inválida." }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      blogId?: unknown;
      blogName?: unknown;
    };

    if (!isValidBloggerBlogId(body.blogId)) {
      return NextResponse.json(
        { erro: "ID do blog inválido." },
        { status: 400 }
      );
    }

    const blogId = body.blogId.trim();
    const blogName =
      typeof body.blogName === "string" && body.blogName.trim()
        ? body.blogName.trim().slice(0, 180)
        : null;

    const { error: updateErr } = await admin
      .from("blogger_connections")
      .update({
        blog_id: blogId,
        ...(blogName ? { blog_name: blogName } : {}),
      })
      .eq("user_id", user.id);

    if (updateErr) {
      return NextResponse.json(
        { erro: "Não foi possível atualizar o blog selecionado." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, blogId, blogName });
  } catch (e) {
    return NextResponse.json(
      { erro: (e as Error).message },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ erro: "Origem não autorizada." }, { status: 403 });
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ erro: "Sessão inválida." }, { status: 401 });
    }

    const { error: delErr } = await admin
      .from("blogger_connections")
      .delete()
      .eq("user_id", user.id);

    if (delErr) {
      return NextResponse.json(
        { erro: "Não foi possível desconectar a conta do Blogger." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, connected: false });
  } catch (e) {
    return NextResponse.json(
      { erro: (e as Error).message },
      { status: 500 }
    );
  }
}
