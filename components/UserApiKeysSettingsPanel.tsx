"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Mic,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
import {
  GEMINI_MODEL_CATALOG,
  OPENAI_MODEL_CATALOG,
  USER_API_PROVIDER_CATALOG,
  type GeminiCatalogModel,
  type GeminiModelCategory,
  type MaskedUserApiKeyDto,
  type OpenAiCatalogModel,
  type OpenAiModelCategory,
  type PreferredAudioProvider,
  type PreferredImageProvider,
  type PreferredTextProvider,
  type ProviderCapability,
  type UserApiKeyPreferencesDto,
  type UserApiKeysStateResponse,
  type UserApiProviderId,
} from "@/lib/user-api-keys-catalog";

type ProviderDraft = {
  apiKey: string;
  modelOverride: string;
  imageModelOverride: string;
  audioModelOverride: string;
  transcribeModelOverride: string;
  baseUrl: string;
  isActive: boolean;
  showKey: boolean;
};

type ProviderFeedback = {
  type: "success" | "error";
  text: string;
};

type DiscoveredGeminiModelItem = {
  id: string;
  name: string;
  family: "Gemini 4" | "Gemini 3" | "Gemini 2.5" | "Nano Banana" | "Outros";
  category: GeminiModelCategory;
  description: string;
  tier?: "free" | "paid" | "preview" | "legacy";
  recommended?: boolean;
  source: "live" | "catalog";
};

type DiscoveredOpenAiModelItem = {
  id: string;
  name: string;
  family:
    | "GPT-6"
    | "GPT-5"
    | "GPT-4"
    | "GPT-Image"
    | "Audio & Realtime"
    | "Open-Weight & Outros";
  category: OpenAiModelCategory;
  description: string;
  recommended?: boolean;
  source: "live" | "catalog";
};

const CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  text: "Texto & Vídeo",
  search: "Pesquisa web",
  image: "Imagens",
  audio: "Áudio / Voz",
};

const GEMINI_CATEGORY_FILTERS: Array<{
  id: "all" | GeminiModelCategory;
  label: string;
}> = [
  { id: "all", label: "Todos" },
  { id: "text", label: "Texto & Vídeo" },
  { id: "image", label: "Imagens (Nano Banana)" },
  { id: "tts", label: "Voz / TTS" },
  { id: "live", label: "Live API" },
];

const OPENAI_CATEGORY_FILTERS: Array<{
  id: "all" | OpenAiModelCategory;
  label: string;
}> = [
  { id: "all", label: "Todos" },
  { id: "text", label: "Texto & Código" },
  { id: "image", label: "Imagens (GPT-Image)" },
  { id: "tts", label: "Voz / Audio" },
  { id: "transcribe", label: "Transcrição" },
  { id: "live", label: "Realtime & Live" },
];

const DEFAULT_PREFS: UserApiKeyPreferencesDto = {
  useCustomKeys: true,
  preferredTextProvider: "auto",
  preferredImageProvider: "auto",
  preferredAudioProvider: "auto",
};

function mapInitialCatalog(): DiscoveredGeminiModelItem[] {
  return GEMINI_MODEL_CATALOG.map((m: GeminiCatalogModel) => ({
    ...m,
    source: "catalog",
  }));
}

function mapInitialOpenAiCatalog(): DiscoveredOpenAiModelItem[] {
  return OPENAI_MODEL_CATALOG.map((m: OpenAiCatalogModel) => ({
    ...m,
    source: "catalog",
  }));
}

function buildInitialDrafts(
  keys: MaskedUserApiKeyDto[]
): Record<UserApiProviderId, ProviderDraft> {
  const byId = new Map(keys.map((k) => [k.provider, k]));
  const result = {} as Record<UserApiProviderId, ProviderDraft>;

  for (const entry of USER_API_PROVIDER_CATALOG) {
    const saved = byId.get(entry.id);
    result[entry.id] = {
      apiKey: "",
      modelOverride: saved?.modelOverride || entry.defaultModel,
      imageModelOverride:
        saved?.imageModelOverride || entry.defaultImageModel || "",
      audioModelOverride:
        saved?.audioModelOverride || entry.defaultAudioModel || "",
      transcribeModelOverride:
        saved?.transcribeModelOverride || entry.defaultTranscribeModel || "",
      baseUrl:
        saved?.baseUrl ||
        (entry.supportsCustomBaseUrl ? entry.defaultBaseUrl : ""),
      isActive: saved?.hasKey ? saved.isActive : true,
      showKey: false,
    };
  }

  return result;
}

export default function UserApiKeysSettingsPanel({
  authenticated,
}: {
  authenticated: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [migrationPending, setMigrationPending] = useState(false);
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);
  const [preferences, setPreferences] =
    useState<UserApiKeyPreferencesDto>(DEFAULT_PREFS);
  const [savedKeys, setSavedKeys] = useState<MaskedUserApiKeyDto[]>([]);
  const [drafts, setDrafts] = useState<Record<UserApiProviderId, ProviderDraft>>(
    () => buildInitialDrafts([])
  );
  const [expandedProvider, setExpandedProvider] =
    useState<UserApiProviderId | null>(null);
  const [savingProvider, setSavingProvider] =
    useState<UserApiProviderId | null>(null);
  const [testingProvider, setTestingProvider] =
    useState<UserApiProviderId | null>(null);
  const [deletingProvider, setDeletingProvider] =
    useState<UserApiProviderId | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalSuccess, setGlobalSuccess] = useState<string | null>(null);
  const [feedbackByProvider, setFeedbackByProvider] = useState<
    Partial<Record<UserApiProviderId, ProviderFeedback>>
  >({});

  // Explorador de modelos Gemini
  const [geminiModels, setGeminiModels] = useState<DiscoveredGeminiModelItem[]>(
    () => mapInitialCatalog()
  );
  const [geminiModelsSource, setGeminiModelsSource] = useState<
    "live" | "catalog"
  >("catalog");
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);
  const [geminiModelsError, setGeminiModelsError] = useState<string | null>(
    null
  );
  const [geminiSearch, setGeminiSearch] = useState("");
  const [geminiCategoryFilter, setGeminiCategoryFilter] = useState<
    "all" | GeminiModelCategory
  >("all");
  const [showGeminiExplorer, setShowGeminiExplorer] = useState(true);

  // Explorador de modelos OpenAI
  const [openAiModels, setOpenAiModels] = useState<DiscoveredOpenAiModelItem[]>(
    () => mapInitialOpenAiCatalog()
  );
  const [openAiModelsSource, setOpenAiModelsSource] = useState<
    "live" | "catalog"
  >("catalog");
  const [loadingOpenAiModels, setLoadingOpenAiModels] = useState(false);
  const [openAiModelsError, setOpenAiModelsError] = useState<string | null>(
    null
  );
  const [openAiSearch, setOpenAiSearch] = useState("");
  const [openAiCategoryFilter, setOpenAiCategoryFilter] = useState<
    "all" | OpenAiModelCategory
  >("all");
  const [showOpenAiExplorer, setShowOpenAiExplorer] = useState(true);

  const applyServerState = useCallback((state: UserApiKeysStateResponse) => {
    setMigrationPending(Boolean(state.migrationPending));
    setEncryptionConfigured(state.encryptionConfigured !== false);
    setPreferences({
      ...DEFAULT_PREFS,
      ...(state.preferences ?? {}),
    });
    const list = Array.isArray(state.keys) ? state.keys : [];
    setSavedKeys(list);
    setDrafts((prev) => {
      const next = buildInitialDrafts(list);
      for (const entry of USER_API_PROVIDER_CATALOG) {
        if (prev[entry.id]?.apiKey) {
          next[entry.id].apiKey = prev[entry.id].apiKey;
          next[entry.id].showKey = prev[entry.id].showKey;
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setGlobalError(null);
      try {
        const res = await fetch("/api/user-api-keys", {
          method: "GET",
          cache: "no-store",
        });
        const parsed = await parseApiJsonResponse<UserApiKeysStateResponse>(res);
        if (cancelled) return;
        if (!parsed.ok || !parsed.data) {
          setGlobalError(
            parsed.errorMessage || "Não foi possível carregar suas chaves de API."
          );
          return;
        }
        applyServerState(parsed.data);
      } catch {
        if (!cancelled) {
          setGlobalError("Falha de rede ao consultar suas chaves de API.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyServerState, authenticated]);

  const savedByProvider = useMemo(() => {
    const map = new Map<UserApiProviderId, MaskedUserApiKeyDto>();
    for (const item of savedKeys) {
      map.set(item.provider, item);
    }
    return map;
  }, [savedKeys]);

  const activeConfiguredCount = useMemo(
    () => savedKeys.filter((k) => k.hasKey && k.isActive).length,
    [savedKeys]
  );

  const totalConfiguredCount = useMemo(
    () => savedKeys.filter((k) => k.hasKey).length,
    [savedKeys]
  );

  const isGeminiOnlyMode =
    preferences.useCustomKeys &&
    preferences.preferredTextProvider === "gemini" &&
    preferences.preferredImageProvider === "gemini" &&
    (preferences.preferredAudioProvider ?? "auto") === "gemini";

  const isOpenAiOnlyMode =
    preferences.useCustomKeys &&
    preferences.preferredTextProvider === "openai" &&
    preferences.preferredImageProvider === "openai" &&
    (preferences.preferredAudioProvider ?? "auto") === "openai";

  const filteredGeminiModels = useMemo(() => {
    const q = geminiSearch.trim().toLowerCase();
    return geminiModels.filter((m) => {
      if (m.category === "transcribe") return false;
      if (
        geminiCategoryFilter !== "all" &&
        m.category !== geminiCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.family.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [geminiCategoryFilter, geminiModels, geminiSearch]);

  const filteredOpenAiModels = useMemo(() => {
    const q = openAiSearch.trim().toLowerCase();
    return openAiModels.filter((m) => {
      if (m.category === "transcribe") return false;
      if (
        openAiCategoryFilter !== "all" &&
        m.category !== openAiCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.family.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [openAiCategoryFilter, openAiModels, openAiSearch]);

  async function savePreferences(nextPrefs: UserApiKeyPreferencesDto) {
    const previous = preferences;
    setPreferences(nextPrefs);
    setSavingPrefs(true);
    setGlobalError(null);
    setGlobalSuccess(null);

    try {
      const res = await fetch("/api/user-api-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: nextPrefs }),
      });
      const parsed = await parseApiJsonResponse<UserApiKeysStateResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setPreferences(previous);
        setGlobalError(
          parsed.errorMessage || "Não foi possível atualizar as preferências de IA."
        );
        return;
      }
      applyServerState(parsed.data);
      setGlobalSuccess(
        parsed.data.message || "Preferências de provedores guardadas."
      );
      setTimeout(() => setGlobalSuccess(null), 2600);
    } catch {
      setPreferences(previous);
      setGlobalError("Falha ao guardar preferências de IA.");
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleSaveProvider(provider: UserApiProviderId) {
    const draft = drafts[provider];
    const saved = savedByProvider.get(provider);

    if (!draft.apiKey.trim() && !saved?.hasKey) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "error",
          text: "Cole uma chave de API antes de guardar este provedor.",
        },
      }));
      return;
    }

    setSavingProvider(provider);
    setFeedbackByProvider((prev) => ({ ...prev, [provider]: undefined }));

    try {
      const res = await fetch("/api/user-api-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          modelOverride: draft.modelOverride.trim(),
          imageModelOverride: draft.imageModelOverride.trim(),
          audioModelOverride: draft.audioModelOverride.trim(),
          transcribeModelOverride: draft.transcribeModelOverride.trim(),
          baseUrl: draft.baseUrl.trim(),
          isActive: draft.isActive,
          ...(provider === "replicate" && draft.isActive
            ? { preferences: { preferredImageProvider: "replicate" } }
            : {}),
        }),
      });
      const parsed = await parseApiJsonResponse<UserApiKeysStateResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setFeedbackByProvider((prev) => ({
          ...prev,
          [provider]: {
            type: "error",
            text:
              parsed.errorMessage || "Não foi possível guardar esta chave.",
          },
        }));
        return;
      }

      setDrafts((prev) => ({
        ...prev,
        [provider]: {
          ...prev[provider],
          apiKey: "",
          showKey: false,
        },
      }));
      applyServerState(parsed.data);
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "success",
          text: parsed.data?.message || "Chave cifrada e guardada com sucesso.",
        },
      }));
    } catch {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "error",
          text: "Erro de comunicação ao guardar a chave.",
        },
      }));
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleTestProvider(
    provider: UserApiProviderId,
    explicitModel?: string
  ) {
    const draft = drafts[provider];
    const saved = savedByProvider.get(provider);

    if (!draft.apiKey.trim() && !saved?.hasKey) {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "error",
          text: "Cole uma chave de API para testar a ligação.",
        },
      }));
      return;
    }

    setTestingProvider(provider);
    setFeedbackByProvider((prev) => ({ ...prev, [provider]: undefined }));

    try {
      const modelToTest = explicitModel?.trim() ||
        (provider === "replicate" ? draft.imageModelOverride.trim() : draft.modelOverride.trim());
      const res = await fetch("/api/user-api-keys/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          modelOverride: modelToTest,
          ...(provider === "replicate" ? { imageModelOverride: modelToTest } : {}),
          baseUrl: draft.baseUrl.trim(),
        }),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        message?: string;
        erro?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        setFeedbackByProvider((prev) => ({
          ...prev,
          [provider]: {
            type: "error",
            text:
              parsed.errorMessage ||
              parsed.data?.erro ||
              "A ligação com este provedor falhou.",
          },
        }));
        return;
      }

      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "success",
          text:
            parsed.data?.message || "Chave validada com sucesso no servidor.",
        },
      }));
    } catch {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "error",
          text: "Falha de rede ao testar a chave.",
        },
      }));
    } finally {
      setTestingProvider(null);
    }
  }

  async function handleDeleteProvider(provider: UserApiProviderId) {
    setDeletingProvider(provider);
    setFeedbackByProvider((prev) => ({ ...prev, [provider]: undefined }));

    try {
      const res = await fetch(
        `/api/user-api-keys?provider=${encodeURIComponent(provider)}`,
        { method: "DELETE" }
      );
      const parsed = await parseApiJsonResponse<UserApiKeysStateResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setFeedbackByProvider((prev) => ({
          ...prev,
          [provider]: {
            type: "error",
            text: parsed.errorMessage || "Não foi possível remover esta chave.",
          },
        }));
        return;
      }

      setDrafts((prev) => ({
        ...prev,
        [provider]: {
          ...prev[provider],
          apiKey: "",
          showKey: false,
        },
      }));
      applyServerState(parsed.data);
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "success",
          text: "Chave removida. A plataforma voltará a usar a chave padrão.",
        },
      }));
    } catch {
      setFeedbackByProvider((prev) => ({
        ...prev,
        [provider]: {
          type: "error",
          text: "Erro de comunicação ao remover a chave.",
        },
      }));
    } finally {
      setDeletingProvider(null);
    }
  }

  async function handleQuickToggleProvider(provider: UserApiProviderId) {
    const saved = savedByProvider.get(provider);
    if (!saved?.hasKey) return;
    const nextActive = !saved.isActive;
    setSavingProvider(provider);
    setFeedbackByProvider((prev) => ({ ...prev, [provider]: undefined }));
    try {
      const res = await fetch("/api/user-api-keys", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          isActive: nextActive,
        }),
      });
      const parsed = await parseApiJsonResponse<UserApiKeysStateResponse>(res);
      if (parsed.ok && parsed.data) {
        applyServerState(parsed.data);
      } else {
        setGlobalError(
          parsed.errorMessage || "Não foi possível alternar o estado desta chave."
        );
      }
    } catch {
      setGlobalError("Falha ao atualizar estado do provedor.");
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleDiscoverGeminiModels() {
    setLoadingGeminiModels(true);
    setGeminiModelsError(null);
    try {
      const draftKey = drafts.gemini.apiKey.trim();
      const res = await fetch("/api/user-api-keys/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "gemini",
          ...(draftKey ? { apiKey: draftKey } : {}),
        }),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        source?: "live" | "catalog";
        models?: DiscoveredGeminiModelItem[];
        erro?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok || !Array.isArray(parsed.data.models)) {
        setGeminiModelsError(
          parsed.errorMessage ||
            parsed.data?.erro ||
            "Não foi possível consultar os modelos na API Gemini."
        );
        return;
      }
      setGeminiModels(parsed.data.models);
      setGeminiModelsSource(parsed.data.source === "live" ? "live" : "catalog");
      setShowGeminiExplorer(true);
    } catch {
      setGeminiModelsError("Falha de rede ao consultar modelos Gemini.");
    } finally {
      setLoadingGeminiModels(false);
    }
  }

  function applyGeminiModelToSlot(model: DiscoveredGeminiModelItem) {
    setDrafts((prev) => {
      const current = prev.gemini;
      if (model.category === "image") {
        return {
          ...prev,
          gemini: { ...current, imageModelOverride: model.id },
        };
      }
      if (model.category === "tts") {
        return {
          ...prev,
          gemini: { ...current, audioModelOverride: model.id },
        };
      }
      if (model.category === "transcribe") {
        return {
          ...prev,
          gemini: { ...current, transcribeModelOverride: model.id },
        };
      }
      return {
        ...prev,
        gemini: { ...current, modelOverride: model.id },
      };
    });
  }

  function isGeminiModelSelectedInDraft(model: DiscoveredGeminiModelItem): boolean {
    const g = drafts.gemini;
    if (model.category === "image") return g.imageModelOverride.trim() === model.id;
    if (model.category === "tts") return g.audioModelOverride.trim() === model.id;
    if (model.category === "transcribe") {
      return g.transcribeModelOverride.trim() === model.id;
    }
    return g.modelOverride.trim() === model.id;
  }

  async function handleDiscoverOpenAiModels() {
    setLoadingOpenAiModels(true);
    setOpenAiModelsError(null);
    try {
      const draftKey = drafts.openai.apiKey.trim();
      const res = await fetch("/api/user-api-keys/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "openai",
          ...(draftKey ? { apiKey: draftKey } : {}),
        }),
      });
      const parsed = await parseApiJsonResponse<{
        ok?: boolean;
        source?: "live" | "catalog";
        models?: DiscoveredOpenAiModelItem[];
        erro?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok || !Array.isArray(parsed.data.models)) {
        setOpenAiModelsError(
          parsed.errorMessage ||
            parsed.data?.erro ||
            "Não foi possível consultar os modelos na API OpenAI."
        );
        return;
      }
      setOpenAiModels(parsed.data.models);
      setOpenAiModelsSource(parsed.data.source === "live" ? "live" : "catalog");
      setShowOpenAiExplorer(true);
    } catch {
      setOpenAiModelsError("Falha de rede ao consultar modelos OpenAI.");
    } finally {
      setLoadingOpenAiModels(false);
    }
  }

  function applyOpenAiModelToSlot(model: DiscoveredOpenAiModelItem) {
    setDrafts((prev) => {
      const current = prev.openai;
      if (model.category === "image") {
        return {
          ...prev,
          openai: { ...current, imageModelOverride: model.id },
        };
      }
      if (model.category === "tts") {
        return {
          ...prev,
          openai: { ...current, audioModelOverride: model.id },
        };
      }
      if (model.category === "transcribe") {
        return {
          ...prev,
          openai: { ...current, transcribeModelOverride: model.id },
        };
      }
      return {
        ...prev,
        openai: { ...current, modelOverride: model.id },
      };
    });
  }

  function isOpenAiModelSelectedInDraft(model: DiscoveredOpenAiModelItem): boolean {
    const oa = drafts.openai;
    if (model.category === "image") return oa.imageModelOverride.trim() === model.id;
    if (model.category === "tts") return oa.audioModelOverride.trim() === model.id;
    if (model.category === "transcribe") {
      return oa.transcribeModelOverride.trim() === model.id;
    }
    return oa.modelOverride.trim() === model.id;
  }

  function getApplySlotLabel(
    category: GeminiModelCategory | OpenAiModelCategory
  ): string {
    if (category === "image") return "Definir p/ Imagens";
    if (category === "tts") return "Definir p/ Voz";
    if (category === "transcribe") return "Definir p/ Transcrição";
    if (category === "live") return "Usar em Texto/Live";
    return "Definir p/ Texto";
  }

  const geminiSaved = savedByProvider.get("gemini");
  const openAiSaved = savedByProvider.get("openai");

  return (
    <div className="space-y-4 rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950/80 dark:text-indigo-400">
            <KeyRound className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Chaves de API Próprias e Modelos (Opcional · BYOK)
              </p>
              <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-800/70">
                {authenticated
                  ? totalConfiguredCount > 0 && preferences.useCustomKeys
                    ? `${activeConfiguredCount} ativa(s) de ${totalConfiguredCount}`
                    : "A usar chaves padrão do sistema"
                  : "Opcional"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Escolha qualquer modelo Gemini (4, 3, Nano Banana, TTS/Transcribe)
              ou OpenAI (GPT-6, GPT-5, GPT-Image-2.6, GPT-Audio, GPT-Transcribe)
              para <strong>Artigos, Áudio &amp; Legendas e Ohóna Vídeo</strong>.
              Sem chaves configuradas, a plataforma usa automaticamente as chaves
              padrão do sistema.
            </p>
          </div>
        </div>
      </div>

      {!authenticated ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-indigo-200/70 bg-white/85 px-3.5 py-3 text-xs text-slate-600 dark:border-indigo-900/40 dark:bg-slate-900/70 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span>
            Inicie sessão com sua conta Google para guardar suas chaves de API
            cifradas com segurança no servidor.
          </span>
        </div>
      ) : (
        <>
          {migrationPending && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Tabelas de chaves de utilizador ainda não criadas no Supabase.
                Execute{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/60">
                  supabase/23_user_api_keys.sql
                </code>{" "}
                no SQL Editor para ativar o armazenamento.
              </span>
            </div>
          )}

          {!encryptionConfigured && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                A variável <code className="font-mono">TOKEN_ENCRYPTION_KEY</code>{" "}
                não está configurada no servidor; defina-a para cifrar e guardar
                novas chaves.
              </span>
            </div>
          )}

          {globalError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {globalError}
            </div>
          )}

          {globalSuccess && (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{globalSuccess}</span>
            </div>
          )}

          {/* Switch principal + escolha de provedores e escopo por função */}
          <div className="space-y-3 rounded-xl border border-indigo-200/70 bg-white/90 p-3.5 dark:border-indigo-900/40 dark:bg-slate-900/80">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Usar minhas chaves próprias ao gerar
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Ativado: usa os provedores configurados por si. Desativado:
                  usa exclusivamente as chaves padrão do sistema.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                disabled={savingPrefs || loading}
                aria-checked={preferences.useCustomKeys}
                onClick={() =>
                  void savePreferences({
                    ...preferences,
                    useCustomKeys: !preferences.useCustomKeys,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                  preferences.useCustomKeys
                    ? "bg-indigo-600"
                    : "bg-slate-300 dark:bg-slate-700"
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 rounded-full bg-white transition-transform ${
                    preferences.useCustomKeys ? "translate-x-5.5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {/* Atalho rápido: Modo unificado Gemini, OpenAI ou sistema */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-950/35">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                  Modo Unificado por Provedor
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Use só a sua chave Gemini ou só a sua chave OpenAI para{" "}
                  <strong>Texto, Imagens e Áudio/Transcrição</strong> em
                  Artigos, Estúdio de Áudio e Ohóna Vídeo.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={savingPrefs || loading}
                  onClick={() => {
                    if (!geminiSaved?.hasKey) {
                      setExpandedProvider("gemini");
                    }
                    void savePreferences({
                      useCustomKeys: true,
                      preferredTextProvider: "gemini",
                      preferredImageProvider: "gemini",
                      preferredAudioProvider: "gemini",
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    isGeminiOnlyMode
                      ? "bg-indigo-600 text-white"
                      : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {isGeminiOnlyMode
                      ? "Gemini ativo p/ tudo"
                      : "Usar só Gemini (Tudo)"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={savingPrefs || loading}
                  onClick={() => {
                    if (!openAiSaved?.hasKey) {
                      setExpandedProvider("openai");
                    }
                    void savePreferences({
                      useCustomKeys: true,
                      preferredTextProvider: "openai",
                      preferredImageProvider: "openai",
                      preferredAudioProvider: "openai",
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    isOpenAiOnlyMode
                      ? "bg-indigo-600 text-white"
                      : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {isOpenAiOnlyMode
                      ? "OpenAI ativa p/ tudo"
                      : "Usar só OpenAI (Tudo)"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={savingPrefs || loading}
                  onClick={() =>
                    void savePreferences({
                      useCustomKeys: false,
                      preferredTextProvider: "auto",
                      preferredImageProvider: "system",
                      preferredAudioProvider: "system",
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <span>Usar padrão do sistema</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 dark:border-slate-800">
              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <FileText className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Texto, Pesquisa e Roteiro</span>
                </label>
                <select
                  disabled={savingPrefs || loading || !preferences.useCustomKeys}
                  value={preferences.preferredTextProvider}
                  onChange={(e) =>
                    void savePreferences({
                      ...preferences,
                      preferredTextProvider: e.target
                        .value as PreferredTextProvider,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="auto">Automático (prioridade inteligente)</option>
                  {USER_API_PROVIDER_CATALOG.filter((entry) => entry.capabilities.includes("text")).map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                      {savedByProvider.get(entry.id)?.hasKey
                        ? " (Configurada)"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Imagens (Ohona Vídeo &amp; Artigos)</span>
                </label>
                <select
                  disabled={savingPrefs || loading || !preferences.useCustomKeys}
                  value={preferences.preferredImageProvider}
                  onChange={(e) => {
                    const selected = e.target.value as PreferredImageProvider;
                    if (selected === "replicate" && !savedByProvider.get("replicate")?.hasKey) {
                      setExpandedProvider("replicate");
                    }
                    void savePreferences({
                      ...preferences,
                      preferredImageProvider: selected,
                    });
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="system">
                    Chaves padrão do sistema (minha chave só p/ texto)
                  </option>
                  <option value="gemini">
                    Google Gemini (Nano Banana)
                    {geminiSaved?.hasKey ? " (Configurada)" : ""}
                  </option>
                  <option value="auto">
                    Automático (NVIDIA → OpenAI → Sistema)
                  </option>
                  <option value="nvidia">
                    NVIDIA NIM (FLUX.3 Klein)
                    {savedByProvider.get("nvidia")?.hasKey
                      ? " (Configurada)"
                      : ""}
                  </option>
                  <option value="openai">
                    OpenAI (GPT-Image-2.6 / DALL·E 3)
                    {openAiSaved?.hasKey ? " (Configurada)" : ""}
                  </option>
                  <option value="replicate">
                    Replicate (FLUX 1.1 Pro / Schnell)
                    {savedByProvider.get("replicate")?.hasKey ? " (Configurada)" : ""}
                  </option>
                </select>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <AudioLines className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Áudio, Voz &amp; Transcrição</span>
                </label>
                <select
                  disabled={savingPrefs || loading || !preferences.useCustomKeys}
                  value={preferences.preferredAudioProvider ?? "auto"}
                  onChange={(e) =>
                    void savePreferences({
                      ...preferences,
                      preferredAudioProvider: e.target
                        .value as PreferredAudioProvider,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="auto">
                    Automático (Groq → OpenAI → Gemini → Sistema)
                  </option>
                  <option value="system">
                    Chaves padrão do sistema (não consumir minha chave)
                  </option>
                  <option value="gemini">
                    Google Gemini (TTS &amp; Transcrição)
                    {geminiSaved?.hasKey ? " (Configurada)" : ""}
                  </option>
                  <option value="groq">
                    Groq (Whisper)
                    {savedByProvider.get("groq")?.hasKey
                      ? " (Configurada)"
                      : ""}
                  </option>
                  <option value="openai">
                    OpenAI (TTS, GPT-Audio &amp; Transcribe)
                    {openAiSaved?.hasKey ? " (Configurada)" : ""}
                  </option>
                </select>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>A carregar configuração dos provedores…</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {USER_API_PROVIDER_CATALOG.map((entry) => {
                const saved = savedByProvider.get(entry.id);
                const draft = drafts[entry.id];
                const isExpanded = expandedProvider === entry.id;
                const feedback = feedbackByProvider[entry.id];
                const isBusy =
                  savingProvider === entry.id ||
                  testingProvider === entry.id ||
                  deletingProvider === entry.id;
                const isGemini = entry.id === "gemini";
                const isOpenAi = entry.id === "openai";
                const supportsCustomImageModel =
                  entry.id === "gemini" ||
                  entry.id === "nvidia" ||
                  entry.id === "openai" ||
                  entry.id === "replicate";

                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border transition-colors ${
                      saved?.hasKey && saved.isActive
                        ? "border-emerald-200 bg-white dark:border-emerald-900/60 dark:bg-slate-900/90"
                        : "border-slate-200 bg-white/90 dark:border-slate-800 dark:bg-slate-900/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedProvider(isExpanded ? null : entry.id)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                            saved?.hasKey && saved.isActive
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {entry.label}
                            </span>
                            {saved?.hasKey ? (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                  saved.isActive
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300"
                                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                }`}
                              >
                                {saved.isActive
                                  ? `Ativa · ${saved.keyHint}`
                                  : `Pausada · ${saved.keyHint}`}
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                                Não configurada
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.capabilities
                              .map((cap) => CAPABILITY_LABELS[cap])
                              .join(" · ")}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-2">
                        {saved?.hasKey && (
                          <button
                            type="button"
                            role="switch"
                            disabled={isBusy}
                            aria-checked={saved.isActive}
                            title={
                              saved.isActive
                                ? "Desativar temporariamente esta chave"
                                : "Ativar esta chave"
                            }
                            onClick={() =>
                              void handleQuickToggleProvider(entry.id)
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                              saved.isActive
                                ? "bg-emerald-600"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                saved.isActive
                                  ? "translate-x-4.5"
                                  : "translate-x-1"
                              }`}
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProvider(isExpanded ? null : entry.id)
                          }
                          aria-label={`Configurar ${entry.label}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="space-y-3 border-t border-slate-100 px-3.5 py-3 dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {entry.description}
                          </p>
                          {entry.docsUrl && (
                            <a
                              href={entry.docsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              <span>Obter chave</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {saved?.hasKey
                              ? `Nova chave de API (atual guardada: ${saved.keyHint})`
                              : "Chave de API"}
                          </label>
                          <div className="relative flex items-center">
                            <input
                              type={draft.showKey ? "text" : "password"}
                              autoComplete="off"
                              spellCheck={false}
                              value={draft.apiKey}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [entry.id]: {
                                    ...prev[entry.id],
                                    apiKey: e.target.value,
                                  },
                                }))
                              }
                              placeholder={
                                saved?.hasKey
                                  ? "Deixe vazio para manter a chave atual"
                                  : entry.keyPlaceholder
                              }
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-10 pl-3 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [entry.id]: {
                                    ...prev[entry.id],
                                    showKey: !prev[entry.id].showKey,
                                  },
                                }))
                              }
                              aria-label={
                                draft.showKey
                                  ? "Ocultar chave digitada"
                                  : "Mostrar chave digitada"
                              }
                              className="absolute right-2 rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {draft.showKey ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {entry.supportsCustomBaseUrl && (
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              Endpoint Base HTTPS (Compatível OpenAI)
                            </label>
                            <input
                              type="url"
                              autoComplete="off"
                              value={draft.baseUrl}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [entry.id]: {
                                    ...prev[entry.id],
                                    baseUrl: e.target.value,
                                  },
                                }))
                              }
                              placeholder={entry.defaultBaseUrl}
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            />
                            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                              Apenas URLs HTTPS públicas (ex.:{" "}
                              <code className="font-mono">
                                https://api.deepseek.com/v1
                              </code>
                              ).
                            </p>
                          </div>
                        )}

                        {isGemini ? (
                          <div className="space-y-3">
                            {/* Escopo específico da chave Gemini para Imagens vs Só Texto */}
                            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/45 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                Escopo da sua chave Gemini para Imagens
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                Escolha se a sua chave Gemini gera{" "}
                                <strong>apenas texto/pesquisa</strong> (deixando
                                imagens nas chaves padrão do sistema) ou{" "}
                                <strong>texto e imagens (Nano Banana)</strong>.
                              </p>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <button
                                  type="button"
                                  disabled={savingPrefs || loading}
                                  onClick={() =>
                                    void savePreferences({
                                      ...preferences,
                                      useCustomKeys: true,
                                      preferredImageProvider: "system",
                                    })
                                  }
                                  className={`flex items-center justify-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                                    preferences.preferredImageProvider === "system" ||
                                    preferences.preferredImageProvider === "auto"
                                      ? "border-indigo-500 bg-white text-indigo-700 dark:border-indigo-400 dark:bg-slate-900 dark:text-indigo-300"
                                      : "border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
                                  }`}
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    Só texto com minha chave (imagens do sistema)
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={savingPrefs || loading}
                                  onClick={() =>
                                    void savePreferences({
                                      ...preferences,
                                      useCustomKeys: true,
                                      preferredImageProvider: "gemini",
                                    })
                                  }
                                  className={`flex items-center justify-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                                    preferences.preferredImageProvider === "gemini"
                                      ? "border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400"
                                      : "border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
                                  }`}
                                >
                                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    Texto + Imagens com minha chave Gemini
                                  </span>
                                </button>
                              </div>
                            </div>

                            {/* Campos de modelo por capacidade */}
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <FileText className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Texto, SEO &amp; Roteiro</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.modelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      gemini: {
                                        ...prev.gemini,
                                        modelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <ImageIcon className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Imagens (Nano Banana)</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.imageModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      gemini: {
                                        ...prev.gemini,
                                        imageModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultImageModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <AudioLines className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Narração / Voz (TTS)</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.audioModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      gemini: {
                                        ...prev.gemini,
                                        audioModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultAudioModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <Mic className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Transcrição / Legendas</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.transcribeModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      gemini: {
                                        ...prev.gemini,
                                        transcribeModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultTranscribeModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            {/* Explorador & Pesquisa de qualquer modelo Gemini */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowGeminiExplorer((prev) => !prev)
                                  }
                                  className="flex items-center gap-1.5 text-left text-[11px] font-bold text-slate-800 dark:text-slate-100"
                                >
                                  <Search className="h-3.5 w-3.5 text-indigo-500" />
                                  <span>
                                    Explorador de Modelos Gemini (
                                    {geminiModels.length})
                                  </span>
                                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                                    {geminiModelsSource === "live"
                                      ? "Live da sua chave"
                                      : "Catálogo completo"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={loadingGeminiModels}
                                  onClick={() => void handleDiscoverGeminiModels()}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                                >
                                  {loadingGeminiModels ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RefreshCw className="h-3 w-3" />
                                  )}
                                  <span>Carregar modelos da minha chave</span>
                                </button>
                              </div>

                              {geminiModelsError && (
                                <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                                  {geminiModelsError}
                                </p>
                              )}

                              {showGeminiExplorer && (
                                <div className="mt-2.5 space-y-2.5">
                                  <div className="relative flex items-center">
                                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                                    <input
                                      type="text"
                                      value={geminiSearch}
                                      onChange={(e) =>
                                        setGeminiSearch(e.target.value)
                                      }
                                      placeholder="Pesquisar qualquer modelo Gemini (ex: gemini-4, nano-banana, 3.8, tts, transcribe)…"
                                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    {GEMINI_CATEGORY_FILTERS.map((cat) => (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() =>
                                          setGeminiCategoryFilter(cat.id)
                                        }
                                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                          geminiCategoryFilter === cat.id
                                            ? "border-indigo-500 bg-indigo-600 text-white"
                                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                        }`}
                                      >
                                        {cat.label}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                                    {filteredGeminiModels.length === 0 ? (
                                      <p className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                                        Nenhum modelo corresponde à pesquisa. Pode
                                        introduzir manualmente o ID exato nos
                                        campos acima.
                                      </p>
                                    ) : (
                                      filteredGeminiModels.map((model) => {
                                        const selected =
                                          isGeminiModelSelectedInDraft(model);
                                        return (
                                          <div
                                            key={model.id}
                                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                                              selected
                                                ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40"
                                                : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/90"
                                            }`}
                                          >
                                            <div className="min-w-0 flex-1">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                                                  {model.name}
                                                </span>
                                                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                  {model.id}
                                                </code>
                                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                                  {model.family}
                                                </span>
                                                {model.source === "live" && (
                                                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                                                    <Radio className="h-2.5 w-2.5" />
                                                    <span>Disponível</span>
                                                  </span>
                                                )}
                                              </div>
                                              <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500 dark:text-slate-400">
                                                {model.description}
                                              </p>
                                            </div>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                applyGeminiModelToSlot(model)
                                              }
                                              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                                selected
                                                  ? "bg-indigo-600 text-white"
                                                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                              }`}
                                            >
                                              {selected
                                                ? "Selecionado"
                                                : getApplySlotLabel(
                                                    model.category
                                                  )}
                                            </button>
                                          </div>
                                        );
                                      })
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : isOpenAi ? (
                          <div className="space-y-3">
                            {/* Escopo específico da chave OpenAI para Imagens vs Só Texto */}
                            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/45 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                Escopo da sua chave OpenAI para Imagens
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                Escolha se a sua chave OpenAI gera{" "}
                                <strong>apenas texto/código</strong> (deixando
                                imagens nas chaves padrão do sistema) ou{" "}
                                <strong>texto e imagens (GPT-Image / DALL·E)</strong>.
                              </p>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <button
                                  type="button"
                                  disabled={savingPrefs || loading}
                                  onClick={() =>
                                    void savePreferences({
                                      ...preferences,
                                      useCustomKeys: true,
                                      preferredImageProvider: "system",
                                    })
                                  }
                                  className={`flex items-center justify-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                                    preferences.preferredImageProvider === "system" ||
                                    preferences.preferredImageProvider === "auto"
                                      ? "border-indigo-500 bg-white text-indigo-700 dark:border-indigo-400 dark:bg-slate-900 dark:text-indigo-300"
                                      : "border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
                                  }`}
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    Só texto com minha chave (imagens do sistema)
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={savingPrefs || loading}
                                  onClick={() =>
                                    void savePreferences({
                                      ...preferences,
                                      useCustomKeys: true,
                                      preferredImageProvider: "openai",
                                    })
                                  }
                                  className={`flex items-center justify-start gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                                    preferences.preferredImageProvider === "openai"
                                      ? "border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400"
                                      : "border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
                                  }`}
                                >
                                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    Texto + Imagens com minha chave OpenAI
                                  </span>
                                </button>
                              </div>
                            </div>

                            {/* Campos de modelo por capacidade */}
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <FileText className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Texto, SEO &amp; Roteiro</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.modelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      openai: {
                                        ...prev.openai,
                                        modelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <ImageIcon className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Imagens (GPT-Image / DALL·E)</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.imageModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      openai: {
                                        ...prev.openai,
                                        imageModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultImageModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <AudioLines className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Narração / Voz (TTS &amp; Audio)</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.audioModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      openai: {
                                        ...prev.openai,
                                        audioModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultAudioModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <Mic className="h-3 w-3 text-indigo-500" />
                                  <span>Modelo Transcrição / Legendas</span>
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.transcribeModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      openai: {
                                        ...prev.openai,
                                        transcribeModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultTranscribeModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                              </div>
                            </div>

                            {/* Explorador & Pesquisa de qualquer modelo OpenAI */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowOpenAiExplorer((prev) => !prev)
                                  }
                                  className="flex items-center gap-1.5 text-left text-[11px] font-bold text-slate-800 dark:text-slate-100"
                                >
                                  <Search className="h-3.5 w-3.5 text-indigo-500" />
                                  <span>
                                    Explorador de Modelos OpenAI (
                                    {openAiModels.length})
                                  </span>
                                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                                    {openAiModelsSource === "live"
                                      ? "Live da sua chave"
                                      : "Catálogo completo"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={loadingOpenAiModels}
                                  onClick={() => void handleDiscoverOpenAiModels()}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                                >
                                  {loadingOpenAiModels ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RefreshCw className="h-3 w-3" />
                                  )}
                                  <span>Carregar modelos da minha chave</span>
                                </button>
                              </div>

                              {openAiModelsError && (
                                <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                                  {openAiModelsError}
                                </p>
                              )}

                              {showOpenAiExplorer && (
                                <div className="mt-2.5 space-y-2.5">
                                  <div className="relative flex items-center">
                                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                                    <input
                                      type="text"
                                      value={openAiSearch}
                                      onChange={(e) =>
                                        setOpenAiSearch(e.target.value)
                                      }
                                      placeholder="Pesquisar qualquer modelo OpenAI (ex: gpt-6, gpt-5, gpt-image-2.6, transcribe, audio, oss)…"
                                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                    />
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    {OPENAI_CATEGORY_FILTERS.map((cat) => (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() =>
                                          setOpenAiCategoryFilter(cat.id)
                                        }
                                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                          openAiCategoryFilter === cat.id
                                            ? "border-indigo-500 bg-indigo-600 text-white"
                                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                        }`}
                                      >
                                        {cat.label}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                                    {filteredOpenAiModels.length === 0 ? (
                                      <p className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                                        Nenhum modelo corresponde à pesquisa. Pode
                                        introduzir manualmente o ID exato nos
                                        campos acima.
                                      </p>
                                    ) : (
                                      filteredOpenAiModels.map((model) => {
                                        const selected =
                                          isOpenAiModelSelectedInDraft(model);
                                        return (
                                          <div
                                            key={model.id}
                                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                                              selected
                                                ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40"
                                                : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/90"
                                            }`}
                                          >
                                            <div className="min-w-0 flex-1">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                                                  {model.name}
                                                </span>
                                                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                  {model.id}
                                                </code>
                                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                                  {model.family}
                                                </span>
                                                {model.source === "live" && (
                                                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                                                    <Radio className="h-2.5 w-2.5" />
                                                    <span>Disponível</span>
                                                  </span>
                                                )}
                                              </div>
                                              <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500 dark:text-slate-400">
                                                {model.description}
                                              </p>
                                            </div>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                applyOpenAiModelToSlot(model)
                                              }
                                              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                                selected
                                                  ? "bg-indigo-600 text-white"
                                                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                              }`}
                                            >
                                              {selected
                                                ? "Selecionado"
                                                : getApplySlotLabel(
                                                    model.category
                                                  )}
                                            </button>
                                          </div>
                                        );
                                      })
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {entry.capabilities.includes("text") && (
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Modelo preferido de Texto (opcional)
                              </label>
                              <input
                                type="text"
                                autoComplete="off"
                                value={draft.modelOverride}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [entry.id]: {
                                      ...prev[entry.id],
                                      modelOverride: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={entry.defaultModel}
                                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                              {entry.suggestedModels.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {entry.suggestedModels.map((modelId) => {
                                    const selected =
                                      draft.modelOverride.trim() === modelId;
                                    return (
                                      <button
                                        key={modelId}
                                        type="button"
                                        onClick={() =>
                                          setDrafts((prev) => ({
                                            ...prev,
                                            [entry.id]: {
                                              ...prev[entry.id],
                                              modelOverride: modelId,
                                            },
                                          }))
                                        }
                                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                                          selected
                                            ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/70 dark:text-indigo-300"
                                            : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                        }`}
                                      >
                                        {modelId}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            )}

                            {supportsCustomImageModel && (
                              <div>
                                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  Modelo preferido de Imagens (opcional)
                                </label>
                                <input
                                  type="text"
                                  autoComplete="off"
                                  value={draft.imageModelOverride}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [entry.id]: {
                                        ...prev[entry.id],
                                        imageModelOverride: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={entry.defaultImageModel}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                />
                                {entry.suggestedImageModels &&
                                  entry.suggestedImageModels.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {entry.suggestedImageModels.map(
                                        (imgModelId) => {
                                          const selected =
                                            draft.imageModelOverride.trim() ===
                                            imgModelId;
                                          return (
                                            <button
                                              key={imgModelId}
                                              type="button"
                                              onClick={() =>
                                                setDrafts((prev) => ({
                                                  ...prev,
                                                  [entry.id]: {
                                                    ...prev[entry.id],
                                                    imageModelOverride:
                                                      imgModelId,
                                                  },
                                                }))
                                              }
                                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                                                selected
                                                  ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/70 dark:text-indigo-300"
                                                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                              }`}
                                            >
                                              {imgModelId}
                                            </button>
                                          );
                                        }
                                      )}
                                    </div>
                                  )}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            {entry.id === "replicate"
                              ? "Ativar Replicate e defini-la como provedora principal de imagens ao guardar"
                              : "Manter este provedor ativo ao guardar"}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={draft.isActive}
                            onClick={() =>
                              setDrafts((prev) => ({
                                ...prev,
                                [entry.id]: {
                                  ...prev[entry.id],
                                  isActive: !prev[entry.id].isActive,
                                },
                              }))
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                              draft.isActive
                                ? "bg-indigo-600"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                                draft.isActive ? "translate-x-4.5" : "translate-x-1"
                              }`}
                            />
                          </button>
                        </div>

                        {feedback && (
                          <div
                            className={`rounded-lg border px-3 py-2 text-[11px] ${
                              feedback.type === "success"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                                : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                            }`}
                          >
                            {feedback.text}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTestProvider(entry.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              {testingProvider === entry.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <FlaskConical className="h-3.5 w-3.5" />
                              )}
                              <span>Testar conexão</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveProvider(entry.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {savingProvider === entry.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                              <span>Guardar configuração</span>
                            </button>
                          </div>

                          {saved?.hasKey && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteProvider(entry.id)}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              {deletingProvider === entry.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              <span>Remover</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>
              Suas chaves são cifradas no servidor (AES-256-GCM) e nunca são
              devolvidas em texto simples ao navegador.
            </span>
          </p>
        </>
      )}
    </div>
  );
}
