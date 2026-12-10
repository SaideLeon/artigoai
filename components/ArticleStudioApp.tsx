"use client";

import { useCallback, useState, useEffect, useRef } from "react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import HeroBanner from "@/components/HeroBanner";
import ArticleConfigForm from "@/components/ArticleConfigForm";
import ArticleWorkspace from "@/components/ArticleWorkspace";
import WhiteboardVideoWorkspace, {
  type ExternalWhiteboardPackage,
} from "@/components/WhiteboardVideoWorkspace";
import AudioStudioWorkspace, {
  type AudioToWhiteboardTransfer,
} from "@/components/AudioStudioWorkspace";
import {
  ArticlesListView,
  StatisticsView,
  SettingsView,
} from "@/components/LibraryViews";
import AdminEmailInbox from "@/components/AdminEmailInbox";
import InfoModal from "@/components/InfoModal";
import VoiceNarrationModal, {
  type VoiceNarrationApplyPayload,
} from "@/components/VoiceNarrationModal";
import SitemapIdeasModal, {
  readStoredSitemapPool,
  writeStoredSitemapPool,
  type SitemapTopicApplyPayload,
} from "@/components/SitemapIdeasModal";
import BloggerPublishModal, {
  type BloggerBlogOption,
  type BloggerPublishResponse,
} from "@/components/BloggerPublishModal";
import WordPressPublishModal, {
  type WordPressCategoryOption,
  type WordPressConnectTestResult,
  type WordPressPublishResponse,
  type WordPressPublishStatus,
} from "@/components/WordPressPublishModal";
import {
  buildContextualLinkCandidates,
  cleanHeadingAsterisks,
  convertAsterisksToHtmlBold,
  extractInlineLinkUrls,
  filterOwnBlogLinks,
  isSafeHttpUrl,
  normalizeArticleAsterisksToHtmlBold,
  normalizeBlogOriginInput,
  pickRelatedSitemapLinks,
  renderParagraphRichToHtml,
  splitReferenceAndLeiaTambemFontes,
  stripInlineFormatting,
  type SitemapPostEntry,
} from "@/lib/sitemap-links";
import type { RobotAnimationState } from "@/components/mascot/RobotAnimations";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "@/components/ThemeProvider";
import { useFullscreen } from "@/components/FullscreenProvider";
import {
  clearAllArticlesCloud,
  compressImageDataUrl,
  deleteArticleCloud,
  resolveSecoesImageUrls,
  sanitizeDocumentId,
  saveArticleCloud,
  saveUserSettings,
  subscribeUserArticles,
  subscribeUserPlan,
  subscribeUserSettings,
  toggleArticleFavoriteCloud,
  updateArticleContentCloud,
} from "@/lib/supabase-service";
import {
  DEFAULT_ESTILO_IMAGEM,
  FAIXAS_PALAVRAS,
  isValidEstiloImagemId,
  type ArtigoSalvo,
  type ConfiguracoesPadrao,
  type EstiloImagemId,
  type FaixaPalavrasId,
  type FontePesquisa,
  type HtmlExportMode,
  type ModoPesquisa,
  type NavTab,
  type NotificacaoItem,
  type PlanoGeracao,
  type Secao,
} from "@/lib/types";
import {
  FREE_PLAN,
  getPlanDisplayName,
  type BillingCycle,
} from "@/lib/pricing";
import { parseApiJsonResponse } from "@/lib/http-json";

const STORAGE_ARTICLES = "artigoai:artigos:v1";
const STORAGE_CONFIG = "artigoai:config:v1";
const STORAGE_PLAN = "artigoai:plano:v1";
const STORAGE_BLOGGER_PREFS = "mulebi:blogger:prefs:v1";
const STORAGE_WP_PREFS = "mulebi:wordpress:prefs:v1";

const DEFAULT_CONFIG: ConfiguracoesPadrao = {
  tomPadrao: "Informativo e Didático",
  idiomaPadrao: "Português (Brasil)",
  faixaPalavrasPadrao: "2000-2500",
  incluirImagensPadrao: true,
  estiloImagemPadrao: DEFAULT_ESTILO_IMAGEM,
  primeiraPessoaPadrao: true,
  pesquisaWebPadrao: "auto",
};

type QuotaErrorPayload = {
  erro?: string;
  code?: string;
};

class StudioApiError extends Error {
  code?: string;
  status: number;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "StudioApiError";
    this.status = status;
    this.code = code;
  }
}

type SuggestApiResponse = {
  temaSugerido?: string;
  palavrasChave?: string[];
  descricao?: string;
  tom?: string;
  faixaPalavras?: FaixaPalavrasId;
  primeiraPessoa?: boolean;
  pesquisaWeb?: ModoPesquisa;
};

type ResearchApiResponse = {
  pesquisou?: boolean;
  resumoPesquisa?: string;
  contextoPrimario?: string;
  fontes?: FontePesquisa[];
};

type OutlineApiResponse = {
  titulo: string;
  secoes: Secao[];
  quota?: unknown;
};

type SectionApiResponse = {
  texto: string;
  prompt?: string;
  quota?: unknown;
};

type ImageApiResponse = {
  url: string;
  quota?: {
    snapshot?: unknown;
    deductedArticleCredit?: boolean;
  };
};

async function postJson<T extends Record<string, unknown>>(
  url: string,
  corpo: unknown,
  signal?: AbortSignal
): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
    signal,
  });
  const parsed = await parseApiJsonResponse<
    Record<string, unknown> & QuotaErrorPayload
  >(r);
  if (!parsed.ok || !parsed.data) {
    throw new StudioApiError(
      parsed.errorMessage || "Erro desconhecido ao comunicar com o servidor.",
      parsed.status,
      parsed.code
    );
  }
  return parsed.data as unknown as T;
}

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function contarPalavras(secoes: Secao[]) {
  return secoes.reduce(
    (n, s) =>
      n +
      (stripInlineFormatting(s.texto ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean).length ?? 0),
    0
  );
}

export function buildArtigoHtmlSections(
  secoes: Secao[],
  fontes: FontePesquisa[] = [],
  options?: { minimalistTheme?: boolean }
): string {
  const minimalistTheme = Boolean(options?.minimalistTheme);
  const imgStyle =
    "display:block;max-width:100%;width:auto;height:auto;max-height:420px;margin:1rem auto;border-radius:8px;object-fit:contain";

  const corpo = secoes
    .map((s, idx) => {
      const cleanSecTitulo = cleanHeadingAsterisks(s.titulo);
      const safeImgSrc =
        s.img && (isSafeHttpUrl(s.img) || s.img.startsWith("data:image/"))
          ? escapeHtml(s.img)
          : "";
      return `<section style="margin-top:2.2rem"><h2>${idx + 1}. ${escapeHtml(
        cleanSecTitulo
      )}</h2>${
        safeImgSrc
          ? `<img src="${safeImgSrc}" alt="${escapeHtml(
              cleanSecTitulo
            )}" style="${imgStyle}">`
          : ""
      }${convertAsterisksToHtmlBold(s.texto ?? "")
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((p) => `<p>${renderParagraphRichToHtml(p, escapeHtml)}</p>`)
        .join("")}</section>`;
    })
    .join("");

  const { leiaTambem } = splitReferenceAndLeiaTambemFontes(fontes);

  const leiaTambemHtml =
    leiaTambem.length > 0
      ? minimalistTheme
        ? `<section style="margin-top:2rem;padding:0.9rem 1.15rem;border-left:3px solid currentColor"><h3 style="margin:0 0 0.5rem;font-size:1.05rem">Leia também</h3><ul style="margin:0;padding-left:1.2rem">${leiaTambem
            .map((item) => {
              const safeUrl = isSafeHttpUrl(item.url) ? item.url : "#";
              return `<li style="margin-bottom:0.35rem"><a href="${escapeHtml(
                safeUrl
              )}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                cleanHeadingAsterisks(item.titulo)
              )}</a></li>`;
            })
            .join("")}</ul></section>`
        : `<section style="margin-top:2.5rem;padding:1.25rem;border-radius:12px;background:#f0f9ff;border:1px solid #bae6fd"><h3 style="margin:0 0 0.6rem;font-size:1.05rem;color:#0f172a">Leia também</h3><ul style="margin:0;padding-left:1.2rem;font-size:0.95rem;color:#0369a1">${leiaTambem
            .map((item) => {
              const safeUrl = isSafeHttpUrl(item.url) ? item.url : "#";
              return `<li style="margin-bottom:0.4rem"><a href="${escapeHtml(
                safeUrl
              )}" target="_blank" rel="noopener noreferrer" style="color:#0369a1;font-weight:600;text-decoration:none">${escapeHtml(
                cleanHeadingAsterisks(item.titulo)
              )}</a></li>`;
            })
            .join("")}</ul></section>`
      : "";

  return `${corpo}${leiaTambemHtml}`;
}

export function buildArtigoHtmlDocument(
  titulo: string,
  descricao: string,
  secoes: Secao[],
  fontes: FontePesquisa[] = []
): string {
  const cleanTitulo = cleanHeadingAsterisks(titulo);
  const cleanDescricao = convertAsterisksToHtmlBold(descricao ?? "");
  const secoesHtml = buildArtigoHtmlSections(secoes, fontes);

  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(
    cleanTitulo
  )}</title></head><body style="max-width:760px;margin:2.5rem auto;padding:0 1.25rem;font-family:Georgia,serif;line-height:1.78;color:#1e293b"><h1>${escapeHtml(
    cleanTitulo
  )}</h1>${
    cleanDescricao
      ? `<p style="font-size:1.1rem;color:#475569">${renderParagraphRichToHtml(
          cleanDescricao,
          escapeHtml
        )}</p>`
      : ""
  }${secoesHtml}</body></html>`;
}

export function buildArtigoBloggerHtml(
  descricao: string,
  secoes: Secao[],
  fontes: FontePesquisa[] = []
): string {
  const cleanDescricao = convertAsterisksToHtmlBold(descricao ?? "").trim();
  const leadHtml = cleanDescricao
    ? `<p style="margin-bottom:1.25rem">${renderParagraphRichToHtml(
        cleanDescricao,
        escapeHtml
      )}</p>`
    : "";
  return `${leadHtml}${buildArtigoHtmlSections(secoes, fontes, {
    minimalistTheme: true,
  })}`;
}

function downloadArtigoHtml(
  titulo: string,
  descricao: string,
  secoes: Secao[],
  fontes: FontePesquisa[] = [],
  mode: HtmlExportMode = "full"
) {
  const html =
    mode === "sections"
      ? buildArtigoHtmlSections(secoes, fontes)
      : buildArtigoHtmlDocument(titulo, descricao, secoes, fontes);

  const slug =
    titulo
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "artigo";

  const objectUrl = URL.createObjectURL(
    new Blob([html], { type: "text/html" })
  );
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = mode === "sections" ? `${slug}-secoes.html` : `${slug}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when iframe clipboard permission blocks navigator.clipboard
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.className = "fixed -left-[9999px] top-0 opacity-0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function copyArtigoHtml(
  titulo: string,
  descricao: string,
  secoes: Secao[],
  fontes: FontePesquisa[] = [],
  mode: HtmlExportMode = "full"
): Promise<boolean> {
  const html =
    mode === "sections"
      ? buildArtigoHtmlSections(secoes, fontes)
      : buildArtigoHtmlDocument(titulo, descricao, secoes, fontes);
  return copyTextToClipboard(html);
}

export default function ArticleStudioApp() {
  const { user, profileReady, signInWithGoogle } = useAuth();
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<NavTab>("inicio");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [modalTipo, setModalTipo] = useState<
    "upgrade" | "ajuda" | "sobre" | null
  >(null);

  // Configuration state
  const [tema, setTema] = useState("");
  const [palavrasChave, setPalavrasChave] = useState<string[]>([]);
  const [descricao, setDescricao] = useState("");
  const [tom, setTom] = useState<string>(DEFAULT_CONFIG.tomPadrao);
  const [idioma, setIdioma] = useState<string>(DEFAULT_CONFIG.idiomaPadrao);
  const [faixaPalavras, setFaixaPalavras] = useState<FaixaPalavrasId>(
    DEFAULT_CONFIG.faixaPalavrasPadrao
  );
  const [incluirImagens, setIncluirImagens] = useState<boolean>(
    DEFAULT_CONFIG.incluirImagensPadrao
  );
  const [estiloImagem, setEstiloImagem] = useState<EstiloImagemId>(
    DEFAULT_CONFIG.estiloImagemPadrao ?? DEFAULT_ESTILO_IMAGEM
  );
  const [primeiraPessoa, setPrimeiraPessoa] = useState<boolean>(
    Boolean(DEFAULT_CONFIG.primeiraPessoaPadrao)
  );
  const [pesquisaWeb, setPesquisaWeb] = useState<ModoPesquisa>(
    DEFAULT_CONFIG.pesquisaWebPadrao ?? "auto"
  );
  const [planoGeracao, setPlanoGeracao] = useState<PlanoGeracao>("free");
  const [activePlanId, setActivePlanId] = useState<string>("free");
  const [monthlyLimit, setMonthlyLimit] = useState<number>(
    FREE_PLAN.artigosMes
  );
  const [monthlyUsed, setMonthlyUsed] = useState<number>(0);
  const [monthlyImagesLimit, setMonthlyImagesLimit] = useState<number>(
    FREE_PLAN.imagensMes
  );
  const [monthlyImagesUsed, setMonthlyImagesUsed] = useState<number>(0);
  const [hasSubscriptionPortal, setHasSubscriptionPortal] =
    useState<boolean>(false);
  const [highlightPlanId, setHighlightPlanId] = useState<string | null>(null);
  const [initialBillingCycle, setInitialBillingCycle] =
    useState<BillingCycle>("monthly");

  // Active article workspace state
  const [artigoAtualId, setArtigoAtualId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState("");
  const [secoes, setSecoes] = useState<Secao[]>([]);
  const [fontes, setFontes] = useState<FontePesquisa[]>([]);
  const [pesquisaUsada, setPesquisaUsada] = useState(false);
  const [estado, setEstado] = useState("");
  const [erroGeral, setErroGeral] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [sugerindo, setSugerindo] = useState(false);
  const [erroSugestao, setErroSugestao] = useState("");
  const [descricaoSugerida, setDescricaoSugerida] = useState(false);
  const [narracaoContexto, setNarracaoContexto] = useState("");
  const [linksReferencia, setLinksReferencia] = useState<string[]>([]);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [sitemapModalOpen, setSitemapModalOpen] = useState(false);
  const [sitemapSiteOrigin, setSitemapSiteOrigin] = useState("");
  const [blogUrl, setBlogUrl] = useState("");
  const [conhecendoBlog, setConhecendoBlog] = useState(false);
  const [erroBlogUrl, setErroBlogUrl] = useState("");
  const [leiaTambemLinks, setLeiaTambemLinks] = useState<FontePesquisa[]>([]);
  const [leiaTambemSeed, setLeiaTambemSeed] = useState(0);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);

  // Library & settings state
  const [artigosSalvos, setArtigosSalvos] = useState<ArtigoSalvo[]>([]);
  const [configPadrao, setConfigPadrao] =
    useState<ConfiguracoesPadrao>(DEFAULT_CONFIG);
  const [notificacoes, setNotificacoes] = useState<NotificacaoItem[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isUnlimited, setIsUnlimited] = useState(false);
  const [unlimitedSource, setUnlimitedSource] = useState<
    "admin" | "granted" | null
  >(null);
  const [unreadInboxCount, setUnreadInboxCount] = useState(0);

  // Blogger integration state
  const [bloggerConnected, setBloggerConnected] = useState(false);
  const [bloggerNeedsReconnect, setBloggerNeedsReconnect] = useState(false);
  const [bloggerLoadingStatus, setBloggerLoadingStatus] = useState(false);
  const [bloggerBlogs, setBloggerBlogs] = useState<BloggerBlogOption[]>([]);
  const [bloggerSelectedBlogId, setBloggerSelectedBlogId] = useState("");
  const [bloggerAutoPublish, setBloggerAutoPublish] = useState(false);
  const [bloggerDefaultIsDraft, setBloggerDefaultIsDraft] = useState(false);
  const [bloggerPublishing, setBloggerPublishing] = useState(false);
  const [bloggerModalOpen, setBloggerModalOpen] = useState(false);
  const [bloggerModalTarget, setBloggerModalTarget] = useState<{
    id?: string;
    titulo: string;
    descricao: string;
    palavrasChave: string[];
    secoes: Secao[];
    fontes: FontePesquisa[];
  } | null>(null);

  // WordPress (.org) integration state
  const [wpConnected, setWpConnected] = useState(false);
  const [wpLoadingStatus, setWpLoadingStatus] = useState(false);
  const [wpSiteUrl, setWpSiteUrl] = useState("");
  const [wpSiteName, setWpSiteName] = useState("");
  const [wpUsername, setWpUsername] = useState("");
  const [wpCategories, setWpCategories] = useState<WordPressCategoryOption[]>(
    []
  );
  const [wpAutoPublish, setWpAutoPublish] = useState(false);
  const [wpDefaultIsDraft, setWpDefaultIsDraft] = useState(false);
  const [wpPublishing, setWpPublishing] = useState(false);
  const [wpModalOpen, setWpModalOpen] = useState(false);
  const [wpModalTarget, setWpModalTarget] = useState<{
    id?: string;
    titulo: string;
    descricao: string;
    palavrasChave: string[];
    secoes: Secao[];
    fontes: FontePesquisa[];
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const migratedUidsRef = useRef<Set<string>>(new Set());
  const normalizedCloudIdsRef = useRef<Set<string>>(new Set());
  const notifiedEmailIdsRef = useRef<Set<string>>(new Set());
  const artigoAtualIdRef = useRef<string | null>(null);
  const activeSessionKeyRef = useRef<string | null>(null);
  const latestWorkspaceRef = useRef({
    titulo: "",
    descricao: "",
    secoes: [] as Secao[],
  });
  const bloggerRuntimeRef = useRef({
    connected: false,
    needsReconnect: false,
    selectedBlogId: "",
    autoPublish: false,
    defaultIsDraft: false,
  });
  const wpRuntimeRef = useRef({
    connected: false,
    autoPublish: false,
    defaultIsDraft: false,
  });
  const [pendingWhiteboardPkg, setPendingWhiteboardPkg] =
    useState<ExternalWhiteboardPackage | null>(null);
  const whiteboardTransferSeqRef = useRef(0);
  const handleConsumeWhiteboardPackage = useCallback((consumedId: string) => {
    setPendingWhiteboardPkg((prev) =>
      prev?.id === consumedId ? null : prev
    );
  }, []);

  const syncQuotaFromApi = useCallback((snapshot: unknown) => {
    if (!snapshot || typeof snapshot !== "object") return;
    const s = snapshot as {
      planId?: string;
      isUnlimited?: boolean;
      unlimitedSource?: "admin" | "granted" | null;
      monthlyArticlesUsed?: number;
      monthlyArticlesLimit?: number;
      monthlyImagesUsed?: number;
      monthlyImagesLimit?: number;
    };
    if (typeof s.isUnlimited === "boolean") {
      setIsUnlimited(s.isUnlimited);
      setUnlimitedSource(
        s.isUnlimited ? s.unlimitedSource ?? "granted" : null
      );
      if (s.isUnlimited) {
        setActivePlanId("unlimited");
      } else if (typeof s.planId === "string") {
        setActivePlanId(s.planId);
      }
    } else if (typeof s.planId === "string") {
      setActivePlanId(s.planId);
    }
    if (typeof s.monthlyArticlesUsed === "number") {
      setMonthlyUsed(s.monthlyArticlesUsed);
    }
    if (typeof s.monthlyArticlesLimit === "number") {
      setMonthlyLimit(s.monthlyArticlesLimit);
    }
    if (typeof s.monthlyImagesUsed === "number") {
      setMonthlyImagesUsed(s.monthlyImagesUsed);
    }
    if (typeof s.monthlyImagesLimit === "number") {
      setMonthlyImagesLimit(s.monthlyImagesLimit);
    }
  }, []);

  const refreshUsageSnapshot = useCallback(async () => {
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      const parsed = await parseApiJsonResponse<Record<string, unknown>>(res);
      if (!parsed.ok || !parsed.data) return;
      syncQuotaFromApi(parsed.data);
    } catch {
      // Ignora erro de rede não-crítico
    }
  }, [syncQuotaFromApi]);

  const refreshBloggerStatus = useCallback(async (forceRefresh = false) => {
    if (!user?.uid) {
      setBloggerConnected(false);
      setBloggerNeedsReconnect(false);
      setBloggerBlogs([]);
      setBloggerSelectedBlogId("");
      return;
    }

    setBloggerLoadingStatus(true);
    try {
      const url = forceRefresh
        ? "/api/blogger/status?refresh=1"
        : "/api/blogger/status";
      const res = await fetch(url, { cache: "no-store" });
      const parsed = await parseApiJsonResponse<{
        connected?: boolean;
        needsReconnect?: boolean;
        blogId?: string | null;
        blogs?: BloggerBlogOption[];
      }>(res);
      if (!parsed.ok || !parsed.data) {
        if (res.status === 401) {
          setBloggerConnected(false);
          setBloggerBlogs([]);
        }
        return;
      }
      const data = parsed.data;
      const nextConnected = Boolean(data.connected);
      const nextNeedsReconnect = Boolean(data.needsReconnect);
      const nextBlogs = Array.isArray(data.blogs) ? data.blogs : [];
      const nextSelected =
        (typeof data.blogId === "string" && data.blogId) ||
        nextBlogs[0]?.id ||
        "";

      setBloggerConnected(nextConnected);
      setBloggerNeedsReconnect(nextNeedsReconnect);
      setBloggerBlogs(nextBlogs);
      setBloggerSelectedBlogId(nextSelected);
    } catch {
      // Ignora erro de rede não-crítico
    } finally {
      setBloggerLoadingStatus(false);
    }
  }, [user?.uid]);

  const refreshWordPressStatus = useCallback(
    async (
      mode: "status" | "refresh" | "test" = "status"
    ): Promise<WordPressConnectTestResult | void> => {
      if (!user?.uid) {
        setWpConnected(false);
        setWpSiteUrl("");
        setWpSiteName("");
        setWpUsername("");
        setWpCategories([]);
        return mode === "test"
          ? { ok: false, message: "Entre com Google para testar o WordPress." }
          : undefined;
      }

      if (mode === "status") {
        setWpLoadingStatus(true);
      }
      try {
        const suffix =
          mode === "test" ? "?test=1" : mode === "refresh" ? "?refresh=1" : "";
        const res = await fetch(`/api/wordpress/status${suffix}`, {
          cache: "no-store",
        });
        const parsed = await parseApiJsonResponse<{
          connected?: boolean;
          testedOk?: boolean;
          testError?: string;
          siteUrl?: string | null;
          siteName?: string | null;
          username?: string | null;
          categories?: WordPressCategoryOption[];
        }>(res);
        if (!parsed.ok || !parsed.data) {
          if (res.status === 401) {
            setWpConnected(false);
            setWpCategories([]);
          }
          return mode === "test"
            ? {
                ok: false,
                message:
                  parsed.errorMessage ||
                  "Não foi possível consultar a conexão do WordPress.",
              }
            : undefined;
        }
        const data = parsed.data;

        const nextConnected = Boolean(data.connected);
        setWpConnected(nextConnected);
        setWpSiteUrl(typeof data.siteUrl === "string" ? data.siteUrl : "");
        setWpSiteName(typeof data.siteName === "string" ? data.siteName : "");
        setWpUsername(typeof data.username === "string" ? data.username : "");
        if (Array.isArray(data.categories)) {
          setWpCategories(data.categories);
        }

        if (mode === "test") {
          const ok = Boolean(data.testedOk);
          return {
            ok,
            message: ok
              ? `Conexão confirmada com ${
                  data.siteName || data.siteUrl || "WordPress"
                } (@${data.username || ""})!`
              : data.testError ||
                "Falha ao validar as credenciais guardadas do WordPress.",
            siteUrl: typeof data.siteUrl === "string" ? data.siteUrl : undefined,
            siteName:
              typeof data.siteName === "string" ? data.siteName : undefined,
            categories: Array.isArray(data.categories) ? data.categories : [],
          };
        }
      } catch {
        if (mode === "test") {
          return {
            ok: false,
            message: "Erro de rede ao testar a conexão com o WordPress.",
          };
        }
      } finally {
        if (mode === "status") {
          setWpLoadingStatus(false);
        }
      }
    },
    [user?.uid]
  );

  useEffect(() => {
    bloggerRuntimeRef.current = {
      connected: bloggerConnected,
      needsReconnect: bloggerNeedsReconnect,
      selectedBlogId: bloggerSelectedBlogId,
      autoPublish: bloggerAutoPublish,
      defaultIsDraft: bloggerDefaultIsDraft,
    };
  }, [
    bloggerConnected,
    bloggerNeedsReconnect,
    bloggerSelectedBlogId,
    bloggerAutoPublish,
    bloggerDefaultIsDraft,
  ]);

  useEffect(() => {
    wpRuntimeRef.current = {
      connected: wpConnected,
      autoPublish: wpAutoPublish,
      defaultIsDraft: wpDefaultIsDraft,
    };
  }, [wpConnected, wpAutoPublish, wpDefaultIsDraft]);

  useEffect(() => {
    artigoAtualIdRef.current = artigoAtualId;
  }, [artigoAtualId]);

  useEffect(() => {
    latestWorkspaceRef.current = { titulo, descricao, secoes };
  }, [titulo, descricao, secoes]);

  useEffect(() => {
    let mounted = true;
    Promise.resolve().then(() => {
      if (!mounted) return;
      try {
        const rawBloggerPrefs = localStorage.getItem(STORAGE_BLOGGER_PREFS);
        if (rawBloggerPrefs) {
          const parsed = JSON.parse(rawBloggerPrefs) as {
            autoPublish?: unknown;
            defaultIsDraft?: unknown;
          };
          if (typeof parsed.autoPublish === "boolean") {
            setBloggerAutoPublish(parsed.autoPublish);
          }
          if (typeof parsed.defaultIsDraft === "boolean") {
            setBloggerDefaultIsDraft(parsed.defaultIsDraft);
          }
        }
      } catch {
        // Ignora erro de localStorage
      }

      try {
        const rawWpPrefs = localStorage.getItem(STORAGE_WP_PREFS);
        if (rawWpPrefs) {
          const parsed = JSON.parse(rawWpPrefs) as {
            autoPublish?: unknown;
            defaultIsDraft?: unknown;
          };
          if (typeof parsed.autoPublish === "boolean") {
            setWpAutoPublish(parsed.autoPublish);
          }
          if (typeof parsed.defaultIsDraft === "boolean") {
            setWpDefaultIsDraft(parsed.defaultIsDraft);
          }
        }
      } catch {
        // Ignora erro de localStorage
      }

      try {
        const params = new URLSearchParams(window.location.search);
        const planParam =
          params.get("assinar") || params.get("comprar") || params.get("pacote");
        const cicloParam = params.get("ciclo");
        const caktoState = params.get("cakto");
        const bloggerState = params.get("blogger");

        if (cicloParam === "yearly") {
          setInitialBillingCycle("yearly");
        }

        if (bloggerState === "ok") {
          setEstado("Conta do Google Blogger conectada com sucesso!");
          window.history.replaceState({}, "", "/studio");
          void refreshBloggerStatus(true);
        } else if (bloggerState === "erro") {
          const reason = params.get("reason") || "";
          const reasonMessages: Record<string, string> = {
            auth: "Não foi possível conectar o Google Blogger: sua sessão não foi reconhecida no servidor. Verifique se entrou no mesmo domínio (criador.artificializar.site) e tente novamente.",
            state_missing:
              "O cookie de segurança OAuth não chegou no retorno do Google. Confira se a variável BLOGGER_REDIRECT_URI aponta exatamente para https://criador.artificializar.site/api/blogger/callback e se cookies estão ativos.",
            state_mismatch:
              "Validação de estado OAuth inválida no retorno do Google. Tente iniciar a conexão novamente a partir de /studio.",
            env_oauth:
              "Variáveis GOOGLE_CLIENT_ID ou GOOGLE_CLIENT_SECRET não configuradas na Vercel.",
            env_encryption:
              "Variável TOKEN_ENCRYPTION_KEY ausente ou inválida na Vercel (gere 32 bytes em base64 com: openssl rand -base64 32).",
            env_supabase_admin:
              "Variável SUPABASE_SERVICE_ROLE_KEY não configurada na Vercel.",
            token_redirect_uri_mismatch:
              "URL de redirecionamento divergente no Google Cloud (redirect_uri_mismatch). Confirme que o URI autorizado no OAuth e a variável BLOGGER_REDIRECT_URI são exatamente https://criador.artificializar.site/api/blogger/callback.",
            token_invalid_client:
              "Credenciais GOOGLE_CLIENT_ID ou GOOGLE_CLIENT_SECRET rejeitadas pelo Google (invalid_client). Verifique se copiou sem espaços extras.",
            token_invalid_grant:
              "Código de autorização OAuth expirado ou já utilizado. Clique em Conectar Google Blogger novamente.",
            token_exchange:
              "O Google recusou a troca do código OAuth por token. Confira o ID do cliente, segredo e URI de redirecionamento no Google Cloud.",
            google_denied:
              "Permissão recusada ou cancelada na tela de consentimento do Google.",
            google_org_internal:
              "O aplicativo OAuth no Google Cloud está em modo de teste ou interno — adicione sua conta em 'Usuários de teste' na Tela de permissão OAuth ou publique o app.",
            db_table_missing:
              "A tabela blogger_connections ainda não existe no Supabase. Execute o SQL de criação da tabela no Supabase SQL Editor.",
            db_upsert:
              "Não foi possível gravar a conexão na tabela blogger_connections do Supabase.",
            no_refresh_token:
              "O Google não retornou um refresh_token permanente. Remova o acesso anterior deste app nas configurações da sua Conta Google e reconecte.",
            missing_code:
              "O Google retornou sem o código de autorização OAuth (código: missing_code).",
            erro_interno:
              "Erro interno no servidor ao processar a conexão com o Google Blogger (código: erro_interno).",
          };
          const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
          setErroGeral(
            reasonMessages[reason] ||
              `Não foi possível conectar o Google Blogger (código: ${safeReason || "sem código"}).`
          );
          window.history.replaceState({}, "", "/studio");
        } else if (caktoState === "cancel") {
          setEstado(
            "Pagamento cancelado na Cakto. Você pode continuar no Plano Grátis ou escolher outro plano via Pix ou Cartão."
          );
          window.history.replaceState({}, "", "/studio");
        } else if (caktoState === "portal_return") {
          window.history.replaceState({}, "", "/studio");
        } else if (planParam && planParam !== "free" && !caktoState) {
          setHighlightPlanId(planParam);
          setModalTipo("upgrade");
          window.history.replaceState({}, "", "/studio");
        }

        const rawPlan = localStorage.getItem(STORAGE_PLAN);
        if (rawPlan === "paid" || rawPlan === "free") {
          setPlanoGeracao(rawPlan);
        }
      } catch {
        // Ignora erro de localStorage
      }
    });
    return () => {
      mounted = false;
    };
  }, [refreshBloggerStatus]);

  useEffect(() => {
    let mounted = true;
    Promise.resolve().then(() => {
      if (mounted) {
        void refreshBloggerStatus(false);
        void refreshWordPressStatus("status");
      }
    });
    return () => {
      mounted = false;
    };
  }, [refreshBloggerStatus, refreshWordPressStatus]);

  // Verifica pedido de retorno da Cakto após autenticar utilizador
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const caktoState = params.get("cakto");
    const statusParam = params.get("status");
    const orderId = params.get("order_id") || params.get("ref_id") || "";
    const shouldVerify =
      caktoState === "success" ||
      statusParam === "approved" ||
      statusParam === "paid" ||
      Boolean(orderId);
    if (!shouldVerify) return;

    void (async () => {
      try {
        setEstado("A confirmar pagamento na Cakto…");
        const query = orderId
          ? `?order_id=${encodeURIComponent(orderId)}`
          : "";
        const res = await fetch(`/api/cakto/verify-order${query}`);
        const parsed = await parseApiJsonResponse<{
          paid?: boolean;
          planId?: string;
          billingCycle?: BillingCycle;
          articlesPerMonth?: number;
          erro?: string;
        }>(res);
        const data = parsed.data ?? {};
        if (!mounted) return;

        if (parsed.ok && data.paid && data.planId) {
          setPlanoGeracao("paid");
          setActivePlanId(data.planId);
          setHasSubscriptionPortal(true);
          const limit = data.articlesPerMonth ?? FREE_PLAN.artigosMes;
          setMonthlyLimit(limit);
          setMonthlyUsed(0);
          void refreshUsageSnapshot();
          try {
            localStorage.setItem(STORAGE_PLAN, "paid");
          } catch {
            // Ignora
          }
          const planLabel = getPlanDisplayName(data.planId);
          setEstado(
            `Assinatura ${planLabel} confirmada via Cakto! ${limit} artigos por mês liberados.`
          );
          registrarNotificacao(
            "Assinatura Cakto confirmada",
            `Plano ${planLabel} (${limit} artigos/mês) ativo no Google Gemini`
          );
        } else {
          setErroGeral(
            data.erro ??
              "Pagamento ainda pendente de confirmação na Cakto. Se pagou via Pix, aguarde alguns instantes."
          );
          setEstado("");
        }
      } catch {
        if (mounted) {
          setErroGeral("Erro ao validar o pagamento da Cakto.");
          setEstado("");
        }
      } finally {
        if (mounted) {
          window.history.replaceState({}, "", "/studio");
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [user, refreshUsageSnapshot]);

  // Load persisted data after mount (localStorage fallback + Supabase real-time sync)
  useEffect(() => {
    let mounted = true;

    if (!user) {
      Promise.resolve().then(() => {
        if (!mounted) return;
        try {
          const rawArtigos = localStorage.getItem(STORAGE_ARTICLES);
          if (rawArtigos) {
            const parsedArtigos = JSON.parse(rawArtigos) as ArtigoSalvo[];
            if (Array.isArray(parsedArtigos)) {
              let anyNormalized = false;
              const normalizedArtigos = parsedArtigos.map((item) => {
                const res = normalizeArticleAsterisksToHtmlBold(item);
                if (res.changed) anyNormalized = true;
                return res.artigo;
              });
              setArtigosSalvos(normalizedArtigos);
              if (anyNormalized) {
                try {
                  localStorage.setItem(
                    STORAGE_ARTICLES,
                    JSON.stringify(normalizedArtigos)
                  );
                } catch {
                  // Ignora quota cheia
                }
              }
            }
          }
          const rawConfig = localStorage.getItem(STORAGE_CONFIG);
          if (rawConfig) {
            const parsed: Partial<ConfiguracoesPadrao> = JSON.parse(rawConfig);
            const merged: ConfiguracoesPadrao = {
              ...DEFAULT_CONFIG,
              ...parsed,
            };
            setConfigPadrao(merged);
            setTom(merged.tomPadrao);
            setIdioma(merged.idiomaPadrao);
            setFaixaPalavras(merged.faixaPalavrasPadrao);
            setIncluirImagens(merged.incluirImagensPadrao);
            setEstiloImagem(
              isValidEstiloImagemId(merged.estiloImagemPadrao)
                ? merged.estiloImagemPadrao
                : DEFAULT_ESTILO_IMAGEM
            );
            setPrimeiraPessoa(Boolean(merged.primeiraPessoaPadrao));
            setPesquisaWeb(merged.pesquisaWebPadrao ?? "auto");
          }
        } catch {
          // Ignora erro de localStorage indisponível
        }
      });
      return () => {
        mounted = false;
      };
    }

    if (!profileReady) {
      return () => {
        mounted = false;
      };
    }

    const uid = user.uid;

    const unsubSettings = subscribeUserSettings(uid, (remote) => {
      if (!mounted) return;
      setConfigPadrao((prev) => {
        const merged: ConfiguracoesPadrao = {
          tomPadrao: remote.tomPadrao ?? prev.tomPadrao,
          idiomaPadrao: remote.idiomaPadrao ?? prev.idiomaPadrao,
          faixaPalavrasPadrao:
            remote.faixaPalavrasPadrao ?? prev.faixaPalavrasPadrao,
          incluirImagensPadrao:
            remote.incluirImagensPadrao ?? prev.incluirImagensPadrao,
          estiloImagemPadrao:
            remote.estiloImagemPadrao ?? prev.estiloImagemPadrao,
          primeiraPessoaPadrao:
            remote.primeiraPessoaPadrao ?? prev.primeiraPessoaPadrao,
          pesquisaWebPadrao: remote.pesquisaWebPadrao ?? prev.pesquisaWebPadrao,
        };
        setTom(merged.tomPadrao);
        setIdioma(merged.idiomaPadrao);
        setFaixaPalavras(merged.faixaPalavrasPadrao);
        setIncluirImagens(merged.incluirImagensPadrao);
        setEstiloImagem(
          isValidEstiloImagemId(merged.estiloImagemPadrao)
            ? merged.estiloImagemPadrao
            : DEFAULT_ESTILO_IMAGEM
        );
        setPrimeiraPessoa(Boolean(merged.primeiraPessoaPadrao));
        setPesquisaWeb(merged.pesquisaWebPadrao ?? "auto");
        return merged;
      });
      if (remote.theme) {
        setTheme(remote.theme);
      }
    });

    const unsubArticles = subscribeUserArticles(uid, (remoteArticles) => {
      if (!mounted) return;

      // Migrate local guest articles into user's cloud collection once after sign-in
      if (!migratedUidsRef.current.has(uid)) {
        migratedUidsRef.current.add(uid);
        try {
          const rawLocal = localStorage.getItem(STORAGE_ARTICLES);
          if (rawLocal) {
            const localList: ArtigoSalvo[] = JSON.parse(rawLocal);
            if (Array.isArray(localList) && localList.length > 0) {
              const existingIds = new Set(
                remoteArticles.map((a) => sanitizeDocumentId(a.id))
              );
              const toUpload = localList.filter(
                (item) => !existingIds.has(sanitizeDocumentId(item.id))
              );
              for (const item of toUpload) {
                const { artigo: cleanedItem } =
                  normalizeArticleAsterisksToHtmlBold(item);
                void saveArticleCloud(uid, cleanedItem);
              }
            }
          }
        } catch {
          // Ignora erro ao migrar histórico local
        }
      }

      const normalizedRemote = remoteArticles.map((remoteItem) => {
        const res = normalizeArticleAsterisksToHtmlBold(remoteItem);
        if (
          res.changed &&
          !normalizedCloudIdsRef.current.has(res.artigo.id)
        ) {
          normalizedCloudIdsRef.current.add(res.artigo.id);
          void updateArticleContentCloud(
            uid,
            res.artigo.id,
            res.artigo.titulo,
            res.artigo.descricao,
            res.artigo.secoes,
            res.artigo.totalPalavras
          );
        }
        return res.artigo;
      });

      setArtigosSalvos(normalizedRemote);
      try {
        localStorage.setItem(
          STORAGE_ARTICLES,
          JSON.stringify(normalizedRemote)
        );
      } catch {
        // Ignora quota cheia
      }
    });

    const unsubPlan = subscribeUserPlan(uid, (info) => {
      if (!mounted) return;
      setActivePlanId(info.plan);
      setMonthlyLimit(info.monthlyLimit);
      setMonthlyUsed(info.monthlyUsed);
      setMonthlyImagesLimit(info.monthlyImagesLimit);
      setMonthlyImagesUsed(info.monthlyImagesUsed);
      setHasSubscriptionPortal(info.hasSubscriptionPortal);
      setIsUnlimited(info.isUnlimited);
      setUnlimitedSource(info.unlimitedSource);
      setPlanoGeracao(info.planoGeracao);
      try {
        localStorage.setItem(STORAGE_PLAN, info.planoGeracao);
      } catch {
        // Ignora
      }
    });

    Promise.resolve().then(() => {
      if (mounted) void refreshUsageSnapshot();
    });

    return () => {
      mounted = false;
      unsubSettings();
      unsubArticles();
      unsubPlan();
    };
  }, [user, profileReady, setTheme, refreshUsageSnapshot]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void refreshUsageSnapshot();
    });
    return () => {
      active = false;
    };
  }, [user?.uid, refreshUsageSnapshot]);

  useEffect(() => {
    if (!user?.uid) {
      Promise.resolve().then(() => {
        setIsAdmin(false);
        setUnreadInboxCount(0);
      });
      return;
    }

    let active = true;
    const checkAdminInbox = async () => {
      try {
        const res = await fetch("/api/admin/session", { cache: "no-store" });
        if (!active) return;
        const parsed = await parseApiJsonResponse<{
          isAdmin?: boolean;
          unreadInboxCount?: number;
          recentUnread?: Array<{
            id: string;
            subject: string;
            participantName: string;
            participantEmail: string;
            snippet: string;
            lastMessageAt: string;
          }>;
        }>(res);
        if (!parsed.ok || !parsed.data || !active) return;
        const payload = parsed.data;
        const adminOk = Boolean(payload.isAdmin);
        setIsAdmin(adminOk);
        if (adminOk) {
          setIsUnlimited(true);
          setUnlimitedSource("admin");
          setActivePlanId("unlimited");
          setPlanoGeracao("paid");
        }
        if (!adminOk) {
          setUnreadInboxCount(0);
          return;
        }

        const unreadTotal = Number(payload.unreadInboxCount ?? 0);
        setUnreadInboxCount(unreadTotal);

        const freshUnread = (payload.recentUnread ?? []).filter(
          (item) => !notifiedEmailIdsRef.current.has(item.id)
        );
        if (freshUnread.length > 0) {
          for (const item of freshUnread) {
            notifiedEmailIdsRef.current.add(item.id);
          }
          setNotificacoes((prev) => [
            ...freshUnread.slice(0, 3).map((item) => ({
              id: `inbox-${item.id}`,
              titulo: `Novo e-mail de ${item.participantName || item.participantEmail}`,
              detalhe: `${item.subject} — ${item.snippet}`,
              hora: new Date(item.lastMessageAt).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              lida: false,
            })),
            ...prev,
          ].slice(0, 12));
        }
      } catch {
        // Ignora erro de rede não-crítico
      }
    };

    Promise.resolve().then(() => {
      if (active) void checkAdminInbox();
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkAdminInbox();
      }
    }, 45_000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [user?.uid]);

  useEffect(() => {
    return () => {
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
    };
  }, []);

  function agendarSyncConteudoNuvem(
    articleId: string,
    novoTitulo: string,
    novaDescricao: string,
    novasSecoes: Secao[]
  ) {
    if (!user) return;
    const uid = user.uid;
    if (cloudSyncTimerRef.current) {
      window.clearTimeout(cloudSyncTimerRef.current);
    }
    cloudSyncTimerRef.current = window.setTimeout(() => {
      void updateArticleContentCloud(
        uid,
        articleId,
        novoTitulo,
        novaDescricao,
        novasSecoes,
        contarPalavras(novasSecoes)
      ).then((res) => {
        if (!res.ok) return;
        setArtigosSalvos((lista) => {
          const atualizada = lista.map((a) =>
            a.id === articleId
              ? {
                  ...a,
                  secoes: a.secoes.map((sec, idx) =>
                    res.secoes[idx]?.img ? { ...sec, img: res.secoes[idx].img } : sec
                  ),
                }
              : a
          );
          try {
            localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(atualizada));
          } catch {
            // Ignora quota cheia
          }
          return atualizada;
        });
        setSecoes((prev) =>
          prev.map((sec, idx) =>
            res.secoes[idx]?.img && sec.img?.startsWith("data:")
              ? { ...sec, img: res.secoes[idx].img }
              : sec
          )
        );
      });
    }, 650);
  }

  function persistirArtigos(lista: ArtigoSalvo[]) {
    setArtigosSalvos(lista);
    try {
      localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(lista));
    } catch {
      // Ignora quota cheia
    }
  }

  function registrarNotificacao(tituloNotif: string, detalhe: string) {
    const hora = new Date().toLocaleTimeString("pt-PT", {
      hour: "2-digit",
      minute: "2-digit",
    });
    setNotificacoes((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        titulo: tituloNotif,
        detalhe,
        hora,
        lida: false,
      },
      ...prev.slice(0, 9),
    ]);
  }

  function atualizarSecao(index: number, patch: Partial<Secao>) {
    setSecoes((prev) => {
      const next = prev.map((x, j) => (j === index ? { ...x, ...patch } : x));
      if (artigoAtualId) {
        setArtigosSalvos((lista) => {
          const atualizada = lista.map((a) =>
            a.id === artigoAtualId
              ? { ...a, secoes: next, totalPalavras: contarPalavras(next) }
              : a
          );
          try {
            localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(atualizada));
          } catch {
            // Ignora
          }
          return atualizada;
        });
        agendarSyncConteudoNuvem(
          artigoAtualId,
          latestWorkspaceRef.current.titulo,
          latestWorkspaceRef.current.descricao,
          next
        );
      }
      return next;
    });
  }

  async function gerarImagemSecao(
    index: number,
    prompt: string,
    signal?: AbortSignal,
    explicitSessionKey?: string,
    explicitEstiloImagem?: EstiloImagemId
  ): Promise<string | undefined> {
    atualizarSecao(index, { aGerarImagem: true, erro: undefined });
    try {
      const sessionKeyToSend =
        explicitSessionKey ??
        activeSessionKeyRef.current ??
        artigoAtualIdRef.current ??
        undefined;
      const res = await postJson<ImageApiResponse>(
        "/api/image",
        {
          prompt,
          estiloImagem: explicitEstiloImagem ?? estiloImagem,
          plano: planoGeracao,
          sessionKey: sessionKeyToSend,
        },
        signal
      );
      if (res.quota?.snapshot) {
        syncQuotaFromApi(res.quota.snapshot);
      }
      if (res.quota?.deductedArticleCredit) {
        registrarNotificacao(
          "Imagem extra gerada",
          "Este artigo ultrapassou 7 imagens; 1 crédito de artigo foi convertido em +7 slots de imagem."
        );
      }
      const url = res.url as string;
      const finalUrl =
        typeof url === "string" && url.startsWith("data:image/") && !user
          ? await compressImageDataUrl(url)
          : url;
      atualizarSecao(index, { img: finalUrl, aGerarImagem: false });
      return finalUrl;
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        atualizarSecao(index, { aGerarImagem: false });
        return undefined;
      }
      const msg = (e as Error).message;
      atualizarSecao(index, {
        erro: msg,
        aGerarImagem: false,
      });
      if (
        e instanceof StudioApiError &&
        (e.code === "monthly_image_limit_reached" ||
          e.code === "article_image_limit_reached" ||
          e.code === "paid_plan_required")
      ) {
        setErroGeral(msg);
      }
      return undefined;
    }
  }

  const faixaAtual =
    FAIXAS_PALAVRAS.find((f) => f.id === faixaPalavras) ?? FAIXAS_PALAVRAS[2];

  async function sugerirComIa() {
    if (
      (tema.trim().length < 3 && linksReferencia.length === 0) ||
      ocupado ||
      sugerindo
    ) {
      return;
    }
    setSugerindo(true);
    setErroSugestao("");
    try {
      const sug = await postJson<SuggestApiResponse>("/api/suggest", {
        tema: tema.trim(),
        idioma,
        plano: planoGeracao,
        links: linksReferencia,
      });
      if (!tema.trim() && typeof sug.temaSugerido === "string" && sug.temaSugerido) {
        setTema(sug.temaSugerido);
      }
      if (Array.isArray(sug.palavrasChave)) {
        setPalavrasChave(sug.palavrasChave);
      }
      if (typeof sug.descricao === "string") {
        setDescricao(sug.descricao);
        setDescricaoSugerida(Boolean(sug.descricao));
      }
      if (sug.tom) setTom(sug.tom);
      if (sug.faixaPalavras) setFaixaPalavras(sug.faixaPalavras);
      if (typeof sug.primeiraPessoa === "boolean") {
        setPrimeiraPessoa(sug.primeiraPessoa);
      }
      if (sug.pesquisaWeb) setPesquisaWeb(sug.pesquisaWeb);
    } catch (e) {
      setErroSugestao((e as Error).message);
    } finally {
      setSugerindo(false);
    }
  }

  async function carregarLinksDoBlog(
    rawSiteUrl: string,
    opts?: {
      temaHint?: string;
      descHint?: string;
      tagsHint?: string[];
      signal?: AbortSignal;
      forceRefresh?: boolean;
    }
  ): Promise<{
    siteOrigin: string;
    pool: SitemapPostEntry[];
    related: FontePesquisa[];
  }> {
    const cleanInput = rawSiteUrl.trim();
    const normOrigin = normalizeBlogOriginInput(cleanInput);
    if (!cleanInput || !normOrigin) {
      return { siteOrigin: "", pool: [], related: [] };
    }

    let resolvedOrigin = normOrigin;
    let pool = opts?.forceRefresh ? [] : readStoredSitemapPool(normOrigin);

    if (pool.length === 0) {
      const res = await fetch(
        `/api/sitemap-topics?discoverLinksFor=${encodeURIComponent(cleanInput)}`,
        { signal: opts?.signal }
      );
      const parsed = await parseApiJsonResponse<{
        siteOrigin?: string;
        siteLinksPool?: SitemapPostEntry[];
      }>(res);
      if (parsed.ok && parsed.data) {
        const data = parsed.data;
        if (data.siteOrigin) {
          resolvedOrigin =
            normalizeBlogOriginInput(data.siteOrigin) || normOrigin;
        }
        if (Array.isArray(data.siteLinksPool)) {
          pool = filterOwnBlogLinks(data.siteLinksPool, resolvedOrigin);
          if (pool.length > 0) {
            writeStoredSitemapPool(resolvedOrigin, pool);
          }
        }
      }
    } else {
      pool = filterOwnBlogLinks(pool, resolvedOrigin);
    }

    const relatedEntries = pickRelatedSitemapLinks({
      entries: pool,
      tema: opts?.temaHint ?? tema,
      descricao: opts?.descHint ?? descricao,
      palavrasChave: opts?.tagsHint ?? palavrasChave,
      count: 4,
      seedOffset: leiaTambemSeed,
    });

    const related: FontePesquisa[] = filterOwnBlogLinks(
      relatedEntries.map((entry) => ({
        titulo: entry.titleHint,
        url: entry.url,
        tipo: "leia_tambem" as const,
      })),
      resolvedOrigin
    );

    return { siteOrigin: resolvedOrigin, pool, related };
  }

  async function handleConhecerBlogInput(overrideUrl?: string) {
    const alvo = (overrideUrl ?? blogUrl).trim();
    setErroBlogUrl("");
    if (!alvo) {
      setErroBlogUrl("Adicione o link do seu blog para eu conhecer o site.");
      return;
    }
    const normOrigin = normalizeBlogOriginInput(alvo);
    if (!normOrigin) {
      setErroBlogUrl(
        "Link inválido. Informe um endereço válido como https://www.seusite.com."
      );
      return;
    }
    setConhecendoBlog(true);
    try {
      const discovered = await carregarLinksDoBlog(alvo, { forceRefresh: true });
      if (discovered.pool.length === 0) {
        setErroBlogUrl(
          "Não foi possível encontrar artigos publicados neste endereço."
        );
        return;
      }
      setSitemapSiteOrigin(discovered.siteOrigin);
      setBlogUrl(discovered.siteOrigin);
      setLeiaTambemSeed(0);
      setLeiaTambemLinks(discovered.related);
      setFontes((prev) => [
        ...discovered.related,
        ...prev.filter((f) => f.tipo !== "leia_tambem"),
      ]);
      setEstado(
        `Site conhecido: ${discovered.pool.length} artigos de ${discovered.siteOrigin.replace(
          /^https?:\/\//i,
          ""
        )} prontos para linkagem e "Leia também".`
      );
    } catch {
      setErroBlogUrl("Erro ao conectar com este endereço. Verifique o link.");
    } finally {
      setConhecendoBlog(false);
    }
  }

  async function gerarArtigo(overrides?: Partial<VoiceNarrationApplyPayload>) {
    const linksEfetivos = overrides?.links ?? linksReferencia;
    let temaEfetivo = (overrides?.tema ?? tema).trim();
    if ((!temaEfetivo && linksEfetivos.length === 0) || ocupado) return;
    const controller = new AbortController();
    abortRef.current = controller;

    setOcupado(true);
    setErroGeral("");
    setErroSugestao("");
    setErroBlogUrl("");
    setSecoes([]);
    setTitulo("");
    setFontes([]);
    setPesquisaUsada(false);
    setArtigoAtualId(null);

    const generationSessionKey = `art_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    activeSessionKeyRef.current = generationSessionKey;

    try {
      let descEfetiva = (overrides?.descricao ?? descricao).trim();
      let tagsEfetivas = overrides?.palavrasChave ?? palavrasChave;
      let tomEfetivo = overrides?.tom ?? tom;
      const idiomaEfetivo = overrides?.idioma ?? idioma;
      const faixaIdEfetiva = overrides?.faixaPalavras ?? faixaPalavras;
      let faixaEfetiva =
        FAIXAS_PALAVRAS.find((f) => f.id === faixaIdEfetiva) ?? faixaAtual;
      let primeiraPessoaEfetiva = overrides?.primeiraPessoa ?? primeiraPessoa;
      let pesquisaEfetiva = overrides?.pesquisaWeb ?? pesquisaWeb;
      const incluirImagensEfetivo =
        overrides?.incluirImagens ?? incluirImagens;
      const narracaoEfetiva = (overrides?.narracao ?? narracaoContexto).trim();
      const blogUrlEfetivo = (
        overrides?.blogUrl ??
        blogUrl ??
        sitemapSiteOrigin
      ).trim();

      if (!descEfetiva && tagsEfetivas.length === 0 && !narracaoEfetiva) {
        try {
          setEstado(
            linksEfetivos.length > 0
              ? "A ler os seus links de referência e a sugerir configurações…"
              : "A sugerir descrição, palavras-chave e estilo com IA…"
          );
          const sug = await postJson<SuggestApiResponse>(
            "/api/suggest",
            {
              tema: temaEfetivo,
              idioma: idiomaEfetivo,
              plano: planoGeracao,
              links: linksEfetivos,
            },
            controller.signal
          );
          if (!temaEfetivo && typeof sug.temaSugerido === "string" && sug.temaSugerido.trim()) {
            temaEfetivo = sug.temaSugerido.trim();
            setTema(temaEfetivo);
          }
          if (Array.isArray(sug.palavrasChave) && sug.palavrasChave.length > 0) {
            tagsEfetivas = sug.palavrasChave;
            setPalavrasChave(tagsEfetivas);
          }
          if (typeof sug.descricao === "string" && sug.descricao.trim()) {
            descEfetiva = sug.descricao.trim();
            setDescricao(descEfetiva);
            setDescricaoSugerida(true);
          }
          if (sug.tom) {
            tomEfetivo = sug.tom;
            setTom(tomEfetivo);
          }
          if (sug.faixaPalavras) {
            const encontrada = FAIXAS_PALAVRAS.find(
              (f) => f.id === sug.faixaPalavras
            );
            if (encontrada) {
              faixaEfetiva = encontrada;
              setFaixaPalavras(encontrada.id);
            }
          }
          if (typeof sug.primeiraPessoa === "boolean") {
            primeiraPessoaEfetiva = sug.primeiraPessoa;
            setPrimeiraPessoa(primeiraPessoaEfetiva);
          }
          if (sug.pesquisaWeb) {
            pesquisaEfetiva = sug.pesquisaWeb;
            setPesquisaWeb(pesquisaEfetiva);
          }
        } catch (sugErr) {
          if ((sugErr as Error).name === "AbortError") throw sugErr;
          if (sugErr instanceof StudioApiError && sugErr.status === 403) {
            throw sugErr;
          }
        }
      }

      if (!temaEfetivo && linksEfetivos.length > 0) {
        temaEfetivo = linksEfetivos[0];
        setTema(temaEfetivo);
      }

      // Resolve own-blog links strictly when user supplied their blog link
      const ownBlogOrigin = normalizeBlogOriginInput(blogUrlEfetivo);
      let ownBlogPool: SitemapPostEntry[] = [];
      let leiaTambemEfetivos: FontePesquisa[] = [];

      if (ownBlogOrigin) {
        try {
          const cachedMatchesOrigin =
            normalizeBlogOriginInput(sitemapSiteOrigin) === ownBlogOrigin;
          const existingFilteredLeia = cachedMatchesOrigin
            ? filterOwnBlogLinks(leiaTambemLinks, ownBlogOrigin)
            : [];

          setEstado("A conhecer os artigos do seu site para linkagem contextual…");
          const discovered = await carregarLinksDoBlog(blogUrlEfetivo, {
            temaHint: temaEfetivo,
            descHint: descEfetiva,
            tagsHint: tagsEfetivas,
            signal: controller.signal,
          });
          ownBlogPool = discovered.pool;

          if (existingFilteredLeia.length > 0) {
            leiaTambemEfetivos = existingFilteredLeia;
          } else {
            leiaTambemEfetivos = discovered.related;
          }

          if (discovered.siteOrigin) {
            setSitemapSiteOrigin(discovered.siteOrigin);
          }
          if (leiaTambemEfetivos.length > 0) {
            setLeiaTambemLinks(leiaTambemEfetivos);
          }
        } catch (blogErr) {
          if ((blogErr as Error).name === "AbortError") throw blogErr;
        }
      } else {
        leiaTambemEfetivos = [];
      }

      let contextoPesquisa = "";
      let contextoPrimario = "";
      let fontesPesquisadas: FontePesquisa[] = [];
      let usouPesquisa = false;

      if (pesquisaEfetiva !== "desativada" || linksEfetivos.length > 0) {
        setEstado(
          linksEfetivos.length > 0
            ? "A consultar os seus links de referência e apoio na web…"
            : narracaoEfetiva
            ? "A pesquisar fontes na web para conciliar com a sua narração…"
            : "A avaliar e pesquisar fontes atualizadas na web…"
        );
        const resPesquisa = await postJson<ResearchApiResponse>(
          "/api/research",
          {
            tema: temaEfetivo,
            descricao: descEfetiva,
            palavrasChave: tagsEfetivas,
            tom: tomEfetivo,
            idioma: idiomaEfetivo,
            modo: pesquisaEfetiva,
            narracao: narracaoEfetiva,
            links: linksEfetivos,
            plano: planoGeracao,
            sessionKey: generationSessionKey,
          },
          controller.signal
        );
        usouPesquisa = Boolean(resPesquisa.pesquisou);
        contextoPesquisa = resPesquisa.resumoPesquisa ?? "";
        contextoPrimario = resPesquisa.contextoPrimario ?? "";
        fontesPesquisadas = resPesquisa.fontes ?? [];
        setPesquisaUsada(usouPesquisa);
      }

      const seenFontesUrls = new Set<string>();
      const fontesCombinadas: FontePesquisa[] = [];
      for (const item of [...leiaTambemEfetivos, ...fontesPesquisadas]) {
        const cleanUrl = item.url?.trim();
        if (!cleanUrl || !isSafeHttpUrl(cleanUrl)) continue;
        const norm = cleanUrl.replace(/\/+$/, "");
        if (seenFontesUrls.has(norm)) continue;
        seenFontesUrls.add(norm);
        fontesCombinadas.push(item);
      }
      setFontes(fontesCombinadas);

      setEstado(
        narracaoEfetiva
          ? "A organizar a sua narração em secções estruturadas…"
          : "A criar o esboço estruturado…"
      );
      const esb = await postJson<OutlineApiResponse>(
        "/api/outline",
        {
          tema: temaEfetivo,
          secoes: faixaEfetiva.numSecoes,
          descricao: descEfetiva,
          palavrasChave: tagsEfetivas,
          tom: tomEfetivo,
          idioma: idiomaEfetivo,
          primeiraPessoa: primeiraPessoaEfetiva,
          contextoPesquisa,
          contextoPrimario,
          narracao: narracaoEfetiva,
          plano: planoGeracao,
          sessionKey: generationSessionKey,
        },
        controller.signal
      );
      if (esb.quota) {
        syncQuotaFromApi(esb.quota);
      }

      const tituloLimpo = cleanHeadingAsterisks(esb.titulo);
      let lista: Secao[] = esb.secoes.map((s) => ({
        ...s,
        titulo: cleanHeadingAsterisks(s.titulo),
      }));
      setTitulo(tituloLimpo);
      setSecoes(lista);

      const alvoPorSecao = Math.ceil(faixaEfetiva.alvoPalavras / lista.length);
      let resumo = "";
      const usedContextualUrls: string[] = [];

      for (let i = 0; i < lista.length; i++) {
        if (controller.signal.aborted) break;
        setEstado(`A escrever a secção ${i + 1} de ${lista.length}…`);

        const linksContextuais = buildContextualLinkCandidates({
          ownBlogLinks: ownBlogPool,
          referenceFontes: fontesPesquisadas,
          usedUrls: usedContextualUrls,
          maxBlogLinks: 6,
          maxRefLinks: 5,
        });

        const { texto, prompt, quota: secQuota } = await postJson<SectionApiResponse>(
          "/api/section",
          {
            titulo: tituloLimpo,
            indice: lista.map((s) => s.titulo),
            secao: lista[i],
            resumo,
            palavras: alvoPorSecao,
            tom: tomEfetivo,
            idioma: idiomaEfetivo,
            palavrasChave: tagsEfetivas,
            descricao: descEfetiva,
            primeiraPessoa: primeiraPessoaEfetiva,
            contextoPesquisa,
            contextoPrimario,
            narracao: narracaoEfetiva,
            estiloImagem,
            linksContextuais,
            linksJaUsados: usedContextualUrls,
            plano: planoGeracao,
            sessionKey: generationSessionKey,
          },
          controller.signal
        );
        if (secQuota) {
          syncQuotaFromApi(secQuota);
        }

        const textoLimpo = convertAsterisksToHtmlBold(texto ?? "");

        for (const newUrl of extractInlineLinkUrls(textoLimpo)) {
          if (!usedContextualUrls.includes(newUrl)) {
            usedContextualUrls.push(newUrl);
          }
        }

        lista = lista.map((s, j) =>
          j === i ? { ...s, texto: textoLimpo, prompt } : s
        );
        atualizarSecao(i, { texto: textoLimpo, prompt });
        resumo += `- ${lista[i].titulo}: ${stripInlineFormatting(textoLimpo).slice(0, 200)}…\n`;

        if (incluirImagensEfetivo && !controller.signal.aborted) {
          setEstado(`A gerar a imagem da secção ${i + 1} de ${lista.length}…`);
          const imgUrl = await gerarImagemSecao(
            i,
            prompt ?? lista[i].titulo,
            controller.signal,
            generationSessionKey,
            estiloImagem
          );
          if (imgUrl) {
            lista = lista.map((s, j) =>
              j === i ? { ...s, img: imgUrl } : s
            );
          }
        }
      }

      if (!controller.signal.aborted) {
        const novoId = generationSessionKey;
        const secoesParaLocal = !user
          ? await Promise.all(
              lista.map(async (s) =>
                s.img?.startsWith("data:image/")
                  ? { ...s, img: await compressImageDataUrl(s.img) }
                  : s
              )
            )
          : lista;

        const novoArtigo: ArtigoSalvo = {
          id: novoId,
          tema: temaEfetivo,
          titulo: tituloLimpo,
          descricao: convertAsterisksToHtmlBold(descEfetiva),
          palavrasChave: tagsEfetivas,
          tom: tomEfetivo,
          idioma: idiomaEfetivo,
          faixaPalavras: faixaEfetiva.id,
          primeiraPessoa: primeiraPessoaEfetiva,
          pesquisaUsada: usouPesquisa,
          fontes: fontesCombinadas,
          secoes: secoesParaLocal,
          criadoEm: new Date().toISOString(),
          favorito: false,
          totalPalavras: contarPalavras(secoesParaLocal),
        };

        setArtigoAtualId(novoId);
        setArtigosSalvos((prev) => {
          const atualizada = [
            novoArtigo,
            ...prev.filter((a) => a.id !== novoId),
          ];
          try {
            localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(atualizada));
          } catch {
            // Ignora quota cheia
          }
          return atualizada;
        });

        let secoesFinaisParaBlogger = secoesParaLocal;

        if (user) {
          setEstado("A guardar artigo e imagens no banco de dados…");
          const cloudRes = await saveArticleCloud(user.uid, novoArtigo);
          const artigoPersistido: ArtigoSalvo = {
            ...novoArtigo,
            secoes: cloudRes.secoes,
            totalPalavras: contarPalavras(cloudRes.secoes),
          };
          secoesFinaisParaBlogger = artigoPersistido.secoes;
          setSecoes(artigoPersistido.secoes);
          setArtigosSalvos((prev) => {
            const atualizada = prev.map((a) =>
              a.id === novoId ? artigoPersistido : a
            );
            try {
              localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(atualizada));
            } catch {
              // Ignora quota cheia
            }
            return atualizada;
          });
          if (!cloudRes.ok && cloudRes.error) {
            setErroGeral(
              `Artigo guardado localmente, mas houve falha ao sincronizar no Supabase: ${cloudRes.error}`
            );
          }
        }

        void refreshUsageSnapshot();

        const runtimeBlogger = bloggerRuntimeRef.current;
        const runtimeWp = wpRuntimeRef.current;
        const artigoFinalParaCms = secoesFinaisParaBlogger;
        const autoBloggerEnabled = Boolean(
          user &&
            runtimeBlogger.connected &&
            !runtimeBlogger.needsReconnect &&
            runtimeBlogger.autoPublish
        );
        const autoWpEnabled = Boolean(
          user && runtimeWp.connected && runtimeWp.autoPublish
        );

        let autoPublishedAny = false;

        if (autoBloggerEnabled) {
          setBloggerPublishing(true);
          setEstado(
            runtimeBlogger.defaultIsDraft
              ? "Artigo concluído! A enviar rascunho automaticamente para o Blogger…"
              : "Artigo concluído! A publicar automaticamente no Blogger…"
          );
          try {
            const contentHtml = buildArtigoBloggerHtml(
              convertAsterisksToHtmlBold(descEfetiva),
              artigoFinalParaCms,
              fontesCombinadas
            );
            const pubRes = await fetch("/api/blogger/publish", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title: tituloLimpo,
                content: contentHtml,
                labels: tagsEfetivas,
                blogId: runtimeBlogger.selectedBlogId || undefined,
                isDraft: runtimeBlogger.defaultIsDraft,
                articleId: novoId,
              }),
            });
            const pubParsed = await parseApiJsonResponse<{
              ok?: boolean;
              url?: string;
              isDraft?: boolean;
              erro?: string;
              code?: string;
            }>(pubRes);
            const pubData = pubParsed.data ?? {};
            if (pubParsed.ok && pubData.ok) {
              autoPublishedAny = true;
              setEstado(
                pubData.isDraft
                  ? "Artigo concluído, salvo e enviado como rascunho automático no Blogger!"
                  : "Artigo concluído, salvo e publicado automaticamente no Blogger!"
              );
              registrarNotificacao(
                pubData.isDraft
                  ? "Rascunho automático no Blogger"
                  : "Publicado automaticamente no Blogger",
                pubData.url || tituloLimpo
              );
            } else {
              if (pubData.code === "BLOGGER_RECONNECT_REQUIRED") {
                setBloggerNeedsReconnect(true);
              }
              setErroGeral(
                `Artigo salvo com sucesso, mas houve falha na publicação automática no Blogger: ${
                  pubData.erro || "erro desconhecido"
                }`
              );
            }
          } catch {
            // Erro de rede não impede concluir ou tentar WordPress
          } finally {
            setBloggerPublishing(false);
          }
        }

        if (autoWpEnabled) {
          setWpPublishing(true);
          setEstado(
            runtimeWp.defaultIsDraft
              ? "A enviar rascunho e imagens automaticamente para o WordPress…"
              : "A publicar artigo e imagens automaticamente no WordPress…"
          );
          try {
            const contentHtml = buildArtigoBloggerHtml(
              convertAsterisksToHtmlBold(descEfetiva),
              artigoFinalParaCms,
              fontesCombinadas
            );
            const wpRes = await fetch("/api/wordpress/publish", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title: tituloLimpo,
                content: contentHtml,
                tags: tagsEfetivas,
                categories: [],
                status: runtimeWp.defaultIsDraft ? "draft" : "publish",
                articleId: novoId,
              }),
            });
            const wpParsed = await parseApiJsonResponse<{
              ok?: boolean;
              url?: string;
              status?: string;
              erro?: string;
            }>(wpRes);
            const wpData = wpParsed.data ?? {};
            if (wpParsed.ok && wpData.ok) {
              autoPublishedAny = true;
              const isDraftWp = wpData.status === "draft";
              setEstado(
                isDraftWp
                  ? "Artigo concluído, salvo e enviado como rascunho automático no WordPress!"
                  : "Artigo concluído, salvo e publicado automaticamente no WordPress!"
              );
              registrarNotificacao(
                isDraftWp
                  ? "Rascunho automático no WordPress"
                  : "Publicado automaticamente no WordPress",
                wpData.url || tituloLimpo
              );
            } else {
              setErroGeral(
                `Artigo salvo com sucesso, mas houve falha na publicação automática no WordPress: ${
                  wpData.erro || "erro desconhecido"
                }`
              );
            }
          } catch {
            // Erro de rede não apaga artigo salvo
          } finally {
            setWpPublishing(false);
          }
        }

        if (!autoPublishedAny) {
          setEstado("Artigo concluído e guardado em Meus Artigos.");
          registrarNotificacao("Artigo concluído", esb.titulo);
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setEstado("Geração interrompida.");
      } else {
        setErroGeral((e as Error).message);
        setEstado("");
        if (
          e instanceof StudioApiError &&
          (e.code === "paid_plan_required" || e.code === "article_limit_reached")
        ) {
          setModalTipo("upgrade");
        }
      }
    } finally {
      activeSessionKeyRef.current = null;
      setOcupado(false);
      abortRef.current = null;
    }
  }

  function cancelarGeracao() {
    abortRef.current?.abort();
  }

  function handleUpdateTitulo(novo: string) {
    setTitulo(novo);
    if (artigoAtualId) {
      persistirArtigos(
        artigosSalvos.map((a) =>
          a.id === artigoAtualId ? { ...a, titulo: novo } : a
        )
      );
      agendarSyncConteudoNuvem(artigoAtualId, novo, descricao, secoes);
    }
  }

  function handleAddSecao() {
    const nova: Secao = {
      titulo: `Nova secção ${secoes.length + 1}`,
      objetivo: "Secção adicionada manualmente",
      texto: "",
    };
    const next = [...secoes, nova];
    setSecoes(next);
    if (artigoAtualId) {
      persistirArtigos(
        artigosSalvos.map((a) =>
          a.id === artigoAtualId ? { ...a, secoes: next } : a
        )
      );
      agendarSyncConteudoNuvem(artigoAtualId, titulo, descricao, next);
    }
  }

  function handleRemoveSecao(index: number) {
    const next = secoes.filter((_, i) => i !== index);
    setSecoes(next);
    if (artigoAtualId) {
      persistirArtigos(
        artigosSalvos.map((a) =>
          a.id === artigoAtualId
            ? { ...a, secoes: next, totalPalavras: contarPalavras(next) }
            : a
        )
      );
      agendarSyncConteudoNuvem(artigoAtualId, titulo, descricao, next);
    }
  }

  function toggleFavoritoPorId(id: string) {
    const target = artigosSalvos.find((a) => a.id === id);
    const nextFav = target ? !target.favorito : true;
    persistirArtigos(
      artigosSalvos.map((a) =>
        a.id === id ? { ...a, favorito: !a.favorito } : a
      )
    );
    if (user && profileReady) {
      void toggleArticleFavoriteCloud(user.uid, id, nextFav);
    }
  }

  function abrirArtigoSalvo(rawArtigo: ArtigoSalvo) {
    const { artigo, changed } = normalizeArticleAsterisksToHtmlBold(rawArtigo);

    setTema(artigo.tema);
    setTitulo(artigo.titulo);
    setDescricao(artigo.descricao);
    setPalavrasChave(artigo.palavrasChave);
    setTom(artigo.tom);
    setIdioma(artigo.idioma);
    setFaixaPalavras(artigo.faixaPalavras);
    setPrimeiraPessoa(Boolean(artigo.primeiraPessoa));
    setPesquisaUsada(Boolean(artigo.pesquisaUsada));
    const { leiaTambem } = splitReferenceAndLeiaTambemFontes(
      artigo.fontes ?? []
    );
    setFontes(artigo.fontes ?? []);
    setLeiaTambemLinks(leiaTambem);
    if (leiaTambem[0]?.url) {
      try {
        const origin = new URL(leiaTambem[0].url).origin;
        setSitemapSiteOrigin(origin);
        setBlogUrl(origin);
      } catch {
        setSitemapSiteOrigin("");
        setBlogUrl("");
      }
    } else {
      setSitemapSiteOrigin("");
      setBlogUrl("");
    }
    setSecoes(artigo.secoes);
    setArtigoAtualId(artigo.id);
    artigoAtualIdRef.current = artigo.id;

    if (changed) {
      setArtigosSalvos((prev) => {
        const atualizada = prev.map((a) => (a.id === artigo.id ? artigo : a));
        try {
          localStorage.setItem(STORAGE_ARTICLES, JSON.stringify(atualizada));
        } catch {
          // Ignora quota cheia
        }
        return atualizada;
      });
      if (user && profileReady) {
        normalizedCloudIdsRef.current.add(artigo.id);
        void updateArticleContentCloud(
          user.uid,
          artigo.id,
          artigo.titulo,
          artigo.descricao,
          artigo.secoes,
          artigo.totalPalavras
        );
      }
      setEstado(
        "Artigo carregado e marcações (*) substituídas automaticamente por negrito HTML (<strong>)."
      );
    } else {
      setEstado("Artigo carregado do histórico.");
    }

    setErroGeral("");
    setErroSugestao("");
    setNarracaoContexto("");
    setLinksReferencia(
      (artigo.fontes ?? [])
        .filter((f) => f.tipo === "primaria" && /^https?:\/\//i.test(f.url))
        .map((f) => f.url)
    );
    setDescricaoSugerida(false);
    setActiveTab("inicio");

    if (user && artigo.secoes.some((s) => Boolean(s.img))) {
      void resolveSecoesImageUrls(artigo.secoes).then((resolvedSecoes) => {
        if (artigoAtualIdRef.current !== artigo.id) return;
        setSecoes(resolvedSecoes);
      });
    }
  }

  function salvarConfigPadrao(nova: ConfiguracoesPadrao) {
    setConfigPadrao(nova);
    setTom(nova.tomPadrao);
    setIdioma(nova.idiomaPadrao);
    setFaixaPalavras(nova.faixaPalavrasPadrao);
    setIncluirImagens(nova.incluirImagensPadrao);
    setEstiloImagem(
      isValidEstiloImagemId(nova.estiloImagemPadrao)
        ? nova.estiloImagemPadrao
        : DEFAULT_ESTILO_IMAGEM
    );
    setPrimeiraPessoa(Boolean(nova.primeiraPessoaPadrao));
    setPesquisaWeb(nova.pesquisaWebPadrao ?? "auto");
    try {
      localStorage.setItem(STORAGE_CONFIG, JSON.stringify(nova));
    } catch {
      // Ignora
    }
    if (user && profileReady) {
      void saveUserSettings(user.uid, nova, theme);
    }
  }

  function persistBloggerPrefs(nextAuto: boolean, nextDraft: boolean) {
    try {
      localStorage.setItem(
        STORAGE_BLOGGER_PREFS,
        JSON.stringify({
          autoPublish: nextAuto,
          defaultIsDraft: nextDraft,
        })
      );
    } catch {
      // Ignora erro de localStorage
    }
  }

  function handleChangeBloggerAutoPublish(val: boolean) {
    setBloggerAutoPublish(val);
    persistBloggerPrefs(val, bloggerDefaultIsDraft);
  }

  function handleChangeBloggerDefaultIsDraft(val: boolean) {
    setBloggerDefaultIsDraft(val);
    persistBloggerPrefs(bloggerAutoPublish, val);
  }

  async function handleSelectBloggerBlog(blogId: string) {
    setBloggerSelectedBlogId(blogId);
    const chosen = bloggerBlogs.find((b) => b.id === blogId);
    try {
      await fetch("/api/blogger/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blogId,
          blogName: chosen?.name,
        }),
      });
    } catch {
      // Ignora erro de rede não-crítico
    }
  }

  async function handleDisconnectBlogger() {
    try {
      const res = await fetch("/api/blogger/status", { method: "DELETE" });
      if (res.ok) {
        setBloggerConnected(false);
        setBloggerNeedsReconnect(false);
        setBloggerBlogs([]);
        setBloggerSelectedBlogId("");
        handleChangeBloggerAutoPublish(false);
        setEstado("Conta do Google Blogger desconectada.");
      }
    } catch {
      setErroGeral("Não foi possível desconectar o Google Blogger.");
    }
  }

  function abrirModalBloggerWorkspace() {
    setBloggerModalTarget({
      id: artigoAtualId ?? undefined,
      titulo: cleanHeadingAsterisks(titulo),
      descricao,
      palavrasChave,
      secoes,
      fontes,
    });
    setBloggerModalOpen(true);
    if (user) {
      void refreshBloggerStatus(true);
    }
  }

  function abrirModalBloggerArtigo(artigo: ArtigoSalvo) {
    setBloggerModalTarget({
      id: artigo.id,
      titulo: cleanHeadingAsterisks(artigo.titulo),
      descricao: artigo.descricao,
      palavrasChave: artigo.palavrasChave ?? [],
      secoes: artigo.secoes,
      fontes: artigo.fontes ?? [],
    });
    setBloggerModalOpen(true);
    if (user) {
      void refreshBloggerStatus(true);
    }
  }

  async function handlePublishToBlogger(opts: {
    title: string;
    labels: string[];
    blogId: string;
    isDraft: boolean;
  }): Promise<BloggerPublishResponse> {
    const target = bloggerModalTarget ?? {
      id: artigoAtualId ?? undefined,
      titulo: cleanHeadingAsterisks(titulo),
      descricao,
      palavrasChave,
      secoes,
      fontes,
    };

    setBloggerPublishing(true);
    try {
      const contentHtml = buildArtigoBloggerHtml(
        target.descricao,
        target.secoes,
        target.fontes
      );
      const res = await fetch("/api/blogger/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: opts.title,
          content: contentHtml,
          labels: opts.labels,
          blogId: opts.blogId || bloggerSelectedBlogId || undefined,
          isDraft: opts.isDraft,
          articleId: target.id,
        }),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        url?: string;
        title?: string;
        status?: string;
        isDraft?: boolean;
        erro?: string;
        code?: string;
      }>(res);
      const data = parsed.data ?? {};

      if (!parsed.ok || !data.ok) {
        if (data.code === "BLOGGER_RECONNECT_REQUIRED") {
          setBloggerNeedsReconnect(true);
        }
        return {
          ok: false,
          error:
            data.erro ||
            parsed.errorMessage ||
            "Não foi possível publicar no Blogger.",
          code: data.code,
        };
      }

      setEstado(
        data.isDraft
          ? "Rascunho enviado para o Blogger com sucesso!"
          : "Artigo publicado no Blogger com sucesso!"
      );
      registrarNotificacao(
        data.isDraft ? "Rascunho enviado ao Blogger" : "Publicado no Blogger",
        data.url || opts.title
      );
      return {
        ok: true,
        url: data.url,
        title: data.title,
        status: data.status,
        isDraft: Boolean(data.isDraft),
      };
    } catch {
      return {
        ok: false,
        error: "Erro de rede ao comunicar com o servidor do Blogger.",
      };
    } finally {
      setBloggerPublishing(false);
    }
  }

  function persistWpPrefs(nextAuto: boolean, nextDraft: boolean) {
    try {
      localStorage.setItem(
        STORAGE_WP_PREFS,
        JSON.stringify({
          autoPublish: nextAuto,
          defaultIsDraft: nextDraft,
        })
      );
    } catch {
      // Ignora erro de localStorage
    }
  }

  function handleChangeWpAutoPublish(val: boolean) {
    setWpAutoPublish(val);
    persistWpPrefs(val, wpDefaultIsDraft);
  }

  function handleChangeWpDefaultIsDraft(val: boolean) {
    setWpDefaultIsDraft(val);
    persistWpPrefs(wpAutoPublish, val);
  }

  async function handleConnectWordPress(opts: {
    siteUrl: string;
    username: string;
    appPassword: string;
    testOnly?: boolean;
  }): Promise<WordPressConnectTestResult> {
    try {
      const res = await fetch("/api/wordpress/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        connected?: boolean;
        siteUrl?: string;
        siteName?: string;
        username?: string;
        categories?: WordPressCategoryOption[];
        erro?: string;
      }>(res);
      const data = parsed.data ?? {};

      if (!parsed.ok || !data.ok) {
        return {
          ok: false,
          message:
            data.erro ||
            parsed.errorMessage ||
            "Não foi possível validar a conexão com o WordPress.",
        };
      }

      if (!opts.testOnly && data.connected) {
        setWpConnected(true);
        setWpSiteUrl(data.siteUrl || "");
        setWpSiteName(data.siteName || data.siteUrl || "");
        setWpUsername(data.username || opts.username.trim());
        setWpCategories(Array.isArray(data.categories) ? data.categories : []);
        setEstado(
          `WordPress conectado com sucesso a ${
            data.siteName || data.siteUrl || "seu site"
          }!`
        );
      }

      return {
        ok: true,
        message: opts.testOnly
          ? `Ligação testada com sucesso em ${
              data.siteName || data.siteUrl
            } (@${data.username})! ${
              Array.isArray(data.categories)
                ? `${data.categories.length} categorias carregadas.`
                : ""
            }`
          : `Site WordPress conectado com sucesso (${
              data.siteName || data.siteUrl
            })!`,
        siteUrl: data.siteUrl,
        siteName: data.siteName,
        categories: Array.isArray(data.categories) ? data.categories : [],
      };
    } catch {
      return {
        ok: false,
        message: "Erro de rede ao comunicar com o servidor do WordPress.",
      };
    }
  }

  async function handleTestSavedWordPressConnection(): Promise<WordPressConnectTestResult> {
    const result = await refreshWordPressStatus("test");
    const finalResult: WordPressConnectTestResult = result ?? {
      ok: false,
      message: "Não foi possível validar a conexão com o WordPress.",
    };
    if (finalResult.ok) {
      setEstado(finalResult.message);
    } else {
      setErroGeral(finalResult.message);
    }
    return finalResult;
  }

  async function handleDisconnectWordPress() {
    try {
      const res = await fetch("/api/wordpress/status", { method: "DELETE" });
      if (res.ok) {
        setWpConnected(false);
        setWpSiteUrl("");
        setWpSiteName("");
        setWpUsername("");
        setWpCategories([]);
        handleChangeWpAutoPublish(false);
        setEstado("Ligação com o WordPress removida.");
      }
    } catch {
      setErroGeral("Não foi possível desconectar o WordPress.");
    }
  }

  function abrirModalWordPressWorkspace() {
    setWpModalTarget({
      id: artigoAtualId ?? undefined,
      titulo: cleanHeadingAsterisks(titulo),
      descricao,
      palavrasChave,
      secoes,
      fontes,
    });
    setWpModalOpen(true);
    if (user && wpConnected) {
      void refreshWordPressStatus("refresh");
    }
  }

  function abrirModalWordPressArtigo(artigo: ArtigoSalvo) {
    setWpModalTarget({
      id: artigo.id,
      titulo: cleanHeadingAsterisks(artigo.titulo),
      descricao: artigo.descricao,
      palavrasChave: artigo.palavrasChave ?? [],
      secoes: artigo.secoes,
      fontes: artigo.fontes ?? [],
    });
    setWpModalOpen(true);
    if (user && wpConnected) {
      void refreshWordPressStatus("refresh");
    }
  }

  async function handlePublishToWordPress(opts: {
    title: string;
    tags: string[];
    categories: string[];
    status: WordPressPublishStatus;
    scheduledDate?: string;
  }): Promise<WordPressPublishResponse> {
    const target = wpModalTarget ?? {
      id: artigoAtualId ?? undefined,
      titulo: cleanHeadingAsterisks(titulo),
      descricao,
      palavrasChave,
      secoes,
      fontes,
    };

    setWpPublishing(true);
    try {
      const contentHtml = buildArtigoBloggerHtml(
        target.descricao,
        target.secoes,
        target.fontes
      );
      const res = await fetch("/api/wordpress/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: opts.title,
          content: contentHtml,
          tags: opts.tags,
          categories: opts.categories,
          status: opts.status,
          scheduledDate: opts.scheduledDate,
          articleId: target.id,
        }),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        id?: number;
        url?: string;
        title?: string;
        status?: string;
        date?: string;
        uploadedImages?: number;
        erro?: string;
        code?: string;
      }>(res);
      const data = parsed.data ?? {};

      if (!parsed.ok || !data.ok) {
        return {
          ok: false,
          error:
            data.erro ||
            parsed.errorMessage ||
            "Não foi possível publicar no WordPress.",
          code: data.code,
        };
      }

      const finalStatus = data.status || opts.status;
      setEstado(
        finalStatus === "future"
          ? "Artigo agendado no WordPress com sucesso!"
          : finalStatus === "draft"
          ? "Rascunho enviado para o WordPress com sucesso!"
          : "Artigo publicado no WordPress com sucesso!"
      );
      registrarNotificacao(
        finalStatus === "future"
          ? "Agendado no WordPress"
          : finalStatus === "draft"
          ? "Rascunho enviado ao WordPress"
          : "Publicado no WordPress",
        data.url || opts.title
      );
      return {
        ok: true,
        id: data.id,
        url: data.url,
        title: data.title,
        status: finalStatus,
        date: data.date,
        uploadedImages: data.uploadedImages,
      };
    } catch {
      return {
        ok: false,
        error: "Erro de rede ao comunicar com o servidor do WordPress.",
      };
    } finally {
      setWpPublishing(false);
    }
  }

  function handleChangePlanoGeracao(novoPlano: PlanoGeracao) {
    setPlanoGeracao(novoPlano);
    try {
      localStorage.setItem(STORAGE_PLAN, novoPlano);
    } catch {
      // Ignora
    }
  }

  function handleAplicarNarracao(payload: VoiceNarrationApplyPayload) {
    setTema(payload.tema);
    setDescricao(payload.descricao);
    setDescricaoSugerida(Boolean(payload.descricao));
    setPalavrasChave(payload.palavrasChave);
    setTom(payload.tom);
    setIdioma(payload.idioma);
    setFaixaPalavras(payload.faixaPalavras);
    setIncluirImagens(payload.incluirImagens);
    setPrimeiraPessoa(payload.primeiraPessoa);
    setPesquisaWeb(payload.pesquisaWeb);
    setNarracaoContexto(payload.narracao);
    if (Array.isArray(payload.links)) {
      setLinksReferencia(payload.links);
    }
    const nextBlog = (payload.blogUrl ?? "").trim();
    setBlogUrl(nextBlog);
    if (!nextBlog) {
      setSitemapSiteOrigin("");
      setLeiaTambemLinks([]);
    }
    setVoiceModalOpen(false);
    setIsRecordingVoice(false);

    if (payload.autoGenerate) {
      void gerarArtigo(payload);
    } else if (nextBlog) {
      void handleConhecerBlogInput(nextBlog);
    }
  }

  const { isMaximized } = useFullscreen();
  const artigoAtualObj = artigosSalvos.find((a) => a.id === artigoAtualId);
  const totalFavoritos = artigosSalvos.filter((a) => a.favorito).length;
  const mascotState: RobotAnimationState =
    isRecordingVoice || voiceModalOpen
      ? "microphone"
      : ocupado && secoes.length > 0
      ? "writing"
      : ocupado || sugerindo
      ? "thinking"
      : estado.includes("concluído") ||
        (secoes.length > 0 && !erroGeral && secoes.every((s) => Boolean(s.texto)))
      ? "excited"
      : "idle";

  return (
    <div className="flex min-h-screen xl:h-screen xl:overflow-hidden bg-[#F4F6FB] dark:bg-slate-950 transition-colors duration-150">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalArtigos={artigosSalvos.length}
        totalFavoritos={totalFavoritos}
        onOpenModal={setModalTipo}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        ocupado={ocupado}
        planoGeracao={planoGeracao}
        activePlanId={activePlanId}
        monthlyLimit={monthlyLimit}
        monthlyUsed={monthlyUsed}
        monthlyImagesLimit={monthlyImagesLimit}
        monthlyImagesUsed={monthlyImagesUsed}
        isAdmin={isAdmin}
        isUnlimited={isUnlimited || isAdmin}
        unlimitedSource={isAdmin ? "admin" : unlimitedSource}
        unreadInboxCount={unreadInboxCount}
      />

      <div
        className={`flex min-w-0 min-h-0 flex-1 flex-col xl:overflow-hidden ${
          isMaximized ? "px-2.5 py-2 sm:px-4" : "px-4 py-4 sm:px-6 lg:px-8"
        }`}
      >
        <div className="shrink-0">
          <TopBar
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            notificacoes={notificacoes}
            onMarcarLidas={() =>
              setNotificacoes((prev) => prev.map((n) => ({ ...n, lida: true })))
            }
            onNavigate={setActiveTab}
            isAdmin={isAdmin}
            unreadInboxCount={unreadInboxCount}
          />
        </div>

        <div className="mx-auto flex min-h-0 w-full max-w-[1360px] maximize-container flex-1 flex-col gap-4 pb-6 xl:pb-1">
          {!isMaximized && (
            <div className="shrink-0">
              <HeroBanner mascotState={mascotState} />
            </div>
          )}

          {activeTab === "inicio" && (
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 xl:grid-cols-[410px_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
              <div className="min-h-0 xl:h-full">
                <ArticleConfigForm
                  tema={tema}
                  onChangeTema={setTema}
                  palavrasChave={palavrasChave}
                  onChangePalavrasChave={setPalavrasChave}
                  descricao={descricao}
                  onChangeDescricao={(val) => {
                    setDescricao(val);
                    setDescricaoSugerida(false);
                  }}
                  tom={tom}
                  onChangeTom={setTom}
                  idioma={idioma}
                  onChangeIdioma={setIdioma}
                  faixaPalavras={faixaPalavras}
                  onChangeFaixaPalavras={setFaixaPalavras}
                  incluirImagens={incluirImagens}
                  onChangeIncluirImagens={setIncluirImagens}
                  estiloImagem={estiloImagem}
                  onChangeEstiloImagem={setEstiloImagem}
                  primeiraPessoa={primeiraPessoa}
                  onChangePrimeiraPessoa={setPrimeiraPessoa}
                  pesquisaWeb={pesquisaWeb}
                  onChangePesquisaWeb={setPesquisaWeb}
                  planoGeracao={planoGeracao}
                  onChangePlanoGeracao={handleChangePlanoGeracao}
                  hasPaidSubscription={
                    activePlanId !== "free" || isUnlimited || isAdmin
                  }
                  isUnlimited={isUnlimited || isAdmin}
                  onOpenUpgrade={() => setModalTipo("upgrade")}
                  sugerindo={sugerindo}
                  erroSugestao={erroSugestao}
                  descricaoSugerida={descricaoSugerida}
                  onSugerirComIa={sugerirComIa}
                  ocupado={ocupado}
                  onGerar={() => void gerarArtigo()}
                  onCancelar={cancelarGeracao}
                  narracaoContexto={narracaoContexto}
                  onAbrirNarracao={() => setVoiceModalOpen(true)}
                  onClearNarracao={() => setNarracaoContexto("")}
                  onAbrirSitemapIdeas={() => setSitemapModalOpen(true)}
                  sitemapSiteOrigin={sitemapSiteOrigin}
                  blogUrl={blogUrl}
                  onChangeBlogUrl={(val) => {
                    setBlogUrl(val);
                    setErroBlogUrl("");
                    const norm = normalizeBlogOriginInput(val);
                    if (!val.trim()) {
                      setSitemapSiteOrigin("");
                      setLeiaTambemLinks([]);
                    } else if (norm && norm !== sitemapSiteOrigin) {
                      setLeiaTambemLinks([]);
                    }
                  }}
                  onConhecerBlog={() => void handleConhecerBlogInput()}
                  conhecendoBlog={conhecendoBlog}
                  erroBlogUrl={erroBlogUrl}
                  leiaTambemLinks={leiaTambemLinks}
                  onRemoverLeiaTambemLink={(urlToRemove) => {
                    setLeiaTambemLinks((prev) =>
                      prev.filter((l) => l.url !== urlToRemove)
                    );
                    setFontes((prev) =>
                      prev.filter(
                        (f) => !(f.tipo === "leia_tambem" && f.url === urlToRemove)
                      )
                    );
                  }}
                  onSortearLeiaTambem={() => {
                    const pool = readStoredSitemapPool(sitemapSiteOrigin);
                    if (pool.length === 0) return;
                    const nextSeed = leiaTambemSeed + 1;
                    setLeiaTambemSeed(nextSeed);
                    const picked = pickRelatedSitemapLinks({
                      entries: pool,
                      tema,
                      descricao,
                      palavrasChave,
                      count: 4,
                      seedOffset: nextSeed,
                    }).map((l) => ({
                      titulo: l.titleHint,
                      url: l.url,
                      tipo: "leia_tambem" as const,
                    }));
                    setLeiaTambemLinks(picked);
                    setFontes((prev) => [
                      ...picked,
                      ...prev.filter((f) => f.tipo !== "leia_tambem"),
                    ]);
                  }}
                  onLimparLeiaTambem={() => {
                    setLeiaTambemLinks([]);
                    setSitemapSiteOrigin("");
                    setBlogUrl("");
                    setFontes((prev) =>
                      prev.filter((f) => f.tipo !== "leia_tambem")
                    );
                  }}
                  linksReferencia={linksReferencia}
                  onChangeLinksReferencia={setLinksReferencia}
                />
              </div>

              <div className="min-h-0 xl:h-full">
                <ArticleWorkspace
                  titulo={titulo}
                  descricao={descricao}
                  palavrasChave={palavrasChave}
                  tom={tom}
                  idioma={idioma}
                  primeiraPessoa={primeiraPessoa}
                  pesquisaUsada={pesquisaUsada}
                  fontes={fontes}
                  alvoPalavras={faixaAtual.alvoPalavras}
                  secoes={secoes}
                  estado={estado}
                  erroGeral={erroGeral}
                  ocupado={ocupado}
                  favorito={artigoAtualObj?.favorito ?? false}
                  temArtigoSalvo={Boolean(artigoAtualObj)}
                  onToggleFavorito={() => {
                    if (artigoAtualId) toggleFavoritoPorId(artigoAtualId);
                  }}
                  onUpdateTitulo={handleUpdateTitulo}
                  onUpdateSecao={atualizarSecao}
                  onAddSecao={handleAddSecao}
                  onRemoveSecao={handleRemoveSecao}
                  onRegenerarImagem={(i, prompt) => gerarImagemSecao(i, prompt)}
                  onCopiarHtml={async (mode = "full") => {
                    const ok = await copyArtigoHtml(
                      titulo,
                      descricao,
                      secoes,
                      fontes,
                      mode
                    );
                    if (ok) {
                      registrarNotificacao(
                        mode === "sections"
                          ? "Secções HTML copiadas"
                          : "HTML completo copiado",
                        titulo
                      );
                    }
                    return ok;
                  }}
                  onExportarHtml={(mode = "full") => {
                    downloadArtigoHtml(titulo, descricao, secoes, fontes, mode);
                    registrarNotificacao(
                      mode === "sections"
                        ? "Secções HTML descarregadas"
                        : "HTML completo descarregado",
                      titulo
                    );
                  }}
                  onPublicarBlogger={abrirModalBloggerWorkspace}
                  bloggerConnected={bloggerConnected && !bloggerNeedsReconnect}
                  bloggerAutoPublish={bloggerAutoPublish}
                  bloggerPublishing={bloggerPublishing}
                  onPublicarWordPress={abrirModalWordPressWorkspace}
                  wpConnected={wpConnected}
                  wpAutoPublish={wpAutoPublish}
                  wpPublishing={wpPublishing}
                  onAplicarSugestao={(t, tags, desc) => {
                    setTema(t);
                    setPalavrasChave(tags);
                    setDescricao(desc);
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === "audio" && (
            <div className="min-h-0 flex-1 overflow-y-auto studio-scroll pr-1">
              <AudioStudioWorkspace
                planoGeracao={planoGeracao}
                idiomaPadrao={idioma}
                currentArticleTitle={cleanHeadingAsterisks(titulo)}
                currentArticleText={[
                  cleanHeadingAsterisks(titulo),
                  stripInlineFormatting(descricao),
                  ...secoes
                    .map(
                      (s) =>
                        `${cleanHeadingAsterisks(s.titulo)}. ${stripInlineFormatting(
                          s.texto ?? ""
                        )}`
                    )
                    .filter(Boolean),
                ]
                  .filter(Boolean)
                  .join("\n\n")}
                onQuotaSync={syncQuotaFromApi}
                onOpenUpgrade={() => setModalTipo("upgrade")}
                onNotify={registrarNotificacao}
                onSendToWhiteboard={(payload: AudioToWhiteboardTransfer) => {
                  whiteboardTransferSeqRef.current += 1;
                  setPendingWhiteboardPkg({
                    id: `audio-xfer-${whiteboardTransferSeqRef.current}`,
                    ...payload,
                  });
                  setActiveTab("video");
                  registrarNotificacao(
                    "Áudio enviado ao Whiteboard",
                    `${payload.filename} e legendas prontos para criar vídeo.`
                  );
                }}
              />
            </div>
          )}

          {activeTab === "video" && (
            <div className="min-h-0 flex-1 overflow-y-auto studio-scroll pr-1">
              <WhiteboardVideoWorkspace
                planoGeracao={planoGeracao}
                idiomaPadrao={idioma}
                currentArticleTitle={cleanHeadingAsterisks(titulo)}
                currentArticleExcerpt={descricao}
                onQuotaSync={syncQuotaFromApi}
                onOpenUpgrade={() => setModalTipo("upgrade")}
                onNotify={registrarNotificacao}
                pendingExternalPackage={pendingWhiteboardPkg}
                onConsumeExternalPackage={handleConsumeWhiteboardPackage}
              />
            </div>
          )}

          {(activeTab === "artigos" || activeTab === "favoritos") && (
            <div className="min-h-0 flex-1">
              <ArticlesListView
                apenasFavoritos={activeTab === "favoritos"}
                artigos={artigosSalvos}
                onAbrirArtigo={abrirArtigoSalvo}
                onToggleFavorito={toggleFavoritoPorId}
                onExcluirArtigo={(id) => {
                  persistirArtigos(artigosSalvos.filter((a) => a.id !== id));
                  if (artigoAtualId === id) setArtigoAtualId(null);
                  if (user && profileReady) {
                    void deleteArticleCloud(user.uid, id);
                  }
                }}
                onCopiarHtml={(a, mode = "full") =>
                  copyArtigoHtml(
                    a.titulo,
                    a.descricao,
                    a.secoes,
                    a.fontes ?? [],
                    mode
                  )
                }
                onBaixarHtml={(a, mode = "full") =>
                  downloadArtigoHtml(
                    a.titulo,
                    a.descricao,
                    a.secoes,
                    a.fontes ?? [],
                    mode
                  )
                }
                onPublicarBlogger={abrirModalBloggerArtigo}
                onPublicarWordPress={abrirModalWordPressArtigo}
                onIrParaInicio={() => setActiveTab("inicio")}
              />
            </div>
          )}

          {activeTab === "estatisticas" && (
            <div className="min-h-0 flex-1">
              <StatisticsView
                artigos={artigosSalvos}
                onAbrirArtigo={abrirArtigoSalvo}
                onIrParaInicio={() => setActiveTab("inicio")}
              />
            </div>
          )}

          {activeTab === "configuracoes" && (
            <div className="min-h-0 flex-1">
              <SettingsView
                key={`${configPadrao.tomPadrao}-${configPadrao.idiomaPadrao}-${configPadrao.faixaPalavrasPadrao}-${configPadrao.incluirImagensPadrao}-${configPadrao.estiloImagemPadrao ?? DEFAULT_ESTILO_IMAGEM}-${configPadrao.primeiraPessoaPadrao}-${configPadrao.pesquisaWebPadrao}`}
                config={configPadrao}
                onSaveConfig={salvarConfigPadrao}
                onLimparHistorico={() => {
                  persistirArtigos([]);
                  setArtigoAtualId(null);
                  if (user && profileReady) {
                    void clearAllArticlesCloud(user.uid);
                  }
                }}
                totalArtigos={artigosSalvos.length}
                authenticated={Boolean(user)}
                blogger={{
                  authenticated: Boolean(user),
                  connected: bloggerConnected,
                  needsReconnect: bloggerNeedsReconnect,
                  loading: bloggerLoadingStatus,
                  blogs: bloggerBlogs,
                  selectedBlogId: bloggerSelectedBlogId,
                  autoPublish: bloggerAutoPublish,
                  defaultIsDraft: bloggerDefaultIsDraft,
                  onSelectBlog: (id) => void handleSelectBloggerBlog(id),
                  onRefreshBlogs: () => void refreshBloggerStatus(true),
                  onDisconnect: handleDisconnectBlogger,
                  onChangeAutoPublish: handleChangeBloggerAutoPublish,
                  onChangeDefaultIsDraft: handleChangeBloggerDefaultIsDraft,
                }}
                wordpress={{
                  authenticated: Boolean(user),
                  connected: wpConnected,
                  loading: wpLoadingStatus,
                  siteUrl: wpSiteUrl,
                  siteName: wpSiteName,
                  username: wpUsername,
                  autoPublish: wpAutoPublish,
                  defaultIsDraft: wpDefaultIsDraft,
                  onOpenConnectModal: abrirModalWordPressWorkspace,
                  onTestConnection: async () => {
                    await handleTestSavedWordPressConnection();
                  },
                  onDisconnect: handleDisconnectWordPress,
                  onChangeAutoPublish: handleChangeWpAutoPublish,
                  onChangeDefaultIsDraft: handleChangeWpDefaultIsDraft,
                }}
              />
            </div>
          )}

          {activeTab === "emails" && isAdmin && (
            <div className="min-h-0 flex-1">
              <AdminEmailInbox
                embeddedInStudio
                onUnreadCountChange={setUnreadInboxCount}
              />
            </div>
          )}
        </div>
      </div>

      <InfoModal
        key={`${modalTipo ?? "closed"}-${initialBillingCycle}-${highlightPlanId ?? "none"}`}
        tipo={modalTipo}
        onClose={() => {
          setModalTipo(null);
          setHighlightPlanId(null);
        }}
        planoGeracao={planoGeracao}
        onSelectPlanoGeracao={handleChangePlanoGeracao}
        activePlanId={activePlanId}
        monthlyLimit={monthlyLimit}
        monthlyUsed={monthlyUsed}
        monthlyImagesLimit={monthlyImagesLimit}
        monthlyImagesUsed={monthlyImagesUsed}
        hasSubscriptionPortal={hasSubscriptionPortal}
        isUnlimited={isUnlimited || isAdmin}
        unlimitedSource={isAdmin ? "admin" : unlimitedSource}
        highlightPlanId={highlightPlanId}
        initialBillingCycle={initialBillingCycle}
        onPaymentConfirmed={({ planId, articlesPerMonth }) => {
          setPlanoGeracao("paid");
          setActivePlanId(planId);
          setMonthlyLimit(articlesPerMonth);
          setMonthlyUsed(0);
          void refreshUsageSnapshot();
          setHasSubscriptionPortal(true);
          setEstado(
            `Assinatura ${getPlanDisplayName(
              planId
            )} confirmada via Cakto! ${articlesPerMonth} artigos por mês liberados.`
          );
        }}
      />

      <VoiceNarrationModal
        key={voiceModalOpen ? "voice-modal-open" : "voice-modal-closed"}
        open={voiceModalOpen}
        initialTema={tema}
        initialIdioma={idioma}
        initialTom={tom}
        initialFaixaPalavras={faixaPalavras}
        initialIncluirImagens={incluirImagens}
        initialPrimeiraPessoa={primeiraPessoa}
        initialPesquisaWeb={pesquisaWeb}
        initialNarracao={narracaoContexto}
        initialLinks={linksReferencia}
        initialBlogUrl={blogUrl || sitemapSiteOrigin}
        planoGeracao={planoGeracao}
        onRecordingStateChange={setIsRecordingVoice}
        onClose={() => {
          setVoiceModalOpen(false);
          setIsRecordingVoice(false);
        }}
        onApply={handleAplicarNarracao}
      />

      <SitemapIdeasModal
        open={sitemapModalOpen}
        idioma={idioma}
        planoGeracao={planoGeracao}
        authenticated={Boolean(user)}
        onClose={() => setSitemapModalOpen(false)}
        onApplyTopic={(payload: SitemapTopicApplyPayload) => {
          setTema(payload.tema);
          setDescricao(payload.descricao);
          setPalavrasChave(payload.palavrasChave);
          setSitemapSiteOrigin(payload.siteOrigin);
          setBlogUrl(payload.siteOrigin);
          setErroBlogUrl("");
          setLeiaTambemSeed(0);
          setLeiaTambemLinks(
            filterOwnBlogLinks(
              payload.relatedLinks.map((link) => ({
                titulo: link.titleHint,
                url: link.url,
                tipo: "leia_tambem" as const,
              })),
              payload.siteOrigin
            )
          );
          setDescricaoSugerida(true);
          setErroSugestao("");
          setEstado(
            payload.relatedLinks.length > 0
              ? `Tema e ${payload.relatedLinks.length} links "Leia também" de ${payload.siteOrigin.replace(
                  /^https?:\/\//i,
                  ""
                )} aplicados.`
              : `Tema aplicado a partir do seu blog (${payload.siteOrigin.replace(
                  /^https?:\/\//i,
                  ""
                )}).`
          );
        }}
      />

      <BloggerPublishModal
        open={bloggerModalOpen}
        onClose={() => setBloggerModalOpen(false)}
        authenticated={Boolean(user)}
        onSignIn={() => void signInWithGoogle("/studio")}
        connected={bloggerConnected}
        needsReconnect={bloggerNeedsReconnect}
        loadingStatus={bloggerLoadingStatus}
        blogs={bloggerBlogs}
        selectedBlogId={bloggerSelectedBlogId}
        onSelectBlog={(id) => void handleSelectBloggerBlog(id)}
        onRefreshBlogs={() => void refreshBloggerStatus(true)}
        onDisconnect={handleDisconnectBlogger}
        autoPublish={bloggerAutoPublish}
        onChangeAutoPublish={handleChangeBloggerAutoPublish}
        defaultIsDraft={bloggerDefaultIsDraft}
        onChangeDefaultIsDraft={handleChangeBloggerDefaultIsDraft}
        articleTitle={
          bloggerModalTarget?.titulo ?? cleanHeadingAsterisks(titulo)
        }
        articleTags={bloggerModalTarget?.palavrasChave ?? palavrasChave}
        articleWordCount={contarPalavras(
          bloggerModalTarget?.secoes ?? secoes
        )}
        articleSectionsCount={
          (bloggerModalTarget?.secoes ?? secoes).length
        }
        onPublish={handlePublishToBlogger}
      />

      <WordPressPublishModal
        open={wpModalOpen}
        onClose={() => setWpModalOpen(false)}
        authenticated={Boolean(user)}
        onSignIn={() => void signInWithGoogle("/studio")}
        connected={wpConnected}
        loadingStatus={wpLoadingStatus}
        siteUrl={wpSiteUrl}
        siteName={wpSiteName}
        username={wpUsername}
        categories={wpCategories}
        autoPublish={wpAutoPublish}
        onChangeAutoPublish={handleChangeWpAutoPublish}
        defaultIsDraft={wpDefaultIsDraft}
        onChangeDefaultIsDraft={handleChangeWpDefaultIsDraft}
        onConnect={handleConnectWordPress}
        onTestSavedConnection={handleTestSavedWordPressConnection}
        onDisconnect={handleDisconnectWordPress}
        articleTitle={wpModalTarget?.titulo ?? cleanHeadingAsterisks(titulo)}
        articleTags={wpModalTarget?.palavrasChave ?? palavrasChave}
        articleWordCount={contarPalavras(wpModalTarget?.secoes ?? secoes)}
        articleSectionsCount={(wpModalTarget?.secoes ?? secoes).length}
        onPublish={handlePublishToWordPress}
      />
    </div>
  );
}
