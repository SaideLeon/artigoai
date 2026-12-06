"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  History,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { PlanoGeracao } from "@/lib/types";
import { parseApiJsonResponse } from "@/lib/http-json";
import {
  pickRelatedSitemapLinks,
  type SitemapPostEntry,
} from "@/lib/sitemap-links";
import type {
  SavedBlogTopicSuggestion,
  TopicSuggestionStatus,
} from "@/app/api/sitemap-topics/route";

export type SitemapTopicApplyPayload = {
  tema: string;
  descricao: string;
  palavrasChave: string[];
  siteOrigin: string;
  relatedLinks: SitemapPostEntry[];
};

type ExistingSampleEntry = {
  url: string;
  titleHint: string;
  lastmod?: string;
};

type SitemapIdeasModalProps = {
  open: boolean;
  idioma: string;
  planoGeracao: PlanoGeracao;
  authenticated: boolean;
  onClose: () => void;
  onApplyTopic: (payload: SitemapTopicApplyPayload) => void;
};

const STORAGE_SITEMAP_HISTORY = "mulebi_sitemap_topic_history_v1";
const STORAGE_LAST_SITEMAP_URL = "mulebi_last_sitemap_url_v1";
const STORAGE_SITEMAP_LINKS_POOL = "mulebi_sitemap_links_pool_v1";

type StoredSitemapLinksMap = Record<string, SitemapPostEntry[]>;

export function readStoredSitemapPool(siteOrigin: string): SitemapPostEntry[] {
  if (typeof window === "undefined" || !siteOrigin) return [];
  try {
    const raw = localStorage.getItem(STORAGE_SITEMAP_LINKS_POOL);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredSitemapLinksMap;
    const list = parsed?.[siteOrigin];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function writeStoredSitemapPool(
  siteOrigin: string,
  entries: SitemapPostEntry[]
) {
  if (typeof window === "undefined" || !siteOrigin || !Array.isArray(entries)) {
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_SITEMAP_LINKS_POOL);
    const current: StoredSitemapLinksMap = raw ? JSON.parse(raw) : {};
    const valid = entries
      .filter((e) => e?.url && /^https?:\/\//i.test(e.url))
      .slice(0, 200);
    const next: StoredSitemapLinksMap = { ...current, [siteOrigin]: valid };
    const keys = Object.keys(next);
    if (keys.length > 12) {
      for (const k of keys.slice(0, keys.length - 12)) {
        delete next[k];
      }
    }
    localStorage.setItem(STORAGE_SITEMAP_LINKS_POOL, JSON.stringify(next));
  } catch {
    // Ignora quota cheia
  }
}

function normalizeLocalKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function deriveOriginClient(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed.replace(/^\/+/, "")}`;
    const u = new URL(withScheme);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

function readLocalHistory(): SavedBlogTopicSuggestion[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_SITEMAP_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalHistory(items: SavedBlogTopicSuggestion[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_SITEMAP_HISTORY,
      JSON.stringify(items.slice(0, 300))
    );
  } catch {
    // Ignora quota cheia
  }
}

function mergeHistoryItems(
  primary: SavedBlogTopicSuggestion[],
  secondary: SavedBlogTopicSuggestion[]
): SavedBlogTopicSuggestion[] {
  const map = new Map<string, SavedBlogTopicSuggestion>();
  for (const item of [...secondary, ...primary]) {
    if (!item?.siteOrigin || !item?.topic) continue;
    const norm = item.normalizedTopic || normalizeLocalKey(item.topic);
    const key = `${item.siteOrigin}::${norm}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, normalizedTopic: norm });
    } else {
      // Prefer cloud UUID or non-suggested explicit status or newer date
      const prevTime = Date.parse(prev.createdAt) || 0;
      const curTime = Date.parse(item.createdAt) || 0;
      const mergedStatus: TopicSuggestionStatus =
        item.status === "used" || prev.status === "used"
          ? "used"
          : item.status === "dismissed" || prev.status === "dismissed"
          ? "dismissed"
          : "suggested";
      const winner = curTime >= prevTime ? item : prev;
      map.set(key, {
        ...winner,
        normalizedTopic: norm,
        status: mergedStatus,
      });
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );
}

export default function SitemapIdeasModal({
  open,
  idioma,
  planoGeracao,
  authenticated,
  onClose,
  onApplyTopic,
}: SitemapIdeasModalProps) {
  const [urlInput, setUrlInput] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return localStorage.getItem(STORAGE_LAST_SITEMAP_URL) || "";
    } catch {
      return "";
    }
  });
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState("");
  const [modalTab, setModalTab] = useState<"suggestions" | "history">(
    "suggestions"
  );

  // Scan result state
  const [activeSiteOrigin, setActiveSiteOrigin] = useState("");
  const [siteTitle, setSiteTitle] = useState("");
  const [siteDescription, setSiteDescription] = useState("");
  const [sitemapsScanned, setSitemapsScanned] = useState<string[]>([]);
  const [totalUrlsFound, setTotalUrlsFound] = useState(0);
  const [blogSummary, setBlogSummary] = useState("");
  const [existingSample, setExistingSample] = useState<ExistingSampleEntry[]>(
    []
  );
  const [showSampleUrls, setShowSampleUrls] = useState(false);
  const [showAllSitemaps, setShowAllSitemaps] = useState(false);
  const [currentSuggestions, setCurrentSuggestions] = useState<
    SavedBlogTopicSuggestion[]
  >([]);
  const [cloudSavedNote, setCloudSavedNote] = useState<boolean | null>(null);

  // Persistent history across sessions (cloud + local merged)
  const [historyItems, setHistoryItems] = useState<SavedBlogTopicSuggestion[]>(
    []
  );
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadHistory = useCallback(async () => {
    const localItems = readLocalHistory();
    setHistoryItems(localItems);

    if (!authenticated) return;
    setHistoryLoading(true);
    try {
      const res = await fetch("/api/sitemap-topics", { cache: "no-store" });
      const parsed = await parseApiJsonResponse<{
        items?: SavedBlogTopicSuggestion[];
      }>(res);
      if (!parsed.ok || !parsed.data) return;
      if (Array.isArray(parsed.data.items)) {
        const merged = mergeHistoryItems(parsed.data.items, localItems);
        setHistoryItems(merged);
        writeLocalHistory(merged);
      }
    } catch {
      // Fallback para histórico local
    } finally {
      setHistoryLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadHistory();
    });
    return () => {
      active = false;
    };
  }, [open, loadHistory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onClose]);

  const savedSites = useMemo(() => {
    const map = new Map<
      string,
      { siteOrigin: string; sitemapUrl: string; count: number }
    >();
    for (const item of historyItems) {
      const prev = map.get(item.siteOrigin);
      if (!prev) {
        map.set(item.siteOrigin, {
          siteOrigin: item.siteOrigin,
          sitemapUrl: item.sitemapUrl || `${item.siteOrigin}/sitemap.xml`,
          count: 1,
        });
      } else {
        prev.count += 1;
      }
    }
    return Array.from(map.values());
  }, [historyItems]);

  const selectedOrigin =
    activeSiteOrigin || deriveOriginClient(urlInput) || "";

  const filteredHistory = useMemo(() => {
    if (!selectedOrigin) return historyItems;
    return historyItems.filter((item) => item.siteOrigin === selectedOrigin);
  }, [historyItems, selectedOrigin]);

  async function analisarESugerir(overrideUrl?: string) {
    const targetUrl = (overrideUrl ?? urlInput).trim();
    if (!targetUrl) {
      setErro(
        "Adicione o link do seu blog aqui para eu conhecer o seu site (ex.: https://www.maeemflor.site)."
      );
      return;
    }

    setErro("");
    setLoading(true);
    setModalTab("suggestions");

    try {
      localStorage.setItem(STORAGE_LAST_SITEMAP_URL, targetUrl);
    } catch {
      // ignore
    }

    try {
      const candidateOrigin = deriveOriginClient(targetUrl);
      const excludeTopics = historyItems
        .filter((h) => !candidateOrigin || h.siteOrigin === candidateOrigin)
        .map((h) => h.topic);

      const res = await fetch("/api/sitemap-topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          idioma,
          plano: planoGeracao,
          excludeTopics,
          count: 6,
        }),
      });

      const parsed = await parseApiJsonResponse<{
        erro?: string;
        suggestions?: SavedBlogTopicSuggestion[];
        siteOrigin?: string;
        siteLinksPool?: SitemapPostEntry[];
        existingSample?: SitemapPostEntry[];
        siteTitle?: string;
        siteDescription?: string;
        sitemapsScanned?: string[];
        totalUrlsFound?: number;
        blogSummary?: string;
        cloudSaved?: boolean;
      }>(res);
      if (!parsed.ok || !parsed.data) {
        throw new Error(
          parsed.errorMessage || "Não foi possível ler as páginas deste site."
        );
      }
      const data = parsed.data;

      const returnedSuggestions: SavedBlogTopicSuggestion[] = Array.isArray(
        data.suggestions
      )
        ? data.suggestions
        : [];

      const resolvedOrigin = data.siteOrigin || candidateOrigin;
      const poolEntries: SitemapPostEntry[] = Array.isArray(data.siteLinksPool)
        ? data.siteLinksPool
        : Array.isArray(data.existingSample)
        ? data.existingSample
        : [];
      if (resolvedOrigin && poolEntries.length > 0) {
        writeStoredSitemapPool(resolvedOrigin, poolEntries);
      }

      setActiveSiteOrigin(resolvedOrigin);
      setSiteTitle(data.siteTitle || "");
      setSiteDescription(data.siteDescription || "");
      setSitemapsScanned(
        Array.isArray(data.sitemapsScanned) ? data.sitemapsScanned : []
      );
      setTotalUrlsFound(Number(data.totalUrlsFound) || 0);
      setBlogSummary(data.blogSummary || "");
      setExistingSample(
        Array.isArray(data.existingSample) ? data.existingSample : []
      );
      setCurrentSuggestions(returnedSuggestions);
      setCloudSavedNote(Boolean(data.cloudSaved));

      if (returnedSuggestions.length > 0) {
        setHistoryItems((prev) => {
          const merged = mergeHistoryItems(returnedSuggestions, prev);
          writeLocalHistory(merged);
          return merged;
        });
      }
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function atualizarStatusTema(
    item: SavedBlogTopicSuggestion,
    status: TopicSuggestionStatus
  ) {
    setHistoryItems((prev) => {
      const next = prev.map((entry) =>
        entry.siteOrigin === item.siteOrigin &&
        entry.normalizedTopic === item.normalizedTopic
          ? { ...entry, status }
          : entry
      );
      writeLocalHistory(next);
      return next;
    });

    if (status === "dismissed") {
      setCurrentSuggestions((prev) =>
        prev.filter((s) => s.normalizedTopic !== item.normalizedTopic)
      );
    } else {
      setCurrentSuggestions((prev) =>
        prev.map((s) =>
          s.normalizedTopic === item.normalizedTopic ? { ...s, status } : s
        )
      );
    }

    if (authenticated) {
      try {
        await fetch("/api/sitemap-topics", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: item.id,
            siteOrigin: item.siteOrigin,
            normalizedTopic: item.normalizedTopic,
            status,
          }),
        });
      } catch {
        // Silencioso: já persistido localmente
      }
    }
  }

  async function removerItemHistorico(item: SavedBlogTopicSuggestion) {
    setHistoryItems((prev) => {
      const next = prev.filter(
        (entry) =>
          !(
            entry.siteOrigin === item.siteOrigin &&
            entry.normalizedTopic === item.normalizedTopic
          )
      );
      writeLocalHistory(next);
      return next;
    });

    if (authenticated && item.id && !item.id.startsWith("local-")) {
      try {
        await fetch(
          `/api/sitemap-topics?id=${encodeURIComponent(item.id)}`,
          { method: "DELETE" }
        );
      } catch {
        // ignore
      }
    }
  }

  async function limparHistoricoSite(siteOrigin: string) {
    setHistoryItems((prev) => {
      const next = prev.filter((entry) => entry.siteOrigin !== siteOrigin);
      writeLocalHistory(next);
      return next;
    });

    if (authenticated) {
      try {
        await fetch(
          `/api/sitemap-topics?siteOrigin=${encodeURIComponent(siteOrigin)}`,
          { method: "DELETE" }
        );
      } catch {
        // ignore
      }
    }
  }

  async function handleUsarTema(item: SavedBlogTopicSuggestion) {
    void atualizarStatusTema(item, "used");

    let pool = readStoredSitemapPool(item.siteOrigin);
    if (pool.length === 0 && item.siteOrigin === activeSiteOrigin && existingSample.length > 0) {
      pool = existingSample;
    }

    if (pool.length === 0 && item.siteOrigin) {
      try {
        const res = await fetch(
          `/api/sitemap-topics?discoverLinksFor=${encodeURIComponent(
            item.sitemapUrl || item.siteOrigin
          )}`
        );
        const parsed = await parseApiJsonResponse<{
          siteOrigin?: string;
          siteLinksPool?: SitemapPostEntry[];
        }>(res);
        if (parsed.ok && parsed.data) {
          const data = parsed.data;
          if (Array.isArray(data.siteLinksPool) && data.siteLinksPool.length > 0) {
            pool = data.siteLinksPool;
            writeStoredSitemapPool(data.siteOrigin || item.siteOrigin, pool);
          }
        }
      } catch {
        // Fallback silencioso
      }
    }

    const relatedLinks = pickRelatedSitemapLinks({
      entries: pool,
      tema: item.topic,
      descricao: item.description,
      palavrasChave: item.keywords,
      count: 4,
    });

    onApplyTopic({
      tema: item.topic.slice(0, 100),
      descricao: item.description.slice(0, 300),
      palavrasChave: item.keywords.slice(0, 6),
      siteOrigin: item.siteOrigin,
      relatedLinks,
    });
    onClose();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sitemap-ideas-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 via-white to-sky-50/60 px-5 py-4 dark:border-slate-800 dark:from-indigo-950/35 dark:via-slate-900 dark:to-sky-950/25">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-600 text-white shadow-xs">
              <Globe className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="sitemap-ideas-title"
                className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-lg"
              >
                Conhecer Seu Blog &amp; Gerar Novos Temas
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Adicione o link do seu site aqui para eu conhecer o seu blog, aprender os assuntos já publicados e sugerir temas inéditos sem repetir o histórico.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Fechar janela de ideias do blog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Input & Saved Sites */}
        <div className="shrink-0 border-b border-slate-100 bg-slate-50/60 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void analisarESugerir();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={urlInput}
                disabled={loading}
                onChange={(e) => {
                  setErro("");
                  setUrlInput(e.target.value);
                }}
                placeholder="Ex.: https://www.maeemflor.site"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !urlInput.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Conhecendo o site…</span>
                </>
              ) : currentSuggestions.length > 0 &&
                activeSiteOrigin === deriveOriginClient(urlInput) ? (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Sugerir Mais Inéditos</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Conhecer Site &amp; Sugerir</span>
                </>
              )}
            </button>
          </form>

          {savedSites.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Blogs no histórico:
              </span>
              {savedSites.slice(0, 6).map((site) => {
                const label = site.siteOrigin.replace(/^https?:\/\//i, "");
                const isSelected = selectedOrigin === site.siteOrigin;
                return (
                  <button
                    key={site.siteOrigin}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setUrlInput(site.siteOrigin);
                      setActiveSiteOrigin(site.siteOrigin);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      isSelected
                        ? "border-indigo-400 bg-indigo-50 text-indigo-800 dark:border-indigo-500/70 dark:bg-indigo-950/60 dark:text-indigo-200"
                        : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="rounded bg-slate-100 px-1 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                      {site.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Sub-navigation Tabs */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setModalTab("suggestions")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  modalTab === "suggestions"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  Novos Temas{" "}
                  {currentSuggestions.length > 0
                    ? `(${currentSuggestions.length})`
                    : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setModalTab("history")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  modalTab === "history"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>Histórico Anti-Repetição ({filteredHistory.length})</span>
              </button>
            </div>

            {historyLoading && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Loader2 className="h-3 w-3 animate-spin" />
                Sincronizando histórico…
              </span>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="studio-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {erro && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <p className="font-semibold">Erro ao ler o seu site</p>
                <p className="mt-0.5 leading-relaxed">{erro}</p>
              </div>
            </div>
          )}

          {modalTab === "suggestions" ? (
            <div className="space-y-4">
              {loading && (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-indigo-100 bg-indigo-50/40 px-6 py-10 text-center dark:border-indigo-900/40 dark:bg-indigo-950/20">
                  <Loader2 className="h-8 w-8 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <p className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">
                    Conhecendo o seu site e estudando os posts existentes…
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-400">
                    Estamos percorrendo automaticamente os artigos publicados no blog,
                    verificando o histórico anterior e criando pautas inéditas para o seu público.
                  </p>
                </div>
              )}

              {!loading && activeSiteOrigin && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {siteTitle || activeSiteOrigin}
                        </h3>
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {totalUrlsFound} artigos conhecidos
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                          <Layers className="h-3 w-3" />
                          {sitemapsScanned.length}{" "}
                          {sitemapsScanned.length === 1
                            ? "índice lido"
                            : "índices lidos"}
                        </span>
                        {totalUrlsFound > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                            <BookOpen className="h-3 w-3" />
                            Links guardados p/ Leia também
                          </span>
                        )}
                      </div>
                      {siteDescription && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {siteDescription}
                        </p>
                      )}
                    </div>

                    {cloudSavedNote !== null && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        {cloudSavedNote
                          ? "Salvo no histórico da conta"
                          : "Salvo no histórico local"}
                      </span>
                    )}
                  </div>

                  {blogSummary && (
                    <div className="mt-3 rounded-xl border border-indigo-200/70 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:bg-slate-900/80 dark:text-slate-200">
                      <span className="font-bold text-indigo-700 dark:text-indigo-300">
                        Leitura editorial do blog:{" "}
                      </span>
                      {blogSummary}
                    </div>
                  )}

                  {/* Site indexes & sample URLs toggles */}
                  <div className="mt-3 flex flex-wrap gap-3 text-[11px]">
                    {sitemapsScanned.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllSitemaps((v) => !v)}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                      >
                        {showAllSitemaps ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>
                          Ver {sitemapsScanned.length} página(s) de índice do site
                        </span>
                      </button>
                    )}

                    {existingSample.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSampleUrls((v) => !v)}
                        className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline dark:text-slate-300"
                      >
                        {showSampleUrls ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>
                          Amostra de posts já existentes ({existingSample.length})
                        </span>
                      </button>
                    )}
                  </div>

                  {showAllSitemaps && sitemapsScanned.length > 0 && (
                    <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                      {sitemapsScanned.map((sm) => (
                        <div
                          key={sm}
                          className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300"
                        >
                          <span className="truncate font-mono">{sm}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {showSampleUrls && existingSample.length > 0 && (
                    <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                      {existingSample.map((entry) => (
                        <div
                          key={entry.url}
                          className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1 last:border-b-0 last:pb-0 dark:border-slate-800"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {entry.titleHint}
                            </p>
                            <p className="truncate text-[10px] text-slate-400">
                              {entry.url}
                            </p>
                          </div>
                          <a
                            href={entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 text-indigo-600 hover:text-indigo-800 dark:text-indigo-400"
                            title="Abrir post em nova aba"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!loading && currentSuggestions.length > 0 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {currentSuggestions.map((item) => (
                    <article
                      key={`${item.siteOrigin}-${item.normalizedTopic}`}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition-colors hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold leading-snug text-slate-900 dark:text-slate-100">
                            {item.topic}
                          </h4>
                          {item.status === "used" && (
                            <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Usado
                            </span>
                          )}
                        </div>

                        {item.description && (
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {item.description}
                          </p>
                        )}

                        {item.keywords.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1">
                            {item.keywords.map((kw) => (
                              <span
                                key={kw}
                                className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        )}

                        {item.rationale && (
                          <p className="mt-2.5 rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-[11px] leading-snug text-indigo-900 dark:bg-indigo-950/35 dark:text-indigo-200">
                            <span className="font-semibold">Por que funciona: </span>
                            {item.rationale}
                          </p>
                        )}
                      </div>

                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => void atualizarStatusTema(item, "dismissed")}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          title="Descartar e nunca mais sugerir este tema"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Descartar</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleUsarTema(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                        >
                          <span>Usar no Estúdio</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {!loading &&
                currentSuggestions.length === 0 &&
                !activeSiteOrigin && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-800/30">
                    <BookOpen className="mx-auto h-9 w-9 text-indigo-500 dark:text-indigo-400" />
                    <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">
                      Adicione seu link aqui para eu conhecer o seu site
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Cole o endereço do seu blog (como{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        https://www.maeemflor.site
                      </span>
                      ) acima. O sistema analisa automaticamente os artigos que você já publicou, sugere pautas inéditas e guarda links do próprio site para colocar em{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Leia também
                      </span>
                      .
                    </p>
                  </div>
                )}

              {!loading &&
                currentSuggestions.length === 0 &&
                activeSiteOrigin && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 text-center dark:border-amber-800/60 dark:bg-amber-950/30">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Todos os temas desse lote foram descartados ou filtrados por
                      já existirem no histórico.
                    </p>
                    <button
                      type="button"
                      onClick={() => void analisarESugerir()}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Gerar Nova Rodada de Temas</span>
                    </button>
                  </div>
                )}
            </div>
          ) : (
            /* History Tab */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Todos os temas sugeridos, usados ou descartados ficam gravados
                  aqui para impedir repetições nas próximas análises.
                </p>
                {selectedOrigin && filteredHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void limparHistoricoSite(selectedOrigin)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Limpar histórico deste site</span>
                  </button>
                )}
              </div>

              {filteredHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 px-6 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Nenhum tema registrado ainda no histórico anti-repetição.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredHistory.map((item) => (
                    <div
                      key={`${item.siteOrigin}-${item.normalizedTopic}`}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {item.topic}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              item.status === "used"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : item.status === "dismissed"
                                ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                : "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                            }`}
                          >
                            {item.status === "used"
                              ? "Usado"
                              : item.status === "dismissed"
                              ? "Descartado"
                              : "Sugerido"}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {item.siteOrigin.replace(/^https?:\/\//i, "")}
                          </span>
                        </div>
                        {item.description && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleUsarTema(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                        >
                          <span>Usar</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removerItemHistorico(item)}
                          aria-label={`Remover ${item.topic} do histórico`}
                          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
