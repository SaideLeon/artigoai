import dns from "node:dns/promises";
import net from "node:net";
import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerUser } from "@/lib/partners-server";
import {
  isValidPreferredImageProvider,
  isValidPreferredTextProvider,
  isValidUserApiProviderId,
  maskApiKey,
  sanitizeModelOverride,
  USER_API_PROVIDER_CATALOG,
  USER_API_PROVIDER_MAP,
  type MaskedUserApiKeyDto,
  type PreferredImageProvider,
  type PreferredTextProvider,
  type UserApiKeyPreferencesDto,
  type UserApiKeysStateResponse,
  type UserApiProviderId,
} from "@/lib/user-api-keys-catalog";

const USER_KEYS_TABLE = "user_api_keys";
const USER_KEY_PREFS_TABLE = "user_api_key_preferences";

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
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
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

export async function assertSafeProviderBaseUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error(
      "Informe o URL base HTTPS da API compatível com OpenAI (ex.: https://api.deepseek.com/v1)."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL base do provedor personalizado inválida.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Por segurança, o URL do provedor deve usar HTTPS (https://).");
  }

  if (parsed.username || parsed.password) {
    throw new Error("O URL do provedor não pode conter credenciais embutidas.");
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Endereço do provedor não permitido.");
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Endereços de rede privada ou local não são permitidos.");
    }
  } else {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records.length || records.some((r) => isBlockedIp(r.address))) {
        throw new Error("O domínio informado resolve para um IP privado não permitido.");
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("não permitido")) {
        throw err;
      }
      throw new Error(
        "Não foi possível resolver o domínio do provedor personalizado."
      );
    }
  }

  parsed.hash = "";
  parsed.search = "";
  return parsed.toString().replace(/\/+$/, "");
}

export function isUserApiKeysMissingTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("user_api_keys") && msg.includes("does not exist") ||
    msg.includes("user_api_key_preferences") && msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

export function isTokenEncryptionConfigured(): boolean {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!raw) return false;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  return buf.length === 32;
}

export const DEFAULT_USER_API_KEY_PREFERENCES: UserApiKeyPreferencesDto = {
  useCustomKeys: true,
  preferredTextProvider: "auto",
  preferredImageProvider: "auto",
};

type DbApiKeyRow = {
  provider: string;
  api_key_enc: string;
  key_hint: string;
  model_override: string | null;
  base_url: string | null;
  is_active: boolean;
  updated_at: string | null;
};

type DbApiKeyPrefsRow = {
  use_custom_keys: boolean;
  preferred_text_provider: string;
  preferred_image_provider: string;
};

export async function loadUserApiKeysSummary(
  admin: SupabaseClient,
  userId: string
): Promise<UserApiKeysStateResponse> {
  const encryptionConfigured = isTokenEncryptionConfigured();

  const [keysRes, prefsRes] = await Promise.all([
    admin
      .from(USER_KEYS_TABLE)
      .select("provider, key_hint, model_override, base_url, is_active, updated_at")
      .eq("user_id", userId),
    admin
      .from(USER_KEY_PREFS_TABLE)
      .select("use_custom_keys, preferred_text_provider, preferred_image_provider")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (
    isUserApiKeysMissingTableError(keysRes.error) ||
    isUserApiKeysMissingTableError(prefsRes.error)
  ) {
    return {
      authenticated: true,
      migrationPending: true,
      encryptionConfigured,
      preferences: { ...DEFAULT_USER_API_KEY_PREFERENCES },
      keys: USER_API_PROVIDER_CATALOG.map((entry) => ({
        provider: entry.id,
        hasKey: false,
        keyHint: "",
        modelOverride: entry.defaultModel,
        baseUrl: entry.supportsCustomBaseUrl ? entry.defaultBaseUrl : "",
        isActive: false,
        updatedAt: null,
      })),
    };
  }

  if (keysRes.error) {
    throw new Error(keysRes.error.message);
  }
  if (prefsRes.error) {
    throw new Error(prefsRes.error.message);
  }

  const rowsByProvider = new Map<UserApiProviderId, Partial<DbApiKeyRow>>();
  for (const raw of (keysRes.data as Array<Partial<DbApiKeyRow>> | null) ?? []) {
    if (isValidUserApiProviderId(raw.provider)) {
      rowsByProvider.set(raw.provider, raw);
    }
  }

  const prefsRow = prefsRes.data as Partial<DbApiKeyPrefsRow> | null;
  const preferences: UserApiKeyPreferencesDto = {
    useCustomKeys:
      typeof prefsRow?.use_custom_keys === "boolean"
        ? prefsRow.use_custom_keys
        : true,
    preferredTextProvider: isValidPreferredTextProvider(
      prefsRow?.preferred_text_provider
    )
      ? prefsRow.preferred_text_provider
      : "auto",
    preferredImageProvider: isValidPreferredImageProvider(
      prefsRow?.preferred_image_provider
    )
      ? prefsRow.preferred_image_provider
      : "auto",
  };

  const keys: MaskedUserApiKeyDto[] = USER_API_PROVIDER_CATALOG.map((entry) => {
    const saved = rowsByProvider.get(entry.id);
    return {
      provider: entry.id,
      hasKey: Boolean(saved?.key_hint),
      keyHint: typeof saved?.key_hint === "string" ? saved.key_hint : "",
      modelOverride:
        typeof saved?.model_override === "string" && saved.model_override.trim()
          ? saved.model_override.trim()
          : entry.defaultModel,
      baseUrl:
        entry.supportsCustomBaseUrl &&
        typeof saved?.base_url === "string" &&
        saved.base_url.trim()
          ? saved.base_url.trim()
          : entry.supportsCustomBaseUrl
          ? entry.defaultBaseUrl
          : "",
      isActive: saved ? Boolean(saved.is_active) : false,
      updatedAt:
        typeof saved?.updated_at === "string" ? saved.updated_at : null,
    };
  });

  return {
    authenticated: true,
    migrationPending: false,
    encryptionConfigured,
    preferences,
    keys,
  };
}

export async function saveUserApiKeyEntry(params: {
  admin: SupabaseClient;
  userId: string;
  provider: UserApiProviderId;
  apiKey?: string;
  modelOverride?: string;
  baseUrl?: string;
  isActive?: boolean;
}): Promise<void> {
  const { admin, userId, provider } = params;
  const catalogEntry = USER_API_PROVIDER_MAP[provider];

  const { data: existing, error: lookupErr } = await admin
    .from(USER_KEYS_TABLE)
    .select("api_key_enc, key_hint, base_url, model_override, is_active")
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle();

  if (lookupErr) {
    if (isUserApiKeysMissingTableError(lookupErr)) {
      throw new Error(
        "Tabela public.user_api_keys não encontrada no Supabase. Execute a migração supabase/23_user_api_keys.sql no SQL Editor."
      );
    }
    throw new Error(lookupErr.message);
  }

  const rawKey = typeof params.apiKey === "string" ? params.apiKey.trim() : "";
  if (rawKey && rawKey.length < 8) {
    throw new Error("A chave de API informada parece muito curta.");
  }
  if (rawKey.length > 512) {
    throw new Error("A chave de API excede o tamanho máximo permitido.");
  }
  if (/[\r\n]/.test(rawKey)) {
    throw new Error("A chave de API não pode conter quebras de linha.");
  }

  if (!rawKey && !existing?.api_key_enc) {
    throw new Error("Cole a chave de API antes de guardar este provedor.");
  }

  let encryptedKey = existing?.api_key_enc ?? "";
  let keyHint = existing?.key_hint ?? "";

  if (rawKey) {
    if (!isTokenEncryptionConfigured()) {
      throw new Error(
        "Chave de cifragem TOKEN_ENCRYPTION_KEY não configurada no servidor para guardar chaves com segurança."
      );
    }
    encryptedKey = encrypt(rawKey);
    keyHint = maskApiKey(rawKey);
  }

  let resolvedBaseUrl: string | null = null;
  if (catalogEntry.supportsCustomBaseUrl) {
    const candidateBase =
      typeof params.baseUrl === "string" && params.baseUrl.trim()
        ? params.baseUrl.trim()
        : existing?.base_url || catalogEntry.defaultBaseUrl;
    resolvedBaseUrl = await assertSafeProviderBaseUrl(candidateBase);
  }

  const sanitizedModel = sanitizeModelOverride(params.modelOverride);
  const resolvedModel =
    sanitizedModel ??
    (typeof existing?.model_override === "string" && existing.model_override.trim()
      ? existing.model_override.trim()
      : catalogEntry.defaultModel);

  const resolvedActive =
    typeof params.isActive === "boolean"
      ? params.isActive
      : rawKey
      ? true
      : Boolean(existing?.is_active ?? true);

  const { error: upsertErr } = await admin.from(USER_KEYS_TABLE).upsert(
    {
      user_id: userId,
      provider,
      api_key_enc: encryptedKey,
      key_hint: keyHint,
      model_override: resolvedModel,
      base_url: resolvedBaseUrl,
      is_active: resolvedActive,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" }
  );

  if (upsertErr) {
    if (isUserApiKeysMissingTableError(upsertErr)) {
      throw new Error(
        "Tabela public.user_api_keys não encontrada no Supabase. Execute a migração supabase/23_user_api_keys.sql."
      );
    }
    throw new Error(upsertErr.message);
  }
}

export async function saveUserApiKeyPreferences(params: {
  admin: SupabaseClient;
  userId: string;
  useCustomKeys?: boolean;
  preferredTextProvider?: PreferredTextProvider;
  preferredImageProvider?: PreferredImageProvider;
}): Promise<void> {
  const { admin, userId } = params;
  const { data: current } = await admin
    .from(USER_KEY_PREFS_TABLE)
    .select("use_custom_keys, preferred_text_provider, preferred_image_provider")
    .eq("user_id", userId)
    .maybeSingle();

  const nextUseCustomKeys =
    typeof params.useCustomKeys === "boolean"
      ? params.useCustomKeys
      : typeof current?.use_custom_keys === "boolean"
      ? current.use_custom_keys
      : true;

  const nextTextProvider = isValidPreferredTextProvider(
    params.preferredTextProvider
  )
    ? params.preferredTextProvider
    : isValidPreferredTextProvider(current?.preferred_text_provider)
    ? current.preferred_text_provider
    : "auto";

  const nextImageProvider = isValidPreferredImageProvider(
    params.preferredImageProvider
  )
    ? params.preferredImageProvider
    : isValidPreferredImageProvider(current?.preferred_image_provider)
    ? current.preferred_image_provider
    : "auto";

  const { error } = await admin.from(USER_KEY_PREFS_TABLE).upsert(
    {
      user_id: userId,
      use_custom_keys: nextUseCustomKeys,
      preferred_text_provider: nextTextProvider,
      preferred_image_provider: nextImageProvider,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) {
    if (isUserApiKeysMissingTableError(error)) {
      throw new Error(
        "Tabela public.user_api_key_preferences não encontrada no Supabase. Execute a migração supabase/23_user_api_keys.sql."
      );
    }
    throw new Error(error.message);
  }
}

export async function deleteUserApiKeyEntry(params: {
  admin: SupabaseClient;
  userId: string;
  provider: UserApiProviderId;
}): Promise<void> {
  const { error } = await params.admin
    .from(USER_KEYS_TABLE)
    .delete()
    .eq("user_id", params.userId)
    .eq("provider", params.provider);

  if (error && !isUserApiKeysMissingTableError(error)) {
    throw new Error(error.message);
  }
}

export type ResolvedUserProviderCredential = {
  provider: UserApiProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
};

export type UserRuntimeApiKeys = {
  userId: string;
  preferences: UserApiKeyPreferencesDto;
  activeProviders: Partial<Record<UserApiProviderId, ResolvedUserProviderCredential>>;
};

export async function resolveUserRuntimeKeysForUser(
  userId: string
): Promise<UserRuntimeApiKeys | null> {
  const admin = getSupabaseAdminClient();
  if (!admin || !isTokenEncryptionConfigured()) return null;

  const [prefsRes, keysRes] = await Promise.all([
    admin
      .from(USER_KEY_PREFS_TABLE)
      .select("use_custom_keys, preferred_text_provider, preferred_image_provider")
      .eq("user_id", userId)
      .maybeSingle(),
    admin
      .from(USER_KEYS_TABLE)
      .select("provider, api_key_enc, model_override, base_url, is_active")
      .eq("user_id", userId)
      .eq("is_active", true),
  ]);

  if (
    prefsRes.error ||
    keysRes.error ||
    !keysRes.data ||
    keysRes.data.length === 0
  ) {
    return null;
  }

  const prefsRow = prefsRes.data as Partial<DbApiKeyPrefsRow> | null;
  const useCustomKeys =
    typeof prefsRow?.use_custom_keys === "boolean"
      ? prefsRow.use_custom_keys
      : true;

  if (!useCustomKeys) {
    return null;
  }

  const preferences: UserApiKeyPreferencesDto = {
    useCustomKeys: true,
    preferredTextProvider: isValidPreferredTextProvider(
      prefsRow?.preferred_text_provider
    )
      ? prefsRow.preferred_text_provider
      : "auto",
    preferredImageProvider: isValidPreferredImageProvider(
      prefsRow?.preferred_image_provider
    )
      ? prefsRow.preferred_image_provider
      : "auto",
  };

  const activeProviders: Partial<
    Record<UserApiProviderId, ResolvedUserProviderCredential>
  > = {};

  for (const row of keysRes.data as Array<Partial<DbApiKeyRow>>) {
    if (!isValidUserApiProviderId(row.provider) || !row.api_key_enc) {
      continue;
    }
    try {
      const apiKey = decrypt(row.api_key_enc).trim();
      if (!apiKey) continue;
      const catalog = USER_API_PROVIDER_MAP[row.provider];
      const model =
        typeof row.model_override === "string" && row.model_override.trim()
          ? row.model_override.trim()
          : catalog.defaultModel;
      let baseUrl = catalog.defaultBaseUrl;
      if (catalog.supportsCustomBaseUrl && row.base_url) {
        baseUrl = await assertSafeProviderBaseUrl(row.base_url);
      }
      activeProviders[row.provider] = {
        provider: row.provider,
        apiKey,
        model,
        baseUrl,
      };
    } catch {
      // Ignora linha corrompida/não decifrável sem quebrar outras chaves
    }
  }

  if (Object.keys(activeProviders).length === 0) {
    return null;
  }

  return {
    userId,
    preferences,
    activeProviders,
  };
}

export async function resolveUserRuntimeKeysForRequest(): Promise<UserRuntimeApiKeys | null> {
  try {
    const user = await getAuthenticatedServerUser();
    if (!user?.id) return null;
    return await resolveUserRuntimeKeysForUser(user.id);
  } catch {
    return null;
  }
}

const TEXT_AUTO_PRIORITY: UserApiProviderId[] = [
  "gemini",
  "anthropic",
  "openai",
  "openrouter",
  "groq",
  "custom",
  "nvidia",
];

export function pickUserTextProvider(
  runtime: UserRuntimeApiKeys | null
): ResolvedUserProviderCredential | null {
  if (!runtime) return null;
  const pref = runtime.preferences.preferredTextProvider;
  if (pref !== "auto" && runtime.activeProviders[pref]) {
    return runtime.activeProviders[pref] ?? null;
  }
  for (const id of TEXT_AUTO_PRIORITY) {
    if (runtime.activeProviders[id]) {
      return runtime.activeProviders[id] ?? null;
    }
  }
  return null;
}

export function pickUserImageProvider(
  runtime: UserRuntimeApiKeys | null
): ResolvedUserProviderCredential | null {
  if (!runtime) return null;
  const pref = runtime.preferences.preferredImageProvider;
  if (pref !== "auto" && runtime.activeProviders[pref]) {
    return runtime.activeProviders[pref] ?? null;
  }
  if (runtime.activeProviders.nvidia) return runtime.activeProviders.nvidia;
  if (runtime.activeProviders.openai) return runtime.activeProviders.openai;
  return null;
}

export function pickUserResearchProvider(
  runtime: UserRuntimeApiKeys | null
): ResolvedUserProviderCredential | null {
  if (!runtime) return null;
  const pref = runtime.preferences.preferredTextProvider;
  if (pref !== "auto" && runtime.activeProviders[pref]) {
    return runtime.activeProviders[pref] ?? null;
  }
  if (runtime.activeProviders.gemini) return runtime.activeProviders.gemini;
  if (runtime.activeProviders.groq) return runtime.activeProviders.groq;
  return pickUserTextProvider(runtime);
}

export function pickUserAudioProvider(
  runtime: UserRuntimeApiKeys | null
): ResolvedUserProviderCredential | null {
  if (!runtime) return null;
  if (runtime.activeProviders.groq) return runtime.activeProviders.groq;
  if (runtime.activeProviders.openai) return runtime.activeProviders.openai;
  return null;
}

export async function resolveRawKeyForTest(params: {
  admin: SupabaseClient;
  userId: string;
  provider: UserApiProviderId;
  submittedApiKey?: string;
  submittedBaseUrl?: string;
}): Promise<{ apiKey: string; baseUrl: string }> {
  const catalog = USER_API_PROVIDER_MAP[params.provider];
  const submitted = (params.submittedApiKey ?? "").trim();

  if (submitted) {
    const baseUrl = catalog.supportsCustomBaseUrl
      ? await assertSafeProviderBaseUrl(
          params.submittedBaseUrl?.trim() || catalog.defaultBaseUrl
        )
      : catalog.defaultBaseUrl;
    return { apiKey: submitted, baseUrl };
  }

  const { data: row, error } = await params.admin
    .from(USER_KEYS_TABLE)
    .select("api_key_enc, base_url")
    .eq("user_id", params.userId)
    .eq("provider", params.provider)
    .maybeSingle();

  if (error || !row?.api_key_enc) {
    throw new Error("Cole uma chave de API para testar a ligação.");
  }

  const decrypted = decrypt(row.api_key_enc).trim();
  const baseUrl = catalog.supportsCustomBaseUrl
    ? await assertSafeProviderBaseUrl(
        params.submittedBaseUrl?.trim() || row.base_url || catalog.defaultBaseUrl
      )
    : catalog.defaultBaseUrl;

  return { apiKey: decrypted, baseUrl };
}

export async function testProviderApiKeyConnection(params: {
  provider: UserApiProviderId;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const catalog = USER_API_PROVIDER_MAP[params.provider];
  const apiKey = params.apiKey.trim();
  const model = sanitizeModelOverride(params.model) ?? catalog.defaultModel;

  if (!apiKey || apiKey.length < 8) {
    return { ok: false, error: "Informe uma chave de API válida." };
  }

  try {
    if (params.provider === "gemini") {
      const ai = new GoogleGenAI({ apiKey });
      await ai.models.generateContent({
        model: model || "gemini-2.5-flash",
        contents: "Respond with OK.",
      });
      return {
        ok: true,
        message: `Chave ${catalog.label} validada com sucesso (${model}).`,
      };
    }

    if (params.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 16,
          messages: [{ role: "user", content: "Reply with OK." }],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        return {
          ok: false,
          error: `Anthropic retornou HTTP ${res.status}: ${
            errBody.slice(0, 180) || "verifique a chave ou o modelo."
          }`,
        };
      }
      return {
        ok: true,
        message: `Chave Anthropic (Claude) validada com sucesso (${model}).`,
      };
    }

    if (params.provider === "nvidia") {
      // Verifica conectividade via /v1/models na API OpenAI-compatible da NVIDIA NIM
      const res = await fetch("https://integrate.api.nvidia.com/v1/models", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          error: `NVIDIA NIM retornou HTTP ${res.status}. Verifique se a chave nvapi-... está ativa.`,
        };
      }
      return {
        ok: true,
        message: "Chave NVIDIA NIM validada com sucesso.",
      };
    }

    const cleanBase = catalog.supportsCustomBaseUrl
      ? await assertSafeProviderBaseUrl(params.baseUrl || catalog.defaultBaseUrl)
      : catalog.defaultBaseUrl.replace(/\/+$/, "");

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    };
    if (params.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://criador.artificializar.site";
      headers["X-Title"] = "Mulebi";
    }

    const modelsRes = await fetch(`${cleanBase}/models`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12_000),
    });

    if (modelsRes.ok) {
      return {
        ok: true,
        message: `Chave ${catalog.label} validada com sucesso.`,
      };
    }

    if (modelsRes.status === 401 || modelsRes.status === 403) {
      return {
        ok: false,
        error: `${catalog.label} rejeitou a chave (HTTP ${modelsRes.status}). Verifique se está ativa.`,
      };
    }

    // Fallback: alguns provedores compatíveis só respondem em /chat/completions
    const chatRes = await fetch(`${cleanBase}/chat/completions`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 8,
        messages: [{ role: "user", content: "OK" }],
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!chatRes.ok) {
      const txt = await chatRes.text().catch(() => "");
      return {
        ok: false,
        error: `${catalog.label} retornou HTTP ${chatRes.status}: ${
          txt.slice(0, 180) || "verifique chave, endpoint ou nome do modelo."
        }`,
      };
    }

    return {
      ok: true,
      message: `Chave ${catalog.label} validada com sucesso (${model}).`,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Não foi possível testar a chave neste momento.",
    };
  }
}
