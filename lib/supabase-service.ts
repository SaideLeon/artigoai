import type { User } from "@supabase/supabase-js";
import { getSupabaseClient } from "@/lib/supabase";
import {
  DEFAULT_ESTILO_IMAGEM,
  ESTILOS_IMAGEM,
  FAIXAS_PALAVRAS,
  isValidEstiloImagemId,
  type ArtigoSalvo,
  type ConfiguracoesPadrao,
  type EstiloImagemId,
  type FaixaPalavrasId,
  type FontePesquisa,
  type ModoPesquisa,
  type PlanoGeracao,
  type Secao,
} from "@/lib/types";
import { FREE_PLAN, SUBSCRIPTION_PLANS, type BillingCycle } from "@/lib/pricing";

const ALLOWED_FAIXAS = new Set<string>(FAIXAS_PALAVRAS.map((f) => f.id));
const ALLOWED_PESQUISA = new Set<string>(["auto", "sempre", "desativada"]);
const ALLOWED_ESTILOS_IMAGEM = new Set<string>(ESTILOS_IMAGEM.map((s) => s.id));
const ARTICLE_IMAGES_BUCKET = "article-images";
const MAX_DATA_URL_LENGTH = 2_500_000;
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;

export function extractStoragePathFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  const regex = new RegExp(
    `/storage/v1/object/(?:public|sign|authenticated)/${ARTICLE_IMAGES_BUCKET}/([^?#]+)`
  );
  const match = regex.exec(trimmed);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export async function resolveSecoesImageUrls(secoes: Secao[]): Promise<Secao[]> {
  const supabase = getSupabaseClient();
  if (!supabase || secoes.length === 0) return secoes;

  const uniquePaths = Array.from(
    new Set(
      secoes
        .map((s) => (s.img ? extractStoragePathFromUrl(s.img) : null))
        .filter((p): p is string => Boolean(p))
    )
  );

  if (uniquePaths.length === 0) return secoes;

  try {
    const { data, error } = await supabase.storage
      .from(ARTICLE_IMAGES_BUCKET)
      .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS);

    if (error || !Array.isArray(data)) {
      return secoes;
    }

    const signedByPath = new Map<string, string>();
    for (const item of data) {
      if (item?.path && item?.signedUrl && !item.error) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }

    if (signedByPath.size === 0) return secoes;

    return secoes.map((sec) => {
      if (!sec.img) return sec;
      const path = extractStoragePathFromUrl(sec.img);
      if (!path) return sec;
      const signedUrl = signedByPath.get(path);
      return signedUrl ? { ...sec, img: signedUrl } : sec;
    });
  } catch {
    return secoes;
  }
}

async function resolveArticlesImageUrls(
  articles: ArtigoSalvo[]
): Promise<ArtigoSalvo[]> {
  const supabase = getSupabaseClient();
  if (!supabase || articles.length === 0) return articles;

  const uniquePaths = Array.from(
    new Set(
      articles.flatMap((article) =>
        (article.secoes ?? [])
          .map((s) => (s.img ? extractStoragePathFromUrl(s.img) : null))
          .filter((p): p is string => Boolean(p))
      )
    )
  );

  if (uniquePaths.length === 0) return articles;

  try {
    const { data, error } = await supabase.storage
      .from(ARTICLE_IMAGES_BUCKET)
      .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS);

    if (error || !Array.isArray(data)) {
      return articles;
    }

    const signedByPath = new Map<string, string>();
    for (const item of data) {
      if (item?.path && item?.signedUrl && !item.error) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }

    if (signedByPath.size === 0) return articles;

    return articles.map((article) => ({
      ...article,
      secoes: (article.secoes ?? []).map((sec) => {
        if (!sec.img) return sec;
        const path = extractStoragePathFromUrl(sec.img);
        if (!path) return sec;
        const signedUrl = signedByPath.get(path);
        return signedUrl ? { ...sec, img: signedUrl } : sec;
      }),
    }));
  } catch {
    return articles;
  }
}

export function sanitizeDocumentId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 128);
  return cleaned || `art_${Date.now()}`;
}

function clampStr(val: string | undefined | null, max: number): string {
  return String(val ?? "").slice(0, max);
}

function dataUrlToBlob(
  dataUrl: string
): { blob: Blob; ext: string; mime: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, "");
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const ext =
      mime === "image/jpeg" || mime === "image/jpg"
        ? "jpg"
        : mime === "image/webp"
        ? "webp"
        : "png";
    return { blob: new Blob([bytes], { type: mime }), ext, mime };
  } catch {
    return null;
  }
}

export async function compressImageDataUrl(
  dataUrl: string,
  maxDimension = 1344,
  quality = 0.84
): Promise<string> {
  if (
    typeof window === "undefined" ||
    !dataUrl.startsWith("data:image/") ||
    dataUrl.length <= 240_000
  ) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(
          1,
          maxDimension / Math.max(img.width || maxDimension, img.height || maxDimension)
        );
        const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
        const height = Math.max(
          1,
          Math.round((img.height || maxDimension) * scale)
        );
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL("image/webp", quality);
        if (webp.startsWith("data:image/webp") && webp.length < dataUrl.length) {
          resolve(webp);
          return;
        }
        const jpeg = canvas.toDataURL("image/jpeg", quality);
        resolve(jpeg.length < dataUrl.length ? jpeg : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function uploadSectionImageToStorage(
  userId: string,
  articleId: string,
  sectionIndex: number,
  imageValue: string
): Promise<string> {
  const trimmed = imageValue.trim();
  if (!trimmed) return "";

  const supabase = getSupabaseClient();
  const existingPath = extractStoragePathFromUrl(trimmed);
  if (existingPath) {
    if (supabase) {
      const { data: pub } = supabase.storage
        .from(ARTICLE_IMAGES_BUCKET)
        .getPublicUrl(existingPath);
      if (pub?.publicUrl) return pub.publicUrl;
    }
    return trimmed.split("?")[0].replace("/object/sign/", "/object/public/");
  }

  if (!supabase) {
    return trimmed.startsWith("data:image/")
      ? await compressImageDataUrl(trimmed)
      : trimmed;
  }

  let parsed = dataUrlToBlob(trimmed);

  // Se for uma URL temporária externa (não do nosso bucket), tenta persistir no Storage
  if (!parsed && /^https?:\/\//i.test(trimmed)) {
    try {
      const resp = await fetch(trimmed);
      if (resp.ok) {
        const blob = await resp.blob();
        const mime = blob.type || "image/png";
        const ext =
          mime === "image/jpeg"
            ? "jpg"
            : mime === "image/webp"
            ? "webp"
            : "png";
        parsed = { blob, ext, mime };
      }
    } catch {
      return trimmed;
    }
  }

  if (!parsed) {
    return trimmed;
  }

  const safeArticleId = sanitizeDocumentId(articleId);
  const rand = Math.random().toString(36).slice(2, 7);
  const path = `${userId}/${safeArticleId}/sec-${sectionIndex}-${Date.now()}-${rand}.${parsed.ext}`;

  const { error: uploadError } = await supabase.storage
    .from(ARTICLE_IMAGES_BUCKET)
    .upload(path, parsed.blob, {
      contentType: parsed.mime,
      cacheControl: "31536000",
      upsert: false,
    });

  if (!uploadError) {
    const { data: pub } = supabase.storage
      .from(ARTICLE_IMAGES_BUCKET)
      .getPublicUrl(path);
    if (pub?.publicUrl) {
      return pub.publicUrl;
    }
  } else {
    console.warn(
      `Falha ao enviar imagem para Supabase Storage (${ARTICLE_IMAGES_BUCKET}):`,
      uploadError.message
    );
  }

  // Fallback seguro: comprime e mantém a imagem no JSONB da coluna secoes para nunca perder a imagem
  return trimmed.startsWith("data:image/")
    ? await compressImageDataUrl(trimmed)
    : trimmed;
}

async function prepareSecoesForCloud(
  userId: string,
  articleId: string,
  secoes: Secao[]
): Promise<Secao[]> {
  const prepared = await Promise.all(
    secoes.slice(0, 15).map(async (s, idx) => {
      if (!s.img) return s;
      const persistedUrl = await uploadSectionImageToStorage(
        userId,
        articleId,
        idx,
        s.img
      );
      return { ...s, img: persistedUrl };
    })
  );
  return sanitizeSecoesForCloud(prepared);
}

function sanitizeSecoesForCloud(secoes: Secao[]): Secao[] {
  return secoes.slice(0, 15).map((s) => {
    const clean: Secao = {
      titulo: clampStr(s.titulo, 250),
      objetivo: clampStr(s.objetivo, 500),
      texto: clampStr(s.texto ?? "", 25000),
    };
    if (s.prompt) clean.prompt = clampStr(s.prompt, 1000);
    if (s.img) {
      if (s.img.startsWith("data:image/")) {
        if (s.img.length <= MAX_DATA_URL_LENGTH) {
          clean.img = s.img;
        }
      } else if (s.img.length <= 4096) {
        clean.img = s.img;
      }
    }
    return clean;
  });
}

function sanitizeFontesForCloud(fontes: FontePesquisa[] = []): FontePesquisa[] {
  return fontes.slice(0, 30).map((f) => ({
    titulo: clampStr(f.titulo, 240),
    url: clampStr(f.url, 1024),
    ...(f.tipo === "primaria" ||
    f.tipo === "secundaria" ||
    f.tipo === "leia_tambem"
      ? { tipo: f.tipo }
      : {}),
  }));
}

type ArticleRow = {
  id: string;
  user_id: string;
  tema: string;
  titulo: string;
  descricao: string;
  palavras_chave: unknown;
  tom: string;
  idioma: string;
  faixa_palavras: string;
  primeira_pessoa: boolean;
  pesquisa_usada: boolean;
  fontes: unknown;
  secoes: unknown;
  favorito: boolean;
  total_palavras: number;
  criado_em: string;
};

function mapRowToArticle(row: ArticleRow): ArtigoSalvo {
  return {
    id: String(row.id),
    tema: String(row.tema ?? ""),
    titulo: String(row.titulo ?? ""),
    descricao: String(row.descricao ?? ""),
    palavrasChave: Array.isArray(row.palavras_chave)
      ? row.palavras_chave.map(String)
      : [],
    tom: String(row.tom ?? "Informativo e Didático"),
    idioma: String(row.idioma ?? "Português (Brasil)"),
    faixaPalavras: ALLOWED_FAIXAS.has(row.faixa_palavras)
      ? (row.faixa_palavras as FaixaPalavrasId)
      : "2000-2500",
    primeiraPessoa: Boolean(row.primeira_pessoa),
    pesquisaUsada: Boolean(row.pesquisa_usada),
    fontes: Array.isArray(row.fontes) ? (row.fontes as FontePesquisa[]) : [],
    secoes: Array.isArray(row.secoes) ? (row.secoes as Secao[]) : [],
    criadoEm: String(row.criado_em ?? new Date().toISOString()),
    favorito: Boolean(row.favorito),
    totalPalavras: Number(row.total_palavras ?? 0),
  };
}

export async function upsertUserProfile(user: User): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const fullName = clampStr(
    (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      "Usuário Mulebi",
    160
  );
  const avatarUrl = clampStr(
    (user.user_metadata?.avatar_url as string | undefined) ||
      (user.user_metadata?.picture as string | undefined) ||
      "",
    1024
  );

  const { error } = await supabase.from("profiles").upsert(
    {
      id: user.id,
      email: clampStr(user.email, 254),
      full_name: fullName,
      avatar_url: avatarUrl,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) {
    console.error("Erro ao sincronizar perfil Supabase:", error.message);
  }
}

export function subscribeUserSettings(
  userId: string,
  onData: (
    config: Partial<ConfiguracoesPadrao> & { theme?: "light" | "dark" }
  ) => void
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};

  let active = true;

  const loadSettings = async () => {
    const { data, error } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (!active || error || !data) return;
    onData({
      tomPadrao: typeof data.tom_padrao === "string" ? data.tom_padrao : undefined,
      idiomaPadrao:
        typeof data.idioma_padrao === "string" ? data.idioma_padrao : undefined,
      faixaPalavrasPadrao: ALLOWED_FAIXAS.has(data.faixa_palavras_padrao)
        ? (data.faixa_palavras_padrao as FaixaPalavrasId)
        : undefined,
      incluirImagensPadrao:
        typeof data.incluir_imagens_padrao === "boolean"
          ? data.incluir_imagens_padrao
          : undefined,
      estiloImagemPadrao:
        typeof data.estilo_imagem_padrao === "string" &&
        ALLOWED_ESTILOS_IMAGEM.has(data.estilo_imagem_padrao)
          ? (data.estilo_imagem_padrao as EstiloImagemId)
          : undefined,
      primeiraPessoaPadrao:
        typeof data.primeira_pessoa_padrao === "boolean"
          ? data.primeira_pessoa_padrao
          : undefined,
      pesquisaWebPadrao: ALLOWED_PESQUISA.has(data.pesquisa_web_padrao)
        ? (data.pesquisa_web_padrao as ModoPesquisa)
        : undefined,
      theme:
        data.theme === "dark" || data.theme === "light" ? data.theme : undefined,
    });
  };

  void loadSettings();

  const channel = supabase
    .channel(`settings-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "user_settings",
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void loadSettings();
      }
    )
    .subscribe();

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}

export async function saveUserSettings(
  userId: string,
  config: ConfiguracoesPadrao,
  theme: "light" | "dark"
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const safeFaixa: FaixaPalavrasId = ALLOWED_FAIXAS.has(
    config.faixaPalavrasPadrao
  )
    ? config.faixaPalavrasPadrao
    : "2000-2500";
  const safePesquisa: ModoPesquisa = ALLOWED_PESQUISA.has(
    config.pesquisaWebPadrao ?? "auto"
  )
    ? (config.pesquisaWebPadrao as ModoPesquisa)
    : "auto";

  const safeEstilo: EstiloImagemId = isValidEstiloImagemId(
    config.estiloImagemPadrao
  )
    ? config.estiloImagemPadrao
    : DEFAULT_ESTILO_IMAGEM;

  const basePayload = {
    user_id: userId,
    tom_padrao: clampStr(config.tomPadrao || "Informativo e Didático", 80),
    idioma_padrao: clampStr(config.idiomaPadrao || "Português (Brasil)", 60),
    faixa_palavras_padrao: safeFaixa,
    incluir_imagens_padrao: Boolean(config.incluirImagensPadrao),
    primeira_pessoa_padrao: Boolean(config.primeiraPessoaPadrao),
    pesquisa_web_padrao: safePesquisa,
    theme: theme === "dark" ? "dark" : "light",
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("user_settings")
    .upsert(
      { ...basePayload, estilo_imagem_padrao: safeEstilo },
      { onConflict: "user_id" }
    );

  if (error) {
    if (/estilo_imagem_padrao|column|schema cache/i.test(error.message)) {
      const { error: fallbackErr } = await supabase
        .from("user_settings")
        .upsert(basePayload, { onConflict: "user_id" });
      if (fallbackErr) {
        console.error(
          "Erro ao guardar configurações Supabase:",
          fallbackErr.message
        );
      }
      return;
    }
    console.error("Erro ao guardar configurações Supabase:", error.message);
  }
}

export function subscribeUserArticles(
  userId: string,
  onData: (articles: ArtigoSalvo[]) => void
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};

  let active = true;

  const loadArticles = async () => {
    const { data, error } = await supabase
      .from("articles")
      .select("*")
      .eq("user_id", userId)
      .order("criado_em", { ascending: false });

    if (!active || error || !data) return;
    const mapped = (data as ArticleRow[]).map(mapRowToArticle);
    const resolved = await resolveArticlesImageUrls(mapped);
    if (!active) return;
    onData(resolved);
  };

  void loadArticles();

  const channel = supabase
    .channel(`articles-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "articles",
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void loadArticles();
      }
    )
    .subscribe();

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}

export type CloudSaveResult = {
  ok: boolean;
  secoes: Secao[];
  error?: string;
};

export async function saveArticleCloud(
  userId: string,
  artigo: ArtigoSalvo
): Promise<CloudSaveResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      secoes: sanitizeSecoesForCloud(artigo.secoes ?? []),
      error: "Supabase não configurado.",
    };
  }

  const safeId = sanitizeDocumentId(artigo.id);
  const safeFaixa: FaixaPalavrasId = ALLOWED_FAIXAS.has(artigo.faixaPalavras)
    ? artigo.faixaPalavras
    : "2000-2500";
  const safeTotal = Math.min(
    50000,
    Math.max(0, Math.round(Number(artigo.totalPalavras) || 0))
  );
  const safeTema = clampStr(
    artigo.tema.trim() || artigo.titulo.trim() || "Artigo",
    300
  );
  const safeTitulo = clampStr(artigo.titulo.trim() || safeTema, 300);
  const preparedSecoes = await prepareSecoesForCloud(
    userId,
    safeId,
    artigo.secoes ?? []
  );

  const { error } = await supabase.from("articles").upsert(
    {
      id: safeId,
      user_id: userId,
      tema: safeTema,
      titulo: safeTitulo,
      descricao: clampStr(artigo.descricao ?? "", 1000),
      palavras_chave: (artigo.palavrasChave ?? [])
        .slice(0, 20)
        .map((k) => clampStr(k, 80))
        .filter(Boolean),
      tom: clampStr(artigo.tom || "Informativo e Didático", 80),
      idioma: clampStr(artigo.idioma || "Português (Brasil)", 60),
      faixa_palavras: safeFaixa,
      primeira_pessoa: Boolean(artigo.primeiraPessoa),
      pesquisa_usada: Boolean(artigo.pesquisaUsada),
      fontes: sanitizeFontesForCloud(artigo.fontes ?? []),
      secoes: preparedSecoes,
      criado_em: artigo.criadoEm || new Date().toISOString(),
      favorito: Boolean(artigo.favorito),
      total_palavras: safeTotal,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  const displaySecoes = await resolveSecoesImageUrls(preparedSecoes);

  if (error) {
    console.error("Erro ao salvar artigo no Supabase:", error.message);
    return { ok: false, secoes: displaySecoes, error: error.message };
  }

  await supabase.from("generations").insert({
    user_id: userId,
    article_id: safeId,
    tema: safeTema,
    total_palavras: safeTotal,
    pesquisa_usada: Boolean(artigo.pesquisaUsada),
  });

  return { ok: true, secoes: displaySecoes };
}

export async function updateArticleContentCloud(
  userId: string,
  articleId: string,
  titulo: string,
  descricao: string,
  secoes: Secao[],
  totalPalavras: number
): Promise<CloudSaveResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      secoes: sanitizeSecoesForCloud(secoes),
      error: "Supabase não configurado.",
    };
  }

  const safeId = sanitizeDocumentId(articleId);
  const preparedSecoes = await prepareSecoesForCloud(userId, safeId, secoes);

  const { error } = await supabase
    .from("articles")
    .update({
      titulo: clampStr(titulo.trim() || "Artigo", 300),
      descricao: clampStr(descricao ?? "", 1000),
      secoes: preparedSecoes,
      total_palavras: Math.min(50000, Math.max(0, Math.round(totalPalavras))),
      updated_at: new Date().toISOString(),
    })
    .eq("id", safeId)
    .eq("user_id", userId);

  const displaySecoes = await resolveSecoesImageUrls(preparedSecoes);

  if (error) {
    console.error("Erro ao atualizar artigo no Supabase:", error.message);
    return { ok: false, secoes: displaySecoes, error: error.message };
  }

  return { ok: true, secoes: displaySecoes };
}

export async function toggleArticleFavoriteCloud(
  userId: string,
  articleId: string,
  favorito: boolean
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const safeId = sanitizeDocumentId(articleId);
  const { error } = await supabase
    .from("articles")
    .update({
      favorito: Boolean(favorito),
      updated_at: new Date().toISOString(),
    })
    .eq("id", safeId)
    .eq("user_id", userId);

  if (error) {
    console.error("Erro ao atualizar favorito no Supabase:", error.message);
  }
}

export async function deleteArticleCloud(
  userId: string,
  articleId: string
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const safeId = sanitizeDocumentId(articleId);
  const { error } = await supabase
    .from("articles")
    .delete()
    .eq("id", safeId)
    .eq("user_id", userId);

  if (error) {
    console.error("Erro ao excluir artigo no Supabase:", error.message);
    return;
  }

  try {
    const folder = `${userId}/${safeId}`;
    const { data: files } = await supabase.storage
      .from(ARTICLE_IMAGES_BUCKET)
      .list(folder);
    if (files && files.length > 0) {
      await supabase.storage
        .from(ARTICLE_IMAGES_BUCKET)
        .remove(files.map((f) => `${folder}/${f.name}`));
    }
  } catch {
    // Ignora falha não-crítica ao limpar ficheiros antigos do Storage
  }
}

export async function clearAllArticlesCloud(userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const { error } = await supabase
    .from("articles")
    .delete()
    .eq("user_id", userId);

  if (error) {
    console.error("Erro ao limpar artigos no Supabase:", error.message);
  }
}

export function subscribeUserPlan(
  userId: string,
  onPlan: (info: {
    plan: string;
    billingCycle: BillingCycle;
    status: string;
    planoGeracao: PlanoGeracao;
    monthlyLimit: number;
    monthlyUsed: number;
    monthlyImagesLimit: number;
    monthlyImagesUsed: number;
    hasSubscriptionPortal: boolean;
    isUnlimited: boolean;
    unlimitedSource: "admin" | "granted" | null;
  }) => void
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};

  let active = true;

  const loadPlan = async () => {
    const { data: subData, error: subErr } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    let profileData: Record<string, unknown> | null = null;
    const primaryProfile = await supabase
      .from("profiles")
      .select("role, unlimited_access")
      .eq("id", userId)
      .maybeSingle();

    if (
      primaryProfile.error &&
      primaryProfile.error.message.includes("unlimited_access")
    ) {
      const legacyProfile = await supabase
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();
      profileData = (legacyProfile.data as Record<string, unknown> | null) ?? null;
    } else {
      profileData = (primaryProfile.data as Record<string, unknown> | null) ?? null;
    }

    let usageData: Record<string, unknown> | null = null;
    const primaryUsage = await supabase
      .from("usage_limits")
      .select(
        "monthly_articles_limit, monthly_articles_used, monthly_images_limit, monthly_images_used"
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (
      primaryUsage.error &&
      (primaryUsage.error.message.includes("monthly_images_limit") ||
        primaryUsage.error.message.includes("monthly_images_used"))
    ) {
      const legacyUsage = await supabase
        .from("usage_limits")
        .select("monthly_articles_limit, monthly_articles_used")
        .eq("user_id", userId)
        .maybeSingle();
      usageData = (legacyUsage.data as Record<string, unknown> | null) ?? null;
    } else {
      usageData = (primaryUsage.data as Record<string, unknown> | null) ?? null;
    }

    if (!active || subErr) return;

    const isRoleAdmin = profileData?.role === "superadmin";
    const hasProfileUnlimited = Boolean(profileData?.unlimited_access);

    const rawPlanName =
      subData && typeof subData.plan === "string" ? subData.plan : "free";
    const activePackage =
      subData && typeof (subData as Record<string, unknown>).active_package === "string"
        ? String((subData as Record<string, unknown>).active_package)
        : "free";
    const status =
      subData && typeof subData.status === "string" ? subData.status : "active";
    const billingCycle: BillingCycle =
      subData?.billing_cycle === "yearly" ? "yearly" : "monthly";

    const hasSubUnlimited =
      status === "active" &&
      (rawPlanName === "unlimited" || activePackage === "unlimited");
    const isUnlimited = isRoleAdmin || hasProfileUnlimited || hasSubUnlimited;
    const unlimitedSource: "admin" | "granted" | null = isRoleAdmin
      ? "admin"
      : isUnlimited
      ? "granted"
      : null;

    const planName = isUnlimited ? "unlimited" : rawPlanName;
    const isActivePaid =
      isUnlimited || (rawPlanName !== "free" && status === "active");

    const matchedPlan = SUBSCRIPTION_PLANS.find((p) => p.id === rawPlanName);
    const defaultLimit =
      isActivePaid && matchedPlan ? matchedPlan.artigosMes : FREE_PLAN.artigosMes;
    const defaultImagesLimit =
      isActivePaid && matchedPlan ? matchedPlan.imagensMes : FREE_PLAN.imagensMes;

    const monthlyLimit = Number(
      usageData?.monthly_articles_limit ?? defaultLimit
    );
    const monthlyUsed = Number(usageData?.monthly_articles_used ?? 0);
    const monthlyImagesLimit = Number(
      usageData?.monthly_images_limit ?? defaultImagesLimit
    );
    const monthlyImagesUsed = Number(usageData?.monthly_images_used ?? 0);

    onPlan({
      plan: planName,
      billingCycle,
      status: isUnlimited ? "active" : status,
      planoGeracao: isActivePaid ? "paid" : "free",
      monthlyLimit: Math.max(1, monthlyLimit),
      monthlyUsed: Math.max(0, monthlyUsed),
      monthlyImagesLimit: Math.max(1, monthlyImagesLimit),
      monthlyImagesUsed: Math.max(0, monthlyImagesUsed),
      hasSubscriptionPortal:
        (rawPlanName !== "free" &&
          rawPlanName !== "custom" &&
          rawPlanName !== "unlimited" &&
          status === "active") ||
        Boolean(subData?.stripe_subscription_id) ||
        Boolean(subData?.stripe_customer_id),
      isUnlimited,
      unlimitedSource,
    });
  };

  void loadPlan();

  const channel = supabase
    .channel(`subscriptions-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "subscriptions",
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void loadPlan();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "usage_limits",
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void loadPlan();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "profiles",
        filter: `id=eq.${userId}`,
      },
      () => {
        void loadPlan();
      }
    )
    .subscribe();

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}

