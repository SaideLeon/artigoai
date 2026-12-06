import dns from "node:dns/promises";
import net from "node:net";
import {
  applyMinimalBloggerImageCss,
  isSameOriginRequest,
  sanitizeBloggerHtmlContent,
  sanitizeBloggerLabels,
} from "@/lib/blogger";
import { assertSafeExternalUrl } from "@/lib/link-scraper";
import { admin } from "@/lib/supabase/admin";

export type WordPressPostStatus = "publish" | "draft" | "future";

export type WordPressCategorySummary = {
  id: number;
  name: string;
  slug?: string;
};

export type WordPressConnectionVerifyResult = {
  siteUrl: string;
  siteName: string;
  username: string;
  wpUser: {
    id: number;
    name: string;
    slug?: string;
  };
  categories: WordPressCategorySummary[];
};

export type WordPressPublishResult = {
  id: number;
  url: string;
  title: string;
  status: string;
  date?: string;
};

export class WordPressApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "WORDPRESS_ERROR") {
    super(message);
    this.name = "WordPressApiError";
    this.status = status;
    this.code = code;
  }
}

const ARTICLE_IMAGES_BUCKET = "article-images";
const WP_FETCH_TIMEOUT_MS = 12000;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
  "0.0.0.0",
]);

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const clean = ip.toLowerCase().split("%")[0];
  if (clean === "::" || clean === "::1") return true;
  if (clean.startsWith("::ffff:")) {
    const rest = clean.slice(7);
    if (net.isIPv4(rest)) return isBlockedIpv4(rest);
    const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isBlockedIpv4(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
      );
    }
  }
  if (clean.startsWith("fc") || clean.startsWith("fd")) return true;
  if (/^fe[89ab]/.test(clean)) return true;
  if (clean.startsWith("ff")) return true;
  return false;
}

function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

/**
 * Normaliza e valida URL de site WordPress.org:
 * - Exige protocolo https:// (requisito nativo das Application Passwords do WP)
 * - Rejeita credenciais na URL, portas inválidas, localhost e IPs internos/privados após resolução DNS
 */
export function normalizeWordPressSiteInput(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new WordPressApiError(
      "Informe o endereço do seu site WordPress (ex.: https://meublog.com.br).",
      400,
      "WP_INVALID_URL"
    );
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new WordPressApiError(
      "Endereço do site WordPress inválido.",
      400,
      "WP_INVALID_URL"
    );
  }

  if (parsed.protocol !== "https:") {
    throw new WordPressApiError(
      "O WordPress exige HTTPS válido (https://) para utilizar palavras-passe de aplicação.",
      400,
      "WP_HTTPS_REQUIRED"
    );
  }

  if (parsed.username || parsed.password) {
    throw new WordPressApiError(
      "Não inclua utilizador ou senha diretamente na URL do site.",
      400,
      "WP_INVALID_URL"
    );
  }

  // Remove sufixos comuns se o utilizador colou /wp-admin ou /wp-json por engano
  let cleanPath = parsed.pathname.replace(/\/+$/, "");
  cleanPath = cleanPath
    .replace(/\/wp-json(?:\/.*)?$/i, "")
    .replace(/\/wp-admin(?:\/.*)?$/i, "")
    .replace(/\/wp-login\.php$/i, "");

  return `${parsed.origin}${cleanPath}`.replace(/\/+$/, "");
}

export async function assertSafeWordPressSiteUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeWordPressSiteInput(rawUrl);
  const parsed = new URL(normalized);
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");

  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new WordPressApiError(
      "Endereços locais ou internos não são permitidos.",
      400,
      "WP_BLOCKED_HOST"
    );
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new WordPressApiError(
        "Endereços IP privados ou reservados não são permitidos.",
        400,
        "WP_BLOCKED_HOST"
      );
    }
    return normalized;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new WordPressApiError(
      `Não foi possível resolver o domínio ${host}. Verifique se o endereço está correto.`,
      422,
      "WP_DNS_ERROR"
    );
  }

  if (!records || records.length === 0) {
    throw new WordPressApiError(
      `Nenhum endereço IP encontrado para ${host}.`,
      422,
      "WP_DNS_ERROR"
    );
  }

  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new WordPressApiError(
        `O domínio ${host} resolve para um endereço interno bloqueado.`,
        400,
        "WP_BLOCKED_HOST"
      );
    }
  }

  return normalized;
}

export function buildWordPressAuthHeader(
  username: string,
  appPassword: string
): string {
  const cleanUser = username.trim();
  const cleanPass = appPassword.trim();
  return `Basic ${Buffer.from(`${cleanUser}:${cleanPass}`, "utf8").toString(
    "base64"
  )}`;
}

export function sanitizeWordPressTerms(raw: unknown): string[] {
  return sanitizeBloggerLabels(raw);
}

export const applyMinimalWordPressImageCss = applyMinimalBloggerImageCss;
export const sanitizeWordPressHtmlContent = sanitizeBloggerHtmlContent;
export { isSameOriginRequest };

function extractWpErrorMessage(payload: unknown, fallbackStatus: number): string {
  if (payload && typeof payload === "object") {
    const obj = payload as { message?: unknown; code?: unknown };
    const code = typeof obj.code === "string" ? obj.code : "";
    const message = typeof obj.message === "string" ? obj.message : "";
    if (code === "rest_cannot_create" || code === "rest_cannot_edit") {
      return "O utilizador WordPress não tem permissão para publicar ou criar este conteúdo (use Autor ou Editor).";
    }
    if (code === "incorrect_password" || code === "invalid_username") {
      return "Utilizador ou palavra-passe de aplicação incorretos no WordPress.";
    }
    if (
      code === "rest_authentication_error" ||
      code === "application_passwords_disabled"
    ) {
      return "Palavras-passe de aplicação desativadas ou bloqueadas neste site WordPress.";
    }
    if (message.trim()) {
      return message.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    }
  }

  if (fallbackStatus === 401) {
    return "Autenticação recusada pelo WordPress (401). Confirme o utilizador e a palavra-passe de aplicação (não a senha normal de login).";
  }
  if (fallbackStatus === 403) {
    return "Acesso bloqueado pela REST API ou plugin de segurança (403 — ex.: Wordfence, iThemes ou firewall da hospedagem).";
  }
  if (fallbackStatus === 404) {
    return "Endpoint /wp-json/wp/v2 não encontrado (404). Confirme os links permanentes e se a REST API está ativa.";
  }
  return `O site WordPress respondeu com erro HTTP ${fallbackStatus}.`;
}

async function fetchWordPressJson<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = WP_FETCH_TIMEOUT_MS, ...init } = options;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/timeout|aborted/i.test(msg)) {
      throw new WordPressApiError(
        "Tempo limite esgotado ao comunicar com o seu site WordPress.",
        504,
        "WP_TIMEOUT"
      );
    }
    throw new WordPressApiError(
      "Não foi possível ligar ao servidor do WordPress. Confirme o endereço HTTPS e se há bloqueio de firewall.",
      502,
      "WP_NETWORK_ERROR"
    );
  }

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") ?? "";
    throw new WordPressApiError(
      `O site redirecionou a chamada da API (${res.status})${
        location ? ` para ${location}` : ""
      }. Use a URL final canônica (ex.: com ou sem www).`,
      422,
      "WP_REDIRECT"
    );
  }

  const text = await res.text().catch(() => "");
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    throw new WordPressApiError(
      extractWpErrorMessage(parsed, res.status),
      res.status === 401 || res.status === 403 ? 400 : 502,
      res.status === 401
        ? "WP_AUTH_FAILED"
        : res.status === 403
        ? "WP_FORBIDDEN"
        : "WP_HTTP_ERROR"
    );
  }

  if (parsed === null) {
    throw new WordPressApiError(
      "O servidor não retornou JSON válido na REST API (/wp-json). Um plugin de manutenção ou firewall pode estar interceptando a rota.",
      502,
      "WP_INVALID_JSON"
    );
  }

  return parsed as T;
}

export async function fetchWordPressCategories(
  siteUrl: string,
  authHeader: string
): Promise<WordPressCategorySummary[]> {
  try {
    const list = await fetchWordPressJson<
      Array<{ id?: unknown; name?: unknown; slug?: unknown }>
    >(`${siteUrl}/wp-json/wp/v2/categories?per_page=100`, {
      method: "GET",
      headers: {
        Authorization: authHeader,
        Accept: "application/json",
      },
    });
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (c): c is { id: number; name: string; slug?: unknown } =>
          typeof c?.id === "number" &&
          Number.isInteger(c.id) &&
          typeof c?.name === "string" &&
          Boolean(c.name.trim())
      )
      .map((c) => ({
        id: c.id,
        name: c.name.trim(),
        slug: typeof c.slug === "string" ? c.slug : undefined,
      }));
  } catch {
    return [];
  }
}

export async function verifyWordPressConnection(params: {
  siteUrl: string;
  username: string;
  appPassword: string;
}): Promise<WordPressConnectionVerifyResult> {
  const safeSiteUrl = await assertSafeWordPressSiteUrl(params.siteUrl);
  const cleanUser = params.username.trim();
  const cleanPass = params.appPassword.trim();

  if (!cleanUser) {
    throw new WordPressApiError(
      "Informe o nome de utilizador do WordPress.",
      400,
      "WP_INVALID_CREDENTIALS"
    );
  }
  if (!cleanPass) {
    throw new WordPressApiError(
      "Informe a palavra-passe de aplicação gerada no WordPress.",
      400,
      "WP_INVALID_CREDENTIALS"
    );
  }

  const authHeader = buildWordPressAuthHeader(cleanUser, cleanPass);

  const me = await fetchWordPressJson<{
    id?: unknown;
    name?: unknown;
    slug?: unknown;
  }>(`${safeSiteUrl}/wp-json/wp/v2/users/me?context=edit`, {
    method: "GET",
    headers: {
      Authorization: authHeader,
      Accept: "application/json",
    },
  }).catch(async (err) => {
    // Alguns sites não permitem ?context=edit para assinantes/contribuidores, tentar endpoint simples se não for erro de auth
    if (err instanceof WordPressApiError && err.status !== 401 && err.code !== "WP_AUTH_FAILED") {
      return fetchWordPressJson<{ id?: unknown; name?: unknown; slug?: unknown }>(
        `${safeSiteUrl}/wp-json/wp/v2/users/me`,
        {
          method: "GET",
          headers: {
            Authorization: authHeader,
            Accept: "application/json",
          },
        }
      );
    }
    throw err;
  });

  if (typeof me?.id !== "number") {
    throw new WordPressApiError(
      "Resposta inesperada ao validar utilizador em /wp-json/wp/v2/users/me.",
      502,
      "WP_INVALID_USER_RESPONSE"
    );
  }

  let siteName = new URL(safeSiteUrl).hostname;
  try {
    const rootInfo = await fetchWordPressJson<{ name?: unknown }>(
      `${safeSiteUrl}/wp-json`,
      {
        method: "GET",
        headers: {
          Authorization: authHeader,
          Accept: "application/json",
        },
        timeoutMs: 6000,
      }
    );
    if (typeof rootInfo?.name === "string" && rootInfo.name.trim()) {
      siteName = rootInfo.name.trim().slice(0, 180);
    }
  } catch {
    // Mantém hostname como fallback
  }

  const categories = await fetchWordPressCategories(safeSiteUrl, authHeader);

  return {
    siteUrl: safeSiteUrl,
    siteName,
    username: cleanUser,
    wpUser: {
      id: me.id,
      name:
        typeof me.name === "string" && me.name.trim()
          ? me.name.trim()
          : cleanUser,
      slug: typeof me.slug === "string" ? me.slug : undefined,
    },
    categories,
  };
}

function parseImageDataUri(
  dataUri: string
): { buffer: Buffer; mime: string; ext: string } | null {
  const match =
    /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(
      dataUri.trim()
    );
  if (!match) return null;
  const mime =
    match[1].toLowerCase() === "image/jpg"
      ? "image/jpeg"
      : match[1].toLowerCase();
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

function convertSignedStorageUrlToPublic(rawUrl: string): string | null {
  const match = new RegExp(
    `^https?://[^/]+/storage/v1/object/sign/${ARTICLE_IMAGES_BUCKET}/([^?#]+)`
  ).exec(rawUrl.trim());
  if (!match?.[1]) return null;

  let path = match[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Mantém original
  }

  try {
    const { data } = admin.storage
      .from(ARTICLE_IMAGES_BUCKET)
      .getPublicUrl(path);
    if (data?.publicUrl) return data.publicUrl;
  } catch {
    // Fallback direto
  }

  return rawUrl.split("?")[0].replace("/object/sign/", "/object/public/");
}

async function resolveImageBinaryForUpload(
  src: string
): Promise<{ buffer: Buffer; mime: string; ext: string } | null> {
  if (src.startsWith("data:image/")) {
    return parseImageDataUri(src);
  }

  if (!/^https?:\/\//i.test(src)) {
    return null;
  }

  try {
    const safeUrl = await assertSafeExternalUrl(src);
    const res = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;

    const rawMime = (res.headers.get("content-type") ?? "image/png")
      .split(";")[0]
      .trim()
      .toLowerCase();
    const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
    if (
      mime !== "image/png" &&
      mime !== "image/jpeg" &&
      mime !== "image/webp" &&
      mime !== "image/gif"
    ) {
      return null;
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 8 * 1024 * 1024) {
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
    return { buffer: Buffer.from(arrayBuf), mime, ext };
  } catch {
    return null;
  }
}

async function uploadSingleMediaToWordPress(params: {
  siteUrl: string;
  authHeader: string;
  filename: string;
  buffer: Buffer;
  mime: string;
  altText?: string;
}): Promise<{ id: number; url: string } | null> {
  const { siteUrl, authHeader, filename, buffer, mime, altText } = params;
  try {
    const res = await fetch(`${siteUrl}/wp-json/wp/v2/media`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: authHeader,
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
      body: new Uint8Array(buffer),
    });

    if (!res.ok) return null;
    const payload = (await res.json().catch(() => null)) as {
      id?: unknown;
      source_url?: unknown;
    } | null;

    if (
      typeof payload?.id !== "number" ||
      typeof payload?.source_url !== "string" ||
      !payload.source_url
    ) {
      return null;
    }

    if (altText?.trim()) {
      await fetch(`${siteUrl}/wp-json/wp/v2/media/${payload.id}`, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ alt_text: altText.trim().slice(0, 240) }),
      }).catch(() => {});
    }

    return { id: payload.id, url: payload.source_url };
  } catch {
    return null;
  }
}

/**
 * Envia cada imagem do artigo para a Biblioteca de Mídia do WordPress (`/wp-json/wp/v2/media`)
 * para evitar dependência de hospedagem externa e devolver `featuredMediaId` da capa.
 */
export async function uploadWordPressImagesInHtml(params: {
  html: string;
  siteUrl: string;
  authHeader: string;
  articleSlugHint?: string;
}): Promise<{ html: string; featuredMediaId?: number; uploadedCount: number }> {
  const { html, siteUrl, authHeader, articleSlugHint } = params;
  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcAttrRegex = /\bsrc\s*=\s*(["'])([^"']+)\1/i;
  const altAttrRegex = /\balt\s*=\s*(["'])([^"']*)\1/i;

  const tags = Array.from(html.matchAll(imgTagRegex));
  if (tags.length === 0) {
    return { html, uploadedCount: 0 };
  }

  const cleanSlug =
    (articleSlugHint || "mulebi")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 48) || "mulebi";

  const replacements = new Map<string, string>();
  let featuredMediaId: number | undefined;
  let uploadedCount = 0;

  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i][0];
    const srcMatch = srcAttrRegex.exec(tag);
    const originalSrc = srcMatch?.[2];
    if (!originalSrc || replacements.has(originalSrc)) continue;

    const altMatch = altAttrRegex.exec(tag);
    const altText = altMatch?.[2] || undefined;

    const binary = await resolveImageBinaryForUpload(originalSrc);
    if (binary) {
      const uploaded = await uploadSingleMediaToWordPress({
        siteUrl,
        authHeader,
        filename: `${cleanSlug}-${i + 1}.${binary.ext}`,
        buffer: binary.buffer,
        mime: binary.mime,
        altText,
      });

      if (uploaded) {
        replacements.set(originalSrc, uploaded.url);
        uploadedCount += 1;
        if (featuredMediaId === undefined) {
          featuredMediaId = uploaded.id;
        }
        continue;
      }
    }

    // Fallback: pelo menos garante URL pública se era URL assinada do Supabase
    if (originalSrc.includes(`/storage/v1/object/sign/${ARTICLE_IMAGES_BUCKET}/`)) {
      const publicUrl = convertSignedStorageUrlToPublic(originalSrc);
      if (publicUrl) {
        replacements.set(originalSrc, publicUrl);
      }
    }
  }

  if (replacements.size === 0) {
    return { html, featuredMediaId, uploadedCount };
  }

  const nextHtml = html.replace(
    /(<img\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2/gi,
    (full, prefix: string, quote: string, src: string) => {
      const nextSrc = replacements.get(src);
      return nextSrc ? `${prefix}${quote}${nextSrc}${quote}` : full;
    }
  );

  return { html: nextHtml, featuredMediaId, uploadedCount };
}

export async function resolveWordPressTaxonomyIds(params: {
  siteUrl: string;
  authHeader: string;
  taxonomy: "categories" | "tags";
  names: string[];
}): Promise<number[]> {
  const { siteUrl, authHeader, taxonomy, names } = params;
  const cleaned = sanitizeWordPressTerms(names);
  if (cleaned.length === 0) return [];

  const endpointBase = `${siteUrl}/wp-json/wp/v2/${taxonomy}`;
  const ids: number[] = [];

  // Carrega termos existentes de uma só vez quando possível
  let existingList: Array<{ id: number; name: string }> = [];
  try {
    const raw = await fetchWordPressJson<Array<{ id?: unknown; name?: unknown }>>(
      `${endpointBase}?per_page=100`,
      {
        method: "GET",
        headers: { Authorization: authHeader, Accept: "application/json" },
        timeoutMs: 8000,
      }
    );
    if (Array.isArray(raw)) {
      existingList = raw.filter(
        (t): t is { id: number; name: string } =>
          typeof t?.id === "number" &&
          typeof t?.name === "string" &&
          Boolean(t.name.trim())
      );
    }
  } catch {
    existingList = [];
  }

  for (const name of cleaned) {
    const targetLower = name.toLowerCase();
    const matched = existingList.find(
      (t) => t.name.trim().toLowerCase() === targetLower
    );
    if (matched) {
      if (!ids.includes(matched.id)) ids.push(matched.id);
      continue;
    }

    // Tenta buscar especificamente se houver mais de 100 termos
    try {
      const searched = await fetchWordPressJson<
        Array<{ id?: unknown; name?: unknown }>
      >(`${endpointBase}?search=${encodeURIComponent(name)}&per_page=20`, {
        method: "GET",
        headers: { Authorization: authHeader, Accept: "application/json" },
        timeoutMs: 6000,
      });
      const exact = Array.isArray(searched)
        ? searched.find(
            (t) =>
              typeof t?.id === "number" &&
              typeof t?.name === "string" &&
              t.name.trim().toLowerCase() === targetLower
          )
        : undefined;
      if (exact && typeof exact.id === "number") {
        if (!ids.includes(exact.id)) ids.push(exact.id);
        continue;
      }
    } catch {
      // Segue para criação
    }

    // Tenta criar novo termo (pode retornar 403 caso o utilizador seja apenas Autor tentando criar categoria)
    try {
      const created = await fetchWordPressJson<{ id?: unknown }>(endpointBase, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ name }),
        timeoutMs: 6000,
      });
      if (typeof created?.id === "number" && !ids.includes(created.id)) {
        ids.push(created.id);
      }
    } catch {
      // Ignora termo caso utilizador não tenha permissão de criar taxonomia
    }
  }

  return ids;
}

export function normalizeWordPressScheduleDate(rawDate: unknown): string {
  if (typeof rawDate !== "string" || !rawDate.trim()) {
    throw new WordPressApiError(
      "Informe a data e hora para agendar a publicação no WordPress.",
      400,
      "WP_SCHEDULE_DATE_REQUIRED"
    );
  }

  const parsed = new Date(rawDate.trim());
  if (Number.isNaN(parsed.getTime())) {
    throw new WordPressApiError(
      "Data de agendamento inválida.",
      400,
      "WP_SCHEDULE_DATE_INVALID"
    );
  }

  // Aceita pequena tolerância ou garante que esteja no futuro
  if (parsed.getTime() <= Date.now() + 30_000) {
    throw new WordPressApiError(
      "Escolha uma data e hora no futuro para agendar a publicação.",
      400,
      "WP_SCHEDULE_DATE_PAST"
    );
  }

  return parsed.toISOString();
}

export async function publishPostToWordPress(params: {
  siteUrl: string;
  authHeader: string;
  title: string;
  content: string;
  status: WordPressPostStatus;
  scheduledDate?: string;
  categoryIds?: number[];
  tagIds?: number[];
  featuredMediaId?: number;
}): Promise<WordPressPublishResult> {
  const {
    siteUrl,
    authHeader,
    title,
    content,
    status,
    scheduledDate,
    categoryIds = [],
    tagIds = [],
    featuredMediaId,
  } = params;

  const body: Record<string, unknown> = {
    title,
    content,
    status,
  };

  if (status === "future" && scheduledDate) {
    body.date_gmt = scheduledDate;
  }
  if (categoryIds.length > 0) {
    body.categories = categoryIds;
  }
  if (tagIds.length > 0) {
    body.tags = tagIds;
  }
  if (typeof featuredMediaId === "number" && featuredMediaId > 0) {
    body.featured_media = featuredMediaId;
  }

  const payload = await fetchWordPressJson<{
    id?: unknown;
    link?: unknown;
    status?: unknown;
    date?: unknown;
    title?: { rendered?: unknown; raw?: unknown } | unknown;
  }>(`${siteUrl}/wp-json/wp/v2/posts`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    timeoutMs: 20000,
  });

  if (typeof payload?.id !== "number") {
    throw new WordPressApiError(
      "O WordPress não retornou o ID da postagem criada.",
      502,
      "WP_PUBLISH_FAILED"
    );
  }

  const renderedTitle =
    payload.title &&
    typeof payload.title === "object" &&
    typeof (payload.title as { rendered?: unknown }).rendered === "string"
      ? ((payload.title as { rendered: string }).rendered as string)
      : title;

  return {
    id: payload.id,
    url: typeof payload.link === "string" ? payload.link : "",
    title: renderedTitle,
    status: typeof payload.status === "string" ? payload.status : status,
    date: typeof payload.date === "string" ? payload.date : undefined,
  };
}
