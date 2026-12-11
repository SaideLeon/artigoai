"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
import {
  USER_API_PROVIDER_CATALOG,
  type MaskedUserApiKeyDto,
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
  baseUrl: string;
  isActive: boolean;
  showKey: boolean;
};

type ProviderFeedback = {
  type: "success" | "error";
  text: string;
};

const CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  text: "Texto & SEO",
  search: "Pesquisa web",
  image: "Imagens",
  audio: "Áudio / Voz",
};

const DEFAULT_PREFS: UserApiKeyPreferencesDto = {
  useCustomKeys: true,
  preferredTextProvider: "auto",
  preferredImageProvider: "auto",
};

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
      baseUrl: saved?.baseUrl || (entry.supportsCustomBaseUrl ? entry.defaultBaseUrl : ""),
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

  const applyServerState = useCallback((state: UserApiKeysStateResponse) => {
    setMigrationPending(Boolean(state.migrationPending));
    setEncryptionConfigured(state.encryptionConfigured !== false);
    setPreferences(state.preferences ?? DEFAULT_PREFS);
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
          baseUrl: draft.baseUrl.trim(),
          isActive: draft.isActive,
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

  async function handleTestProvider(provider: UserApiProviderId) {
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
      const res = await fetch("/api/user-api-keys/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          modelOverride: draft.modelOverride.trim(),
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
                Chaves de API Próprias (Opcional · BYOK)
              </p>
              <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-800/70">
                {authenticated
                  ? totalConfiguredCount > 0
                    ? `${activeConfiguredCount} ativa(s) de ${totalConfiguredCount}`
                    : "A usar chaves da plataforma"
                  : "Opcional"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Configure opcionalmente suas chaves do Gemini, Claude, OpenAI,
              NVIDIA NIM, OpenRouter, Groq ou outro endpoint compatível. Sem
              chaves próprias, o sistema continua a funcionar normalmente com a
              infraestrutura padrão.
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

          {/* Switch principal + escolha de provedores preferidos */}
          <div className="space-y-3 rounded-xl border border-indigo-200/70 bg-white/85 p-3.5 dark:border-indigo-900/40 dark:bg-slate-900/75">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Usar minhas chaves próprias ao gerar
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Quando ativado e com chaves guardadas, usa os seus provedores
                  sem consumir a cota gratuita da plataforma.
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

            <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Provedor preferido para Texto
                </label>
                <select
                  disabled={savingPrefs || loading}
                  value={preferences.preferredTextProvider}
                  onChange={(e) =>
                    void savePreferences({
                      ...preferences,
                      preferredTextProvider: e.target
                        .value as PreferredTextProvider,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="auto">Automático (prioridade inteligente)</option>
                  {USER_API_PROVIDER_CATALOG.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                      {savedByProvider.get(entry.id)?.hasKey ? " (Configurada)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Provedor preferido para Imagens
                </label>
                <select
                  disabled={savingPrefs || loading}
                  value={preferences.preferredImageProvider}
                  onChange={(e) =>
                    void savePreferences({
                      ...preferences,
                      preferredImageProvider: e.target
                        .value as PreferredImageProvider,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="auto">Automático (Pollinations → NVIDIA → OpenAI)</option>
                  <option value="nvidia">
                    NVIDIA NIM (FLUX.3 Klein)
                    {savedByProvider.get("nvidia")?.hasKey ? " (Configurada)" : ""}
                  </option>
                  <option value="openai">
                    OpenAI (DALL·E 3 / GPT Image)
                    {savedByProvider.get("openai")?.hasKey ? " (Configurada)" : ""}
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

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Modelo preferido (opcional)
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

                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            Manter este provedor ativo ao guardar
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
                              <span>Guardar chave</span>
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
