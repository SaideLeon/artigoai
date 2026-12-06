import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import {
  applyMinimalBloggerImageCss,
  BloggerTokenError,
  fetchUserBloggerBlogs,
  isSameOriginRequest,
  isValidBloggerBlogId,
  normalizeBloggerImagesInHtml,
  publishPostToBlogger,
  refreshBloggerAccessToken,
  sanitizeBloggerHtmlContent,
  sanitizeBloggerLabels,
} from "@/lib/blogger";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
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
      return NextResponse.json(
        {
          erro: "Faça login com Google antes de publicar no Blogger.",
          code: "AUTH_REQUIRED",
        },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      title?: unknown;
      content?: unknown;
      labels?: unknown;
      blogId?: unknown;
      isDraft?: unknown;
      articleId?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { erro: "Payload inválido para publicação no Blogger." },
        { status: 400 }
      );
    }

    const title =
      typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
    const rawContent =
      typeof body.content === "string" ? body.content.trim() : "";

    if (!title) {
      return NextResponse.json(
        { erro: "O título do artigo é obrigatório para publicar no Blogger." },
        { status: 400 }
      );
    }

    if (!rawContent) {
      return NextResponse.json(
        { erro: "O conteúdo HTML do artigo está vazio." },
        { status: 400 }
      );
    }

    if (rawContent.length > 8_000_000) {
      return NextResponse.json(
        { erro: "O conteúdo do artigo excede o tamanho máximo suportado." },
        { status: 413 }
      );
    }

    const requestedBlogId = isValidBloggerBlogId(body.blogId)
      ? body.blogId.trim()
      : null;
    const isDraft = Boolean(body.isDraft);
    const labels = sanitizeBloggerLabels(body.labels);
    const articleId =
      typeof body.articleId === "string" ? body.articleId.trim() : undefined;

    const { data: conn, error: connErr } = await admin
      .from("blogger_connections")
      .select("refresh_token_enc, blog_id, blog_name")
      .eq("user_id", user.id)
      .maybeSingle();

    if (connErr) {
      return NextResponse.json(
        { erro: "Erro ao consultar a conexão do Blogger no servidor." },
        { status: 500 }
      );
    }

    if (!conn || !conn.refresh_token_enc) {
      return NextResponse.json(
        {
          erro: "Sua conta ainda não está conectada ao Google Blogger.",
          code: "BLOGGER_NOT_CONNECTED",
        },
        { status: 400 }
      );
    }

    const refreshToken = decrypt(conn.refresh_token_enc);
    const accessToken = await refreshBloggerAccessToken(refreshToken);

    let targetBlogId = requestedBlogId || conn.blog_id || "";
    let targetBlogName = conn.blog_name || "";

    if (!targetBlogId) {
      const blogs = await fetchUserBloggerBlogs(accessToken);
      if (blogs.length === 0) {
        return NextResponse.json(
          {
            erro: "Nenhum blog encontrado nesta conta do Google Blogger. Crie um blog no Blogger antes de publicar.",
            code: "BLOGGER_NO_BLOG",
          },
          { status: 400 }
        );
      }
      targetBlogId = blogs[0].id;
      targetBlogName = blogs[0].name;

      await admin
        .from("blogger_connections")
        .update({ blog_id: targetBlogId, blog_name: targetBlogName })
        .eq("user_id", user.id);
    }

    const sanitizedHtml = sanitizeBloggerHtmlContent(rawContent);
    const normalizedHtml = applyMinimalBloggerImageCss(
      await normalizeBloggerImagesInHtml(sanitizedHtml, user.id, articleId)
    );

    const publishedPost = await publishPostToBlogger({
      accessToken,
      blogId: targetBlogId,
      title,
      content: normalizedHtml,
      labels,
      isDraft,
    });

    return NextResponse.json({
      ok: true,
      id: publishedPost.id,
      url: publishedPost.url,
      title: publishedPost.title,
      status: publishedPost.status,
      published: publishedPost.published,
      blogId: targetBlogId,
      blogName: targetBlogName || undefined,
      isDraft,
    });
  } catch (err) {
    if (err instanceof BloggerTokenError) {
      return NextResponse.json(
        {
          erro: err.message,
          code: err.needsReconnect
            ? "BLOGGER_RECONNECT_REQUIRED"
            : "BLOGGER_ERROR",
        },
        { status: err.status }
      );
    }

    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro inesperado ao publicar no Blogger.",
      },
      { status: 500 }
    );
  }
}
