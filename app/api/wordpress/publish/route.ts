import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import {
  applyMinimalWordPressImageCss,
  assertSafeWordPressSiteUrl,
  buildWordPressAuthHeader,
  isSameOriginRequest,
  normalizeWordPressScheduleDate,
  publishPostToWordPress,
  resolveWordPressTaxonomyIds,
  sanitizeWordPressHtmlContent,
  sanitizeWordPressTerms,
  uploadWordPressImagesInHtml,
  WordPressApiError,
  type WordPressPostStatus,
} from "@/lib/wordpress";

export const maxDuration = 60;

const ALLOWED_STATUSES = new Set<WordPressPostStatus>([
  "publish",
  "draft",
  "future",
]);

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
          erro: "Faça login com Google antes de publicar no WordPress.",
          code: "AUTH_REQUIRED",
        },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      title?: unknown;
      content?: unknown;
      status?: unknown;
      scheduledDate?: unknown;
      tags?: unknown;
      categories?: unknown;
      articleId?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { erro: "Payload inválido para publicação no WordPress." },
        { status: 400 }
      );
    }

    const title =
      typeof body.title === "string" ? body.title.trim().slice(0, 300) : "";
    const rawContent =
      typeof body.content === "string" ? body.content.trim() : "";

    if (!title) {
      return NextResponse.json(
        { erro: "O título do artigo é obrigatório para publicar no WordPress." },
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

    const rawStatus =
      typeof body.status === "string"
        ? (body.status.trim().toLowerCase() as WordPressPostStatus)
        : "draft";
    const status: WordPressPostStatus = ALLOWED_STATUSES.has(rawStatus)
      ? rawStatus
      : "draft";

    const scheduledDate =
      status === "future"
        ? normalizeWordPressScheduleDate(body.scheduledDate)
        : undefined;

    const tags = sanitizeWordPressTerms(body.tags);
    const categories = sanitizeWordPressTerms(body.categories);

    const { data: conn, error: connErr } = await admin
      .from("wordpress_connections")
      .select("site_url, site_name, username, app_password_enc")
      .eq("user_id", user.id)
      .maybeSingle();

    if (connErr) {
      return NextResponse.json(
        { erro: "Erro ao consultar a conexão do WordPress no servidor." },
        { status: 500 }
      );
    }

    if (
      !conn ||
      !conn.app_password_enc ||
      !conn.site_url ||
      !conn.username
    ) {
      return NextResponse.json(
        {
          erro: "Sua conta ainda não está conectada a um site WordPress.",
          code: "WORDPRESS_NOT_CONNECTED",
        },
        { status: 400 }
      );
    }

    const safeSiteUrl = await assertSafeWordPressSiteUrl(conn.site_url);
    const appPassword = decrypt(conn.app_password_enc);
    const authHeader = buildWordPressAuthHeader(conn.username, appPassword);

    const sanitizedHtml = sanitizeWordPressHtmlContent(rawContent);

    const [mediaResult, categoryIds, tagIds] = await Promise.all([
      uploadWordPressImagesInHtml({
        html: sanitizedHtml,
        siteUrl: safeSiteUrl,
        authHeader,
        articleSlugHint: title,
      }),
      resolveWordPressTaxonomyIds({
        siteUrl: safeSiteUrl,
        authHeader,
        taxonomy: "categories",
        names: categories,
      }),
      resolveWordPressTaxonomyIds({
        siteUrl: safeSiteUrl,
        authHeader,
        taxonomy: "tags",
        names: tags,
      }),
    ]);

    const finalHtml = applyMinimalWordPressImageCss(mediaResult.html);

    const publishedPost = await publishPostToWordPress({
      siteUrl: safeSiteUrl,
      authHeader,
      title,
      content: finalHtml,
      status,
      scheduledDate,
      categoryIds,
      tagIds,
      featuredMediaId: mediaResult.featuredMediaId,
    });

    return NextResponse.json({
      ok: true,
      id: publishedPost.id,
      url: publishedPost.url,
      title: publishedPost.title,
      status: publishedPost.status,
      date: publishedPost.date,
      uploadedImages: mediaResult.uploadedCount,
      siteName: conn.site_name || safeSiteUrl,
    });
  } catch (err) {
    if (err instanceof WordPressApiError) {
      return NextResponse.json(
        { erro: err.message, code: err.code },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro inesperado ao publicar no WordPress.",
      },
      { status: 500 }
    );
  }
}
