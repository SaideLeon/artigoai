import type { NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";

export type BloggerBlogSummary = {
  id: string;
  name: string;
  url?: string;
};

export type BloggerPublishResult = {
  id: string;
  url: string;
  title: string;
  status: string;
  published?: string;
};

export class BloggerTokenError extends Error {
  needsReconnect: boolean;
  status: number;

  constructor(message: string, needsReconnect = false, status = 400) {
    super(message);
    this.name = "BloggerTokenError";
    this.needsReconnect = needsReconnect;
    this.status = status;
  }
}

const ARTICLE_IMAGES_BUCKET = "article-images";

export function isValidBloggerBlogId(blogId: unknown): blogId is string {
  return (
    typeof blogId === "string" &&
    /^[0-9A-Za-z_-]{1,64}$/.test(blogId.trim())
  );
}

export function sanitizeBloggerLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tag = item
      .replace(/,/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(tag);
    if (cleaned.length >= 20) break;
  }

  return cleaned;
}

export const BLOGGER_MINIMAL_IMAGE_STYLE =
  "display:block;max-width:100%;width:auto;height:auto;max-height:420px;margin:1rem auto;border-radius:8px;object-fit:contain";

export function applyMinimalBloggerImageCss(html: string): string {
  return String(html ?? "").replace(/<img\b([^>]*)>/gi, (_full, rawAttrs: string) => {
    let attrs = rawAttrs
      .replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    const selfClosing = /\/\s*$/.test(attrs);
    attrs = attrs.replace(/\/\s*$/, "").trimEnd();
    return `<img${attrs} style="${BLOGGER_MINIMAL_IMAGE_STYLE}"${selfClosing ? " /" : ""}>`;
  });
}

export function sanitizeBloggerHtmlContent(html: string): string {
  return String(html ?? "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<(object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\b(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2')
    .trim();
}

export function isSameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const forwardedHost = req.headers.get("x-forwarded-host");
  const host = req.headers.get("host");
  const expectedHost = (forwardedHost || host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (!expectedHost) return true;
  return originHost === expectedHost;
}

function convertSignedStorageUrlToPublic(rawUrl: string): string | null {
  const match = new RegExp(
    `^https?://[^/]+/storage/v1/object/sign/${ARTICLE_IMAGES_BUCKET}/([^?#]+)`
  ).exec(rawUrl.trim());
  if (!match?.[1]) return null;

  let path = match[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Mantém original se falhar decode
  }

  try {
    const { data } = admin.storage.from(ARTICLE_IMAGES_BUCKET).getPublicUrl(path);
    if (data?.publicUrl) return data.publicUrl;
  } catch {
    // Fallback por URL direta caso env não esteja inicializada em testes unitários
  }

  return rawUrl.split("?")[0].replace("/object/sign/", "/object/public/");
}

function parseImageDataUri(
  dataUri: string
): { buffer: Buffer; mime: string; ext: string } | null {
  const match =
    /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(
      dataUri.trim()
    );
  if (!match) return null;
  const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
    return null;
  }
  const ext =
    mime === "image/jpeg"
      ? "jpg"
      : mime === "image/webp"
      ? "webp"
      : mime === "image/gif"
      ? "gif"
      : "png";
  return { buffer, mime, ext };
}

/**
 * Garante que todas as imagens no HTML publicado no Blogger sejam URLs HTTPS
 * públicas permanentes (convertendo URLs assinadas temporárias e subindo
 * imagens data:image/... pendentes para o bucket público).
 */
export async function normalizeBloggerImagesInHtml(
  html: string,
  userId: string,
  articleId?: string
): Promise<string> {
  const srcRegex = /(<img\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2/gi;
  const matches = Array.from(html.matchAll(srcRegex));
  if (matches.length === 0) return html;

  const safeFolder =
    (articleId || `blogger-${Date.now()}`)
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .slice(0, 80) || "blogger";

  const replacements = new Map<string, string>();
  let uploadCounter = 0;

  for (const m of matches) {
    const originalSrc = m[3];
    if (!originalSrc || replacements.has(originalSrc)) continue;

    if (originalSrc.includes(`/storage/v1/object/sign/${ARTICLE_IMAGES_BUCKET}/`)) {
      const publicUrl = convertSignedStorageUrlToPublic(originalSrc);
      if (publicUrl) {
        replacements.set(originalSrc, publicUrl);
      }
      continue;
    }

    if (originalSrc.startsWith("data:image/")) {
      const parsed = parseImageDataUri(originalSrc);
      if (!parsed) continue;
      try {
        uploadCounter += 1;
        const path = `${userId}/${safeFolder}/blogger-${Date.now()}-${uploadCounter}.${parsed.ext}`;
        const { error: uploadErr } = await admin.storage
          .from(ARTICLE_IMAGES_BUCKET)
          .upload(path, parsed.buffer, {
            contentType: parsed.mime,
            cacheControl: "31536000",
            upsert: false,
          });
        if (!uploadErr) {
          const { data } = admin.storage
            .from(ARTICLE_IMAGES_BUCKET)
            .getPublicUrl(path);
          if (data?.publicUrl) {
            replacements.set(originalSrc, data.publicUrl);
          }
        }
      } catch {
        // Mantém fallback original caso storage falhe
      }
    }
  }

  if (replacements.size === 0) return html;

  return html.replace(
    srcRegex,
    (full, prefix: string, quote: string, src: string) => {
      const nextSrc = replacements.get(src);
      return nextSrc ? `${prefix}${quote}${nextSrc}${quote}` : full;
    }
  );
}

export async function refreshBloggerAccessToken(
  refreshToken: string
): Promise<string> {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? "")
    .trim()
    .replace(/^["']|["']$/g, "");
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "")
    .trim()
    .replace(/^["']|["']$/g, "");

  if (!clientId || !clientSecret) {
    throw new BloggerTokenError(
      "Credenciais OAuth do Google Blogger não configuradas no servidor.",
      false,
      500
    );
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    access_token?: unknown;
    error?: unknown;
    error_description?: unknown;
  };

  if (!res.ok || typeof payload.access_token !== "string" || !payload.access_token) {
    const errCode = typeof payload.error === "string" ? payload.error : "";
    const needsReconnect =
      errCode === "invalid_grant" || res.status === 400 || res.status === 401;
    throw new BloggerTokenError(
      needsReconnect
        ? "A autorização com o Google Blogger expirou ou foi revogada. Reconecte sua conta."
        : "Não foi possível renovar o acesso ao Google Blogger.",
      needsReconnect,
      needsReconnect ? 401 : 502
    );
  }

  return payload.access_token;
}

export async function fetchUserBloggerBlogs(
  accessToken: string
): Promise<BloggerBlogSummary[]> {
  const res = await fetch(
    "https://www.googleapis.com/blogger/v3/users/self/blogs",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    }
  );

  if (!res.ok) {
    throw new BloggerTokenError(
      "Não foi possível obter a lista de blogs da sua conta Blogger.",
      res.status === 401,
      res.status === 401 ? 401 : 502
    );
  }

  const data = (await res.json()) as {
    items?: Array<{ id?: unknown; name?: unknown; url?: unknown }>;
  };

  if (!Array.isArray(data.items)) return [];

  return data.items
    .filter(
      (item): item is { id: string; name?: unknown; url?: unknown } =>
        isValidBloggerBlogId(item?.id)
    )
    .map((item) => ({
      id: item.id.trim(),
      name:
        typeof item.name === "string" && item.name.trim()
          ? item.name.trim()
          : `Blog ${item.id}`,
      url:
        typeof item.url === "string" && /^https?:\/\//i.test(item.url)
          ? item.url
          : undefined,
    }));
}

export async function publishPostToBlogger(params: {
  accessToken: string;
  blogId: string;
  title: string;
  content: string;
  labels: string[];
  isDraft: boolean;
}): Promise<BloggerPublishResult> {
  const { accessToken, blogId, title, content, labels, isDraft } = params;
  if (!isValidBloggerBlogId(blogId)) {
    throw new BloggerTokenError("ID do blog Blogger inválido.", false, 400);
  }

  const endpoint = new URL(
    `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(
      blogId.trim()
    )}/posts/`
  );
  endpoint.searchParams.set("isDraft", isDraft ? "true" : "false");

  const body: Record<string, unknown> = {
    kind: "blogger#post",
    title,
    content,
  };
  if (labels.length > 0) {
    body.labels = labels;
  }

  const res = await fetch(endpoint.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    id?: unknown;
    url?: unknown;
    title?: unknown;
    status?: unknown;
    published?: unknown;
    error?: { message?: unknown; code?: unknown };
  };

  if (!res.ok || typeof payload.id !== "string") {
    const apiMsg =
      typeof payload.error?.message === "string"
        ? payload.error.message
        : `Erro HTTP ${res.status}`;
    const needsReconnect = res.status === 401;
    throw new BloggerTokenError(
      `Falha ao publicar no Blogger: ${apiMsg}`,
      needsReconnect,
      needsReconnect ? 401 : 502
    );
  }

  return {
    id: payload.id,
    url: typeof payload.url === "string" ? payload.url : "",
    title: typeof payload.title === "string" ? payload.title : title,
    status:
      typeof payload.status === "string"
        ? payload.status
        : isDraft
        ? "DRAFT"
        : "LIVE",
    published:
      typeof payload.published === "string" ? payload.published : undefined,
  };
}
