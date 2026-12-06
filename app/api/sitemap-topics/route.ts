import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { generateArticleText, normalizePlano } from "@/lib/ai-providers";
import { getAuthenticatedServerContext } from "@/lib/partners-server";
import {
  discoverBlogSitemapData,
  isTopicDuplicate,
  normalizeTopicKey,
  selectDiverseSitemapSample,
  type BlogSitemapDiscoveryResult,
} from "@/lib/sitemap-analyzer";
import { enforceGenerationQuota } from "@/lib/usage-enforcement";
import {
  pickUserTextProvider,
  resolveUserRuntimeKeysForRequest,
  type ResolvedUserProviderCredential,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

export type TopicSuggestionStatus = "suggested" | "used" | "dismissed";

export type SavedBlogTopicSuggestion = {
  id: string;
  siteOrigin: string;
  sitemapUrl: string;
  topic: string;
  normalizedTopic: string;
  description: string;
  keywords: string[];
  rationale: string;
  status: TopicSuggestionStatus;
  createdAt: string;
};

type DbSuggestionRow = {
  id: string;
  user_id: string;
  site_origin: string;
  sitemap_url: string;
  normalized_topic: string;
  topic: string;
  description: string;
  keywords: unknown;
  rationale: string;
  status: string;
  created_at: string;
};

const VALID_STATUSES = new Set<TopicSuggestionStatus>([
  "suggested",
  "used",
  "dismissed",
]);

const SITEMAP_TOPICS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    resumoBlog: { type: Type.STRING },
    sugestoes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          tema: { type: Type.STRING },
          descricao: { type: Type.STRING },
          palavrasChave: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          justificativa: { type: Type.STRING },
        },
        required: ["tema", "descricao", "palavrasChave", "justificativa"],
      },
    },
  },
  required: ["resumoBlog", "sugestoes"],
};

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes("could not find the table")
  );
}

function mapDbRowToSuggestion(row: DbSuggestionRow): SavedBlogTopicSuggestion {
  const status: TopicSuggestionStatus = VALID_STATUSES.has(
    row.status as TopicSuggestionStatus
  )
    ? (row.status as TopicSuggestionStatus)
    : "suggested";

  const keywords = Array.isArray(row.keywords)
    ? row.keywords
        .filter((k): k is string => typeof k === "string")
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];

  return {
    id: row.id,
    siteOrigin: row.site_origin,
    sitemapUrl: row.sitemap_url || row.site_origin,
    topic: row.topic,
    normalizedTopic: row.normalized_topic || normalizeTopicKey(row.topic),
    description: row.description || "",
    keywords,
    rationale: row.rationale || "",
    status,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function normalizeClientExcludeList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim())
    .filter((s) => s.length >= 3)
    .slice(0, 250);
}

async function generateUniqueTopicsWithGemini(params: {
  discovery: BlogSitemapDiscoveryResult;
  idioma: string;
  targetCount: number;
  existingTitlesAndSlugs: string[];
  blockedHistoryTopics: string[];
  extraAvoidTopics?: string[];
  userProvider?: ResolvedUserProviderCredential | null;
}) {
  const {
    discovery,
    idioma,
    targetCount,
    existingTitlesAndSlugs,
    blockedHistoryTopics,
    extraAvoidTopics = [],
    userProvider,
  } = params;

  const sampledPosts = selectDiverseSitemapSample(discovery.postUrls, 110);
  const postsFormatted = sampledPosts
    .map(
      (p, idx) =>
        `${idx + 1}. ${p.titleHint}${p.lastmod ? ` (${p.lastmod.slice(0, 10)})` : ""} — ${p.url}`
    )
    .join("\n");

  const combinedHistory = Array.from(
    new Set([...blockedHistoryTopics, ...extraAvoidTopics])
  ).slice(0, 140);

  const historySection =
    combinedHistory.length > 0
      ? `\nTEMAS JÁ SUGERIDOS OU USADOS NO HISTÓRICO (PROIBIDO REPETIR OU PARAFRASEAR QUALQUER UM DESTES):\n${combinedHistory
          .map((t, i) => `- ${i + 1}. ${t}`)
          .join("\n")}\n`
      : "";

  const requestCount = Math.min(targetCount + 2, 10);

  const prompt = `Você é um estrategista editorial e especialista em SEO para blogs.
Analise o blog abaixo com base nos dados extraídos do site e de ${discovery.sitemapsScanned.length} arquivo(s) de sitemap (${discovery.totalUrlsFound} URLs de posts descobertas no total).

DADOS DO BLOG:
- Origem: ${discovery.siteOrigin}
- Título do site: ${discovery.siteTitle || discovery.rootHostname}
${discovery.siteDescription ? `- Descrição do site: ${discovery.siteDescription}` : ""}
- Sitemaps analisados: ${discovery.sitemapsScanned.slice(0, 8).join(", ")}

AMOSTRA DE POSTS JÁ PUBLICADOS NO BLOG (EXTRAÍDOS DO SITEMAP — NÃO SUGERIR TEMAS IGUAIS OU QUE CONCORRAM COM ESTES):
${postsFormatted || "(Nenhuma URL de artigo listada na amostra)"}
${historySection}
TAREFA:
1. Em "resumoBlog", descreva em 2 frases (no idioma ${idioma}) qual é o nicho editorial, público-alvo e principais categorias do blog.
2. Em "sugestoes", sugira exatamente ${requestCount} NOVOS temas de artigos inéditos e complementares para publicar neste blog em ${idioma}.
REGRAS RIGOROSAS:
- Cada tema deve encaixar perfeitamente no nicho e público do blog.
- NÃO sugira nenhum assunto que já exista na lista de URLs/posts do sitemap acima.
- NÃO sugira nenhum tema que já apareça ou seja parecido com a lista de "TEMAS JÁ SUGERIDOS OU USADOS NO HISTÓRICO".
- Cada sugestão deve ter:
  - "tema": Título claro e atrativo para SEO (até 90 caracteres)
  - "descricao": Resumo objetivo da pauta e do ângulo do post (até 230 caracteres)
  - "palavrasChave": 3 a 5 palavras-chave estratégicas em ${idioma}
  - "justificativa": Explicação curta (1 frase) de por que esse tema é inédito e gera tráfego/AdSense para este blog.

Responda APENAS com JSON válido seguindo o schema.`;

  const aiResult = await generateArticleText(prompt, {
    responseSchema: SITEMAP_TOPICS_SCHEMA,
    userProvider,
  });

  const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/)?.[0];
  if (!jsonMatch) {
    throw new Error("A IA não devolveu sugestões em formato válido. Tente novamente.");
  }

  const parsed = JSON.parse(jsonMatch) as {
    resumoBlog?: unknown;
    sugestoes?: unknown;
  };

  const resumoBlog =
    typeof parsed.resumoBlog === "string"
      ? parsed.resumoBlog.trim().slice(0, 420)
      : "";

  const rawSugestoes = Array.isArray(parsed.sugestoes) ? parsed.sugestoes : [];

  const allBlockedPool = [...existingTitlesAndSlugs, ...combinedHistory];
  const accepted: Array<{
    tema: string;
    descricao: string;
    palavrasChave: string[];
    justificativa: string;
  }> = [];

  for (const item of rawSugestoes) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const tema = typeof obj.tema === "string" ? obj.tema.trim().slice(0, 100) : "";
    if (tema.length < 8) continue;

    if (
      isTopicDuplicate(tema, allBlockedPool) ||
      isTopicDuplicate(
        tema,
        accepted.map((a) => a.tema)
      )
    ) {
      continue;
    }

    const descricao =
      typeof obj.descricao === "string" ? obj.descricao.trim().slice(0, 280) : "";
    const justificativa =
      typeof obj.justificativa === "string"
        ? obj.justificativa.trim().slice(0, 240)
        : "";
    const palavrasChave = Array.isArray(obj.palavrasChave)
      ? obj.palavrasChave
          .filter((k): k is string => typeof k === "string")
          .map((k) => k.trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];

    accepted.push({
      tema,
      descricao,
      palavrasChave,
      justificativa,
    });

    if (accepted.length >= targetCount) break;
  }

  return {
    resumoBlog,
    accepted,
    rawCandidates: rawSugestoes
      .map((s) =>
        s && typeof s === "object" && typeof (s as Record<string, unknown>).tema === "string"
          ? ((s as Record<string, unknown>).tema as string).trim()
          : ""
      )
      .filter(Boolean),
    provedor: aiResult.provedor,
    modelo: aiResult.modelo,
  };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const discoverLinksFor = (searchParams.get("discoverLinksFor") ?? "").trim();

    if (discoverLinksFor) {
      try {
        const discovery = await discoverBlogSitemapData(discoverLinksFor);
        return NextResponse.json({
          siteOrigin: discovery.siteOrigin,
          siteLinksPool: selectDiverseSitemapSample(discovery.postUrls, 200),
        });
      } catch {
        return NextResponse.json({
          siteOrigin: discoverLinksFor,
          siteLinksPool: [],
        });
      }
    }

    const authCtx = await getAuthenticatedServerContext();
    if (!authCtx) {
      return NextResponse.json({
        authenticated: false,
        cloudAvailable: false,
        items: [],
        sites: [],
      });
    }

    const rawSiteOrigin = (searchParams.get("siteOrigin") ?? "").trim();

    let query = authCtx.supabase
      .from("blog_topic_suggestions")
      .select("*")
      .eq("user_id", authCtx.user.id)
      .order("created_at", { ascending: false })
      .limit(250);

    if (rawSiteOrigin) {
      query = query.eq("site_origin", rawSiteOrigin);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({
          authenticated: true,
          cloudAvailable: false,
          items: [],
          sites: [],
        });
      }
      throw new Error(error.message);
    }

    const rows = (data ?? []) as DbSuggestionRow[];
    const items = rows.map(mapDbRowToSuggestion);

    const sitesMap = new Map<
      string,
      { siteOrigin: string; sitemapUrl: string; count: number; lastUpdated: string }
    >();
    for (const item of items) {
      const existing = sitesMap.get(item.siteOrigin);
      if (!existing) {
        sitesMap.set(item.siteOrigin, {
          siteOrigin: item.siteOrigin,
          sitemapUrl: item.sitemapUrl,
          count: 1,
          lastUpdated: item.createdAt,
        });
      } else {
        existing.count += 1;
      }
    }

    return NextResponse.json({
      authenticated: true,
      cloudAvailable: true,
      items,
      sites: Array.from(sitesMap.values()),
    });
  } catch (err) {
    return NextResponse.json(
      { erro: (err as Error).message || "Erro ao carregar histórico de temas." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      url?: string;
      idioma?: string;
      plano?: string;
      excludeTopics?: unknown;
      count?: number;
    };

    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 500) {
      return NextResponse.json(
        { erro: "Adicione um link válido do seu blog ou site." },
        { status: 400 }
      );
    }

    const idioma =
      typeof body.idioma === "string" && body.idioma.trim()
        ? body.idioma.trim().slice(0, 60)
        : "Português (Brasil)";
    const targetCount = Math.min(Math.max(Number(body.count) || 6, 4), 8);
    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userTextProvider = pickUserTextProvider(userRuntime);

    const requestedPlano = normalizePlano(body.plano);

    const quotaDecision = userTextProvider
      ? null
      : await enforceGenerationQuota({
          req,
          requestedPlano,
          action: "verify_plan",
        });

    if (quotaDecision && !quotaDecision.allowed) {
      return NextResponse.json(
        {
          erro: quotaDecision.error,
          code: quotaDecision.code,
          quota: quotaDecision.snapshot,
        },
        { status: quotaDecision.status }
      );
    }

    let discovery: BlogSitemapDiscoveryResult;
    try {
      discovery = await discoverBlogSitemapData(rawUrl);
    } catch (err) {
      return NextResponse.json(
        {
          erro:
            (err as Error).message ||
            "Não foi possível conhecer as páginas do site informado.",
        },
        { status: 422 }
      );
    }

    const clientExcluded = normalizeClientExcludeList(body.excludeTopics);
    const authCtx = await getAuthenticatedServerContext();
    const dbHistoryTopics: string[] = [];
    const userArticleTopics: string[] = [];
    let cloudAvailable = false;

    if (authCtx) {
      const [historyRes, articlesRes] = await Promise.all([
        authCtx.supabase
          .from("blog_topic_suggestions")
          .select("topic")
          .eq("user_id", authCtx.user.id)
          .eq("site_origin", discovery.siteOrigin)
          .order("created_at", { ascending: false })
          .limit(200),
        authCtx.supabase
          .from("articles")
          .select("titulo, tema")
          .eq("user_id", authCtx.user.id)
          .order("criado_em", { ascending: false })
          .limit(120),
      ]);

      if (!historyRes.error) {
        cloudAvailable = true;
        for (const row of historyRes.data ?? []) {
          if (typeof row.topic === "string" && row.topic.trim()) {
            dbHistoryTopics.push(row.topic.trim());
          }
        }
      } else if (!isMissingTableError(historyRes.error)) {
        // Non-fatal: still proceed with client history
        cloudAvailable = false;
      }

      if (!articlesRes.error) {
        for (const row of articlesRes.data ?? []) {
          if (typeof row.titulo === "string" && row.titulo.trim()) {
            userArticleTopics.push(row.titulo.trim());
          }
          if (typeof row.tema === "string" && row.tema.trim()) {
            userArticleTopics.push(row.tema.trim());
          }
        }
      }
    }

    const existingTitlesAndSlugs = discovery.postUrls.map((p) => p.titleHint);
    const blockedHistoryTopics = Array.from(
      new Set([...dbHistoryTopics, ...clientExcluded, ...userArticleTopics])
    );

    let generation = await generateUniqueTopicsWithGemini({
      discovery,
      idioma,
      targetCount,
      existingTitlesAndSlugs,
      blockedHistoryTopics,
      userProvider: userTextProvider,
    });

    // If strict anti-repetition filtered everything out, try once more passing rejected candidates explicitly
    if (generation.accepted.length === 0 && generation.rawCandidates.length > 0) {
      generation = await generateUniqueTopicsWithGemini({
        discovery,
        idioma,
        targetCount,
        existingTitlesAndSlugs,
        blockedHistoryTopics,
        extraAvoidTopics: generation.rawCandidates,
        userProvider: userTextProvider,
      });
    }

    const primarySitemapUrl = discovery.sitemapsScanned[0] || discovery.siteOrigin;
    const nowIso = new Date().toISOString();

    let savedSuggestions: SavedBlogTopicSuggestion[] = generation.accepted.map(
      (s, idx) => ({
        id: `local-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        siteOrigin: discovery.siteOrigin,
        sitemapUrl: primarySitemapUrl,
        topic: s.tema,
        normalizedTopic: normalizeTopicKey(s.tema),
        description: s.descricao,
        keywords: s.palavrasChave,
        rationale: s.justificativa,
        status: "suggested" as const,
        createdAt: nowIso,
      })
    );

    let cloudSaved = false;
    if (authCtx && cloudAvailable && savedSuggestions.length > 0) {
      const upsertPayload = savedSuggestions.map((item) => ({
        user_id: authCtx.user.id,
        site_origin: item.siteOrigin,
        sitemap_url: item.sitemapUrl,
        normalized_topic: item.normalizedTopic,
        topic: item.topic,
        description: item.description,
        keywords: item.keywords,
        rationale: item.rationale,
        status: "suggested",
      }));

      const { data: upsertedRows, error: upsertError } = await authCtx.supabase
        .from("blog_topic_suggestions")
        .upsert(upsertPayload, {
          onConflict: "user_id,site_origin,normalized_topic",
          ignoreDuplicates: false,
        })
        .select("*");

      if (!upsertError && Array.isArray(upsertedRows) && upsertedRows.length > 0) {
        cloudSaved = true;
        savedSuggestions = (upsertedRows as DbSuggestionRow[]).map(
          mapDbRowToSuggestion
        );
      }
    }

    return NextResponse.json({
      siteOrigin: discovery.siteOrigin,
      siteTitle: discovery.siteTitle,
      siteDescription: discovery.siteDescription,
      sitemapsScanned: discovery.sitemapsScanned,
      totalUrlsFound: discovery.totalUrlsFound,
      existingSample: discovery.postUrls.slice(0, 12),
      siteLinksPool: selectDiverseSitemapSample(discovery.postUrls, 200),
      blogSummary: generation.resumoBlog,
      suggestions: savedSuggestions,
      cloudSaved,
      provedor: generation.provedor,
      modelo: generation.modelo,
      usedOwnKey: Boolean(userTextProvider),
    });
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          (err as Error).message ||
          "Erro inesperado ao conhecer o seu blog e gerar sugestões.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const authCtx = await getAuthenticatedServerContext();
    if (!authCtx) {
      return NextResponse.json(
        { erro: "Faça login para atualizar o histórico na nuvem." },
        { status: 401 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      siteOrigin?: string;
      normalizedTopic?: string;
      status?: string;
    };

    const nextStatus = body.status as TopicSuggestionStatus;
    if (!VALID_STATUSES.has(nextStatus)) {
      return NextResponse.json(
        { erro: "Status inválido. Use suggested, used ou dismissed." },
        { status: 400 }
      );
    }

    let query = authCtx.supabase
      .from("blog_topic_suggestions")
      .update({ status: nextStatus })
      .eq("user_id", authCtx.user.id);

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id
      );

    if (isUuid) {
      query = query.eq("id", id);
    } else if (body.siteOrigin && body.normalizedTopic) {
      query = query
        .eq("site_origin", body.siteOrigin.trim())
        .eq("normalized_topic", body.normalizedTopic.trim());
    } else {
      return NextResponse.json(
        { erro: "Informe o id ou o siteOrigin + normalizedTopic." },
        { status: 400 }
      );
    }

    const { error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ ok: true, cloudAvailable: false });
      }
      throw new Error(error.message);
    }

    return NextResponse.json({ ok: true, cloudAvailable: true });
  } catch (err) {
    return NextResponse.json(
      { erro: (err as Error).message || "Erro ao atualizar tema." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const authCtx = await getAuthenticatedServerContext();
    if (!authCtx) {
      return NextResponse.json(
        { erro: "Faça login para remover itens do histórico." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = (searchParams.get("id") ?? "").trim();
    const siteOrigin = (searchParams.get("siteOrigin") ?? "").trim();

    let query = authCtx.supabase
      .from("blog_topic_suggestions")
      .delete()
      .eq("user_id", authCtx.user.id);

    if (id) {
      query = query.eq("id", id);
    } else if (siteOrigin) {
      query = query.eq("site_origin", siteOrigin);
    } else {
      return NextResponse.json(
        { erro: "Informe id ou siteOrigin para excluir do histórico." },
        { status: 400 }
      );
    }

    const { error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ ok: true, cloudAvailable: false });
      }
      throw new Error(error.message);
    }

    return NextResponse.json({ ok: true, cloudAvailable: true });
  } catch (err) {
    return NextResponse.json(
      { erro: (err as Error).message || "Erro ao excluir do histórico." },
      { status: 500 }
    );
  }
}
