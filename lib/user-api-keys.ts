import dns from "node:dns/promises";
import net from "node:net";
import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerUser } from "@/lib/partners-server";
import {
  GEMINI_MODEL_CATALOG,
  isGeminiImageModelId,
  isGeminiTranscribeModelId,
  isGeminiTtsModelId,
  isOpenAiImageModelId,
  isOpenAiRealtimeModelId,
  isOpenAiTranscribeModelId,
  isOpenAiTtsModelId,
  isValidPreferredAudioProvider,
  isValidPreferredImageProvider,
  isValidPreferredTextProvider,
  isValidUserApiProviderId,
  maskApiKey,
  OPENAI_MODEL_CATALOG,
  sanitizeModelOverride,
  USER_API_PROVIDER_CATALOG,
  USER_API_PROVIDER_MAP,
  type GeminiModelCategory,
  type MaskedUserApiKeyDto,
  type OpenAiModelCategory,
  type PreferredAudioProvider,
  type PreferredImageProvider,
  type PreferredTextProvider,
  type UserApiKeyPreferencesDto,
  type UserApiKeysStateResponse,
  type UserApiProviderId,
} from "@/lib/user-api-keys-catalog";

const USER_KEYS_TABLE = "user_api_keys";
const USER_KEY_PREFS_TABLE = "user_api_key_preferences";
const LEGACY_META_PREFIX = "__byok_meta__:";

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
    (msg.includes("user_api_keys") && msg.includes("does not exist")) ||
    (msg.includes("user_api_key_preferences") && msg.includes("does not exist")) ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

function isUserApiKeysLegacySchemaError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "23514" ||
    code === "PGRST204" ||
    msg.includes("image_model_override") ||
    msg.includes("audio_model_override") ||
    msg.includes("transcribe_model_override") ||
    msg.includes("preferred_audio_provider") ||
    msg.includes("preferred_image_provider_check")
  );
}

type LegacyProviderMeta = {
  im?: string;
  am?: string;
  tm?: string;
  pi?: PreferredImageProvider;
  pa?: PreferredAudioProvider;
};

function parseLegacyMeta(rawBaseUrl: string | null | undefined): LegacyProviderMeta {
  if (typeof rawBaseUrl !== "string" || !rawBaseUrl.startsWith(LEGACY_META_PREFIX)) {
    return {};
  }
  try {
    const parsed = JSON.parse(rawBaseUrl.slice(LEGACY_META_PREFIX.length));
    return parsed && typeof parsed === "object"
      ? (parsed as LegacyProviderMeta)
      : {};
  } catch {
    return {};
  }
}

function serializeLegacyMeta(meta: LegacyProviderMeta): string | null {
  const clean: LegacyProviderMeta = {};
  if (meta.im) clean.im = meta.im;
  if (meta.am) clean.am = meta.am;
  if (meta.tm) clean.tm = meta.tm;
  if (meta.pi) clean.pi = meta.pi;
  if (meta.pa) clean.pa = meta.pa;
  if (Object.keys(clean).length === 0) return null;
  return `${LEGACY_META_PREFIX}${JSON.stringify(clean)}`;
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
  preferredAudioProvider: "auto",
};

type DbApiKeyRow = {
  provider: string;
  api_key_enc: string;
  key_hint: string;
  model_override: string | null;
  image_model_override?: string | null;
  audio_model_override?: string | null;
  transcribe_model_override?: string | null;
  base_url: string | null;
  is_active: boolean;
  updated_at: string | null;
};

type DbApiKeyPrefsRow = {
  use_custom_keys: boolean;
  preferred_text_provider: string;
  preferred_image_provider: string;
  preferred_audio_provider?: string | null;
};

async function selectUserKeysAndPrefs<TKeys, TPrefs>(
  admin: SupabaseClient,
  userId: string,
  includeEncrypted: boolean
): Promise<{
  keysData: TKeys[] | null;
  keysError: { code?: string; message?: string } | null;
  prefsData: TPrefs | null;
  prefsError: { code?: string; message?: string } | null;
}> {
  const keyColsExtended = includeEncrypted
    ? "provider, api_key_enc, key_hint, model_override, image_model_override, audio_model_override, transcribe_model_override, base_url, is_active, updated_at"
    : "provider, key_hint, model_override, image_model_override, audio_model_override, transcribe_model_override, base_url, is_active, updated_at";
  const keyColsLegacy = includeEncrypted
    ? "provider, api_key_enc, key_hint, model_override, base_url, is_active, updated_at"
    : "provider, key_hint, model_override, base_url, is_active, updated_at";

  let keysQuery = admin.from(USER_KEYS_TABLE).select(keyColsExtended).eq("user_id", userId);
  if (includeEncrypted) {
    keysQuery = keysQuery.eq("is_active", true);
  }
  const prefsQuery = admin
    .from(USER_KEY_PREFS_TABLE)
    .select(
      "use_custom_keys, preferred_text_provider, preferred_image_provider, preferred_audio_provider"
    )
    .eq("user_id", userId)
    .maybeSingle();

  const [keysRes, prefsRes] = await Promise.all([keysQuery, prefsQuery]);

  let finalKeysData = (keysRes.data as TKeys[] | null) ?? null;
  let finalKeysErr = keysRes.error;
  if (isUserApiKeysLegacySchemaError(keysRes.error)) {
    let fallbackKeysQuery = admin
      .from(USER_KEYS_TABLE)
      .select(keyColsLegacy)
      .eq("user_id", userId);
    if (includeEncrypted) {
      fallbackKeysQuery = fallbackKeysQuery.eq("is_active", true);
    }
    const fallbackKeys = await fallbackKeysQuery;
    finalKeysData = (fallbackKeys.data as TKeys[] | null) ?? null;
    finalKeysErr = fallbackKeys.error;
  }

  let finalPrefsData = (prefsRes.data as TPrefs | null) ?? null;
  let finalPrefsErr = prefsRes.error;
  if (isUserApiKeysLegacySchemaError(prefsRes.error)) {
    const fallbackPrefs = await admin
      .from(USER_KEY_PREFS_TABLE)
      .select("use_custom_keys, preferred_text_provider, preferred_image_provider")
      .eq("user_id", userId)
      .maybeSingle();
    finalPrefsData = (fallbackPrefs.data as TPrefs | null) ?? null;
    finalPrefsErr = fallbackPrefs.error;
  }

  return {
    keysData: finalKeysData,
    keysError: finalKeysErr,
    prefsData: finalPrefsData,
    prefsError: finalPrefsErr,
  };
}

export async function loadUserApiKeysSummary(
  admin: SupabaseClient,
  userId: string
): Promise<UserApiKeysStateResponse> {
  const encryptionConfigured = isTokenEncryptionConfigured();

  const { keysData, keysError, prefsData, prefsError } =
    await selectUserKeysAndPrefs<Partial<DbApiKeyRow>, Partial<DbApiKeyPrefsRow>>(
      admin,
      userId,
      false
    );

  if (
    isUserApiKeysMissingTableError(keysError) ||
    isUserApiKeysMissingTableError(prefsError)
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
        imageModelOverride: entry.defaultImageModel ?? "",
        audioModelOverride: entry.defaultAudioModel ?? "",
        transcribeModelOverride: entry.defaultTranscribeModel ?? "",
        baseUrl: entry.supportsCustomBaseUrl ? entry.defaultBaseUrl : "",
        isActive: false,
        updatedAt: null,
      })),
    };
  }

  if (keysError) {
    throw new Error(keysError.message);
  }
  if (prefsError) {
    throw new Error(prefsError.message);
  }

  const rowsByProvider = new Map<UserApiProviderId, Partial<DbApiKeyRow>>();
  let legacyPrefsMeta: LegacyProviderMeta = {};
  for (const raw of keysData ?? []) {
    if (isValidUserApiProviderId(raw.provider)) {
      rowsByProvider.set(raw.provider, raw);
      const parsedMeta = parseLegacyMeta(raw.base_url);
      if (parsedMeta.pi || parsedMeta.pa) {
        legacyPrefsMeta = { ...legacyPrefsMeta, ...parsedMeta };
      }
    }
  }

  const rawImgPref = prefsData?.preferred_image_provider;
  const resolvedImgPref: PreferredImageProvider =
    isValidPreferredImageProvider(rawImgPref) && rawImgPref !== "auto"
      ? rawImgPref
      : isValidPreferredImageProvider(legacyPrefsMeta.pi)
      ? legacyPrefsMeta.pi
      : isValidPreferredImageProvider(rawImgPref)
      ? rawImgPref
      : "auto";

  const rawAudPref = prefsData?.preferred_audio_provider;
  const resolvedAudPref: PreferredAudioProvider =
    isValidPreferredAudioProvider(rawAudPref) && rawAudPref !== "auto"
      ? rawAudPref
      : isValidPreferredAudioProvider(legacyPrefsMeta.pa)
      ? legacyPrefsMeta.pa
      : isValidPreferredAudioProvider(rawAudPref)
      ? rawAudPref
      : "auto";

  const preferences: UserApiKeyPreferencesDto = {
    useCustomKeys:
      typeof prefsData?.use_custom_keys === "boolean"
        ? prefsData.use_custom_keys
        : true,
    preferredTextProvider: isValidPreferredTextProvider(
      prefsData?.preferred_text_provider
    )
      ? prefsData.preferred_text_provider
      : "auto",
    preferredImageProvider: resolvedImgPref,
    preferredAudioProvider: resolvedAudPref,
  };

  const keys: MaskedUserApiKeyDto[] = USER_API_PROVIDER_CATALOG.map((entry) => {
    const saved = rowsByProvider.get(entry.id);
    const legacyMeta = entry.supportsCustomBaseUrl
      ? {}
      : parseLegacyMeta(saved?.base_url);

    return {
      provider: entry.id,
      hasKey: Boolean(saved?.key_hint),
      keyHint: typeof saved?.key_hint === "string" ? saved.key_hint : "",
      modelOverride:
        typeof saved?.model_override === "string" && saved.model_override.trim()
          ? saved.model_override.trim()
          : entry.defaultModel,
      imageModelOverride:
        typeof saved?.image_model_override === "string" &&
        saved.image_model_override.trim()
          ? saved.image_model_override.trim()
          : legacyMeta.im || entry.defaultImageModel || "",
      audioModelOverride:
        typeof saved?.audio_model_override === "string" &&
        saved.audio_model_override.trim()
          ? saved.audio_model_override.trim()
          : legacyMeta.am || entry.defaultAudioModel || "",
      transcribeModelOverride:
        typeof saved?.transcribe_model_override === "string" &&
        saved.transcribe_model_override.trim()
          ? saved.transcribe_model_override.trim()
          : legacyMeta.tm || entry.defaultTranscribeModel || "",
      baseUrl:
        entry.supportsCustomBaseUrl &&
        typeof saved?.base_url === "string" &&
        saved.base_url.trim() &&
        !saved.base_url.startsWith(LEGACY_META_PREFIX)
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
  imageModelOverride?: string;
  audioModelOverride?: string;
  transcribeModelOverride?: string;
  baseUrl?: string;
  isActive?: boolean;
}): Promise<void> {
  const { admin, userId, provider } = params;
  const catalogEntry = USER_API_PROVIDER_MAP[provider];

  let existing: Partial<DbApiKeyRow> | null = null;
  const extendedLookup = await admin
    .from(USER_KEYS_TABLE)
    .select(
      "api_key_enc, key_hint, base_url, model_override, image_model_override, audio_model_override, transcribe_model_override, is_active"
    )
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle();

  if (extendedLookup.error && isUserApiKeysLegacySchemaError(extendedLookup.error)) {
    const legacyLookup = await admin
      .from(USER_KEYS_TABLE)
      .select("api_key_enc, key_hint, base_url, model_override, is_active")
      .eq("user_id", userId)
      .eq("provider", provider)
      .maybeSingle();
    if (legacyLookup.error) {
      if (isUserApiKeysMissingTableError(legacyLookup.error)) {
        throw new Error(
          "Tabela public.user_api_keys não encontrada no Supabase. Execute a migração supabase/23_user_api_keys.sql no SQL Editor."
        );
      }
      throw new Error(legacyLookup.error.message);
    }
    existing = (legacyLookup.data as Partial<DbApiKeyRow> | null) ?? null;
  } else if (extendedLookup.error) {
    if (isUserApiKeysMissingTableError(extendedLookup.error)) {
      throw new Error(
        "Tabela public.user_api_keys não encontrada no Supabase. Execute a migração supabase/23_user_api_keys.sql no SQL Editor."
      );
    }
    throw new Error(extendedLookup.error.message);
  } else {
    existing = (extendedLookup.data as Partial<DbApiKeyRow> | null) ?? null;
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

  const existingMeta = catalogEntry.supportsCustomBaseUrl
    ? {}
    : parseLegacyMeta(existing?.base_url);

  let resolvedBaseUrl: string | null = null;
  if (catalogEntry.supportsCustomBaseUrl) {
    const candidateBase =
      typeof params.baseUrl === "string" && params.baseUrl.trim()
        ? params.baseUrl.trim()
        : existing?.base_url && !existing.base_url.startsWith(LEGACY_META_PREFIX)
        ? existing.base_url
        : catalogEntry.defaultBaseUrl;
    resolvedBaseUrl = await assertSafeProviderBaseUrl(candidateBase);
  } else if (existing?.base_url?.startsWith(LEGACY_META_PREFIX)) {
    resolvedBaseUrl = existing.base_url;
  }

  const sanitizedModel = sanitizeModelOverride(params.modelOverride);
  const resolvedModel =
    sanitizedModel ??
    (typeof existing?.model_override === "string" && existing.model_override.trim()
      ? existing.model_override.trim()
      : catalogEntry.defaultModel);

  const sanitizedImageModel = sanitizeModelOverride(params.imageModelOverride);
  const resolvedImageModel =
    sanitizedImageModel ??
    (typeof existing?.image_model_override === "string" &&
    existing.image_model_override.trim()
      ? existing.image_model_override.trim()
      : existingMeta.im || catalogEntry.defaultImageModel || null);

  const sanitizedAudioModel = sanitizeModelOverride(params.audioModelOverride);
  const resolvedAudioModel =
    sanitizedAudioModel ??
    (typeof existing?.audio_model_override === "string" &&
    existing.audio_model_override.trim()
      ? existing.audio_model_override.trim()
      : existingMeta.am || catalogEntry.defaultAudioModel || null);

  const sanitizedTranscribeModel = sanitizeModelOverride(
    params.transcribeModelOverride
  );
  const resolvedTranscribeModel =
    sanitizedTranscribeModel ??
    (typeof existing?.transcribe_model_override === "string" &&
    existing.transcribe_model_override.trim()
      ? existing.transcribe_model_override.trim()
      : existingMeta.tm || catalogEntry.defaultTranscribeModel || null);

  const resolvedActive =
    typeof params.isActive === "boolean"
      ? params.isActive
      : rawKey
      ? true
      : Boolean(existing?.is_active ?? true);

  const nowIso = new Date().toISOString();
  const { error: upsertErr } = await admin.from(USER_KEYS_TABLE).upsert(
    {
      user_id: userId,
      provider,
      api_key_enc: encryptedKey,
      key_hint: keyHint,
      model_override: resolvedModel,
      image_model_override: resolvedImageModel,
      audio_model_override: resolvedAudioModel,
      transcribe_model_override: resolvedTranscribeModel,
      base_url: resolvedBaseUrl,
      is_active: resolvedActive,
      updated_at: nowIso,
    },
    { onConflict: "user_id,provider" }
  );

  if (upsertErr && isUserApiKeysLegacySchemaError(upsertErr)) {
    const legacyBaseUrl = catalogEntry.supportsCustomBaseUrl
      ? resolvedBaseUrl
      : serializeLegacyMeta({
          ...existingMeta,
          im: resolvedImageModel || undefined,
          am: resolvedAudioModel || undefined,
          tm: resolvedTranscribeModel || undefined,
        });

    const { error: legacyUpsertErr } = await admin.from(USER_KEYS_TABLE).upsert(
      {
        user_id: userId,
        provider,
        api_key_enc: encryptedKey,
        key_hint: keyHint,
        model_override: resolvedModel,
        base_url: legacyBaseUrl,
        is_active: resolvedActive,
        updated_at: nowIso,
      },
      { onConflict: "user_id,provider" }
    );
    if (legacyUpsertErr) {
      throw new Error(legacyUpsertErr.message);
    }
    return;
  }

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
  preferredAudioProvider?: PreferredAudioProvider;
}): Promise<void> {
  const { admin, userId } = params;
  const { prefsData: current, keysData } = await selectUserKeysAndPrefs<
    Partial<DbApiKeyRow>,
    Partial<DbApiKeyPrefsRow>
  >(admin, userId, false);

  let legacyMeta: LegacyProviderMeta = {};
  let legacyCarrierRow: Partial<DbApiKeyRow> | null = null;
  for (const row of keysData ?? []) {
    if (!isValidUserApiProviderId(row.provider)) continue;
    if (row.provider === "gemini" || (!legacyCarrierRow && row.provider !== "custom")) {
      legacyCarrierRow = row;
    }
    const parsed = parseLegacyMeta(row.base_url);
    if (parsed.pi || parsed.pa) {
      legacyMeta = { ...legacyMeta, ...parsed };
      if (row.provider !== "custom") {
        legacyCarrierRow = row;
      }
    }
  }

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

  const currentImgPref = isValidPreferredImageProvider(
    current?.preferred_image_provider
  )
    ? current.preferred_image_provider === "auto" && legacyMeta.pi
      ? legacyMeta.pi
      : current.preferred_image_provider
    : legacyMeta.pi ?? "auto";

  const nextImageProvider = isValidPreferredImageProvider(
    params.preferredImageProvider
  )
    ? params.preferredImageProvider
    : currentImgPref;

  const currentAudPref = isValidPreferredAudioProvider(
    current?.preferred_audio_provider
  )
    ? current.preferred_audio_provider === "auto" && legacyMeta.pa
      ? legacyMeta.pa
      : current.preferred_audio_provider
    : legacyMeta.pa ?? "auto";

  const nextAudioProvider = isValidPreferredAudioProvider(
    params.preferredAudioProvider
  )
    ? params.preferredAudioProvider
    : currentAudPref;

  const nowIso = new Date().toISOString();
  const { error } = await admin.from(USER_KEY_PREFS_TABLE).upsert(
    {
      user_id: userId,
      use_custom_keys: nextUseCustomKeys,
      preferred_text_provider: nextTextProvider,
      preferred_image_provider: nextImageProvider,
      preferred_audio_provider: nextAudioProvider,
      updated_at: nowIso,
    },
    { onConflict: "user_id" }
  );

  if (error && isUserApiKeysLegacySchemaError(error)) {
    const dbSafeImgPref: "auto" | "nvidia" | "openai" =
      nextImageProvider === "nvidia" || nextImageProvider === "openai"
        ? nextImageProvider
        : "auto";

    const { error: legacyErr } = await admin.from(USER_KEY_PREFS_TABLE).upsert(
      {
        user_id: userId,
        use_custom_keys: nextUseCustomKeys,
        preferred_text_provider: nextTextProvider,
        preferred_image_provider: dbSafeImgPref,
        updated_at: nowIso,
      },
      { onConflict: "user_id" }
    );
    if (legacyErr) {
      throw new Error(legacyErr.message);
    }

    if (legacyCarrierRow?.provider && legacyCarrierRow.provider !== "custom") {
      const prevRowMeta = parseLegacyMeta(legacyCarrierRow.base_url);
      const updatedMeta = serializeLegacyMeta({
        ...prevRowMeta,
        pi:
          nextImageProvider === "gemini" || nextImageProvider === "system"
            ? nextImageProvider
            : undefined,
        pa: nextAudioProvider !== "auto" ? nextAudioProvider : undefined,
      });
      await admin
        .from(USER_KEYS_TABLE)
        .update({ base_url: updatedMeta, updated_at: nowIso })
        .eq("user_id", userId)
        .eq("provider", legacyCarrierRow.provider);
    }
    return;
  }

  if (!error && legacyCarrierRow?.provider && legacyCarrierRow.provider !== "custom") {
    const prevRowMeta = parseLegacyMeta(legacyCarrierRow.base_url);
    if (prevRowMeta.pi || prevRowMeta.pa) {
      const cleanedMeta = serializeLegacyMeta({
        im: prevRowMeta.im,
        am: prevRowMeta.am,
        tm: prevRowMeta.tm,
      });
      await admin
        .from(USER_KEYS_TABLE)
        .update({ base_url: cleanedMeta, updated_at: nowIso })
        .eq("user_id", userId)
        .eq("provider", legacyCarrierRow.provider);
    }
  }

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
  imageModel?: string;
  audioModel?: string;
  transcribeModel?: string;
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

  const { keysData, keysError, prefsData, prefsError } =
    await selectUserKeysAndPrefs<Partial<DbApiKeyRow>, Partial<DbApiKeyPrefsRow>>(
      admin,
      userId,
      true
    );

  if (prefsError || keysError || !keysData || (!keysData.length && !prefsData)) {
    return null;
  }

  const useCustomKeys =
    typeof prefsData?.use_custom_keys === "boolean"
      ? prefsData.use_custom_keys
      : true;

  if (!useCustomKeys) {
    return null;
  }

  let legacyPrefsMeta: LegacyProviderMeta = {};
  for (const row of keysData) {
    const parsedMeta = parseLegacyMeta(row.base_url);
    if (parsedMeta.pi || parsedMeta.pa) {
      legacyPrefsMeta = { ...legacyPrefsMeta, ...parsedMeta };
    }
  }

  const rawImgPref = prefsData?.preferred_image_provider;
  const resolvedImgPref: PreferredImageProvider =
    isValidPreferredImageProvider(rawImgPref) && rawImgPref !== "auto"
      ? rawImgPref
      : isValidPreferredImageProvider(legacyPrefsMeta.pi)
      ? legacyPrefsMeta.pi
      : isValidPreferredImageProvider(rawImgPref)
      ? rawImgPref
      : "auto";

  const rawAudPref = prefsData?.preferred_audio_provider;
  const resolvedAudPref: PreferredAudioProvider =
    isValidPreferredAudioProvider(rawAudPref) && rawAudPref !== "auto"
      ? rawAudPref
      : isValidPreferredAudioProvider(legacyPrefsMeta.pa)
      ? legacyPrefsMeta.pa
      : isValidPreferredAudioProvider(rawAudPref)
      ? rawAudPref
      : "auto";

  const preferences: UserApiKeyPreferencesDto = {
    useCustomKeys: true,
    preferredTextProvider: isValidPreferredTextProvider(
      prefsData?.preferred_text_provider
    )
      ? prefsData.preferred_text_provider
      : "auto",
    preferredImageProvider: resolvedImgPref,
    preferredAudioProvider: resolvedAudPref,
  };

  const activeProviders: Partial<
    Record<UserApiProviderId, ResolvedUserProviderCredential>
  > = {};

  for (const row of keysData) {
    if (!isValidUserApiProviderId(row.provider) || !row.api_key_enc) {
      continue;
    }
    try {
      const apiKey = decrypt(row.api_key_enc).trim();
      if (!apiKey) continue;
      const catalog = USER_API_PROVIDER_MAP[row.provider];
      const legacyMeta = catalog.supportsCustomBaseUrl
        ? {}
        : parseLegacyMeta(row.base_url);
      const model =
        typeof row.model_override === "string" && row.model_override.trim()
          ? row.model_override.trim()
          : catalog.defaultModel;
      const imageModel =
        typeof row.image_model_override === "string" &&
        row.image_model_override.trim()
          ? row.image_model_override.trim()
          : legacyMeta.im || catalog.defaultImageModel;
      const audioModel =
        typeof row.audio_model_override === "string" &&
        row.audio_model_override.trim()
          ? row.audio_model_override.trim()
          : legacyMeta.am || catalog.defaultAudioModel;
      const transcribeModel =
        typeof row.transcribe_model_override === "string" &&
        row.transcribe_model_override.trim()
          ? row.transcribe_model_override.trim()
          : legacyMeta.tm || catalog.defaultTranscribeModel;

      let baseUrl = catalog.defaultBaseUrl;
      if (
        catalog.supportsCustomBaseUrl &&
        row.base_url &&
        !row.base_url.startsWith(LEGACY_META_PREFIX)
      ) {
        baseUrl = await assertSafeProviderBaseUrl(row.base_url);
      }

      activeProviders[row.provider] = {
        provider: row.provider,
        apiKey,
        model,
        ...(imageModel ? { imageModel } : {}),
        ...(audioModel ? { audioModel } : {}),
        ...(transcribeModel ? { transcribeModel } : {}),
        baseUrl,
      };
    } catch {
      // Ignora linha corrompida/não decifrável sem quebrar outras chaves
    }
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
  if (
    pref !== "auto" &&
    USER_API_PROVIDER_MAP[pref]?.capabilities.includes("text") &&
    runtime.activeProviders[pref]
  ) {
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
  if (pref === "system") {
    return null;
  }
  if (pref !== "auto") {
    const selected = runtime.activeProviders[pref];
    if (!selected) return null;
    const catalog = USER_API_PROVIDER_MAP[pref];
    const resolvedModel =
      selected.imageModel?.trim() ||
      (pref === "gemini" && isGeminiImageModelId(selected.model)
        ? selected.model.trim()
        : catalog.defaultImageModel || selected.model);
    return {
      ...selected,
      model: resolvedModel,
    };
  }
  if (runtime.activeProviders.nvidia) {
    const nv = runtime.activeProviders.nvidia;
    return {
      ...nv,
      model: nv.imageModel?.trim() || USER_API_PROVIDER_MAP.nvidia.defaultImageModel || nv.model,
    };
  }
  if (runtime.activeProviders.openai) {
    const oa = runtime.activeProviders.openai;
    return {
      ...oa,
      model: oa.imageModel?.trim() || USER_API_PROVIDER_MAP.openai.defaultImageModel || oa.model,
    };
  }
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
  const pref = runtime.preferences.preferredAudioProvider ?? "auto";
  if (pref === "system") return null;
  if (pref !== "auto") {
    return runtime.activeProviders[pref] ?? null;
  }
  if (runtime.activeProviders.groq) return runtime.activeProviders.groq;
  if (runtime.activeProviders.openai) return runtime.activeProviders.openai;
  if (runtime.activeProviders.gemini) return runtime.activeProviders.gemini;
  return null;
}

export function pickUserGeminiTtsCredential(
  runtime: UserRuntimeApiKeys | null
): { apiKey: string; model: string } | null {
  if (!runtime) return null;
  const pref = runtime.preferences.preferredAudioProvider ?? "auto";
  if (pref === "system") return null;
  const gemini = runtime.activeProviders.gemini;
  if (!gemini?.apiKey?.trim()) return null;
  const model =
    gemini.audioModel?.trim() ||
    (isGeminiTtsModelId(gemini.model)
      ? gemini.model.trim()
      : USER_API_PROVIDER_MAP.gemini.defaultAudioModel || "gemini-3.8-flash-lite-tts");
  return {
    apiKey: gemini.apiKey.trim(),
    model,
  };
}

export type ResolvedUserTtsCredential = {
  provider: "gemini" | "openai";
  apiKey: string;
  model: string;
};

export function pickUserTtsCredential(
  runtime: UserRuntimeApiKeys | null
): ResolvedUserTtsCredential | null {
  if (!runtime) return null;
  const pref = runtime.preferences.preferredAudioProvider ?? "auto";
  if (pref === "system" || pref === "groq") return null;

  if (pref === "openai") {
    const oa = runtime.activeProviders.openai;
    if (!oa?.apiKey?.trim()) return null;
    const model =
      oa.audioModel?.trim() ||
      (isOpenAiTtsModelId(oa.model)
        ? oa.model.trim()
        : USER_API_PROVIDER_MAP.openai.defaultAudioModel || "gpt-4o-mini-tts");
    return { provider: "openai", apiKey: oa.apiKey.trim(), model };
  }

  const gem = pickUserGeminiTtsCredential(runtime);
  if (gem) {
    return { provider: "gemini", apiKey: gem.apiKey, model: gem.model };
  }

  if (pref === "gemini") return null;

  const oa = runtime.activeProviders.openai;
  if (oa?.apiKey?.trim()) {
    const model =
      oa.audioModel?.trim() ||
      (isOpenAiTtsModelId(oa.model)
        ? oa.model.trim()
        : USER_API_PROVIDER_MAP.openai.defaultAudioModel || "gpt-4o-mini-tts");
    return { provider: "openai", apiKey: oa.apiKey.trim(), model };
  }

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
        params.submittedBaseUrl?.trim() ||
          (row.base_url && !row.base_url.startsWith(LEGACY_META_PREFIX)
            ? row.base_url
            : catalog.defaultBaseUrl)
      )
    : catalog.defaultBaseUrl;

  return { apiKey: decrypted, baseUrl };
}

export type DiscoveredGeminiModelDto = {
  id: string;
  name: string;
  family: "Gemini 4" | "Gemini 3" | "Gemini 2.5" | "Nano Banana" | "Outros";
  category: GeminiModelCategory;
  description: string;
  tier?: "free" | "paid" | "preview" | "legacy";
  recommended?: boolean;
  source: "live" | "catalog";
};

function inferGeminiCategory(
  id: string,
  methods: string[]
): GeminiModelCategory {
  const lower = id.toLowerCase();
  if (isGeminiImageModelId(lower)) return "image";
  if (isGeminiTtsModelId(lower)) return "tts";
  if (isGeminiTranscribeModelId(lower)) return "transcribe";
  if (
    lower.includes("live") ||
    lower.includes("native-audio") ||
    methods.includes("bidiGenerateContent")
  ) {
    return "live";
  }
  return "text";
}

function inferGeminiFamily(
  id: string
): DiscoveredGeminiModelDto["family"] {
  const lower = id.toLowerCase();
  if (lower.includes("nano-banana") || lower.includes("-image")) {
    return "Nano Banana";
  }
  if (lower.startsWith("gemini-4")) return "Gemini 4";
  if (lower.startsWith("gemini-3")) return "Gemini 3";
  if (lower.startsWith("gemini-2.5")) return "Gemini 2.5";
  return "Outros";
}

export async function discoverGeminiModelsForKey(
  apiKey?: string | null
): Promise<{
  source: "live" | "catalog";
  models: DiscoveredGeminiModelDto[];
}> {
  const catalogById = new Map(GEMINI_MODEL_CATALOG.map((m) => [m.id, m]));
  const cleanKey = (apiKey ?? "").trim();

  if (!cleanKey) {
    return {
      source: "catalog",
      models: GEMINI_MODEL_CATALOG.map((m) => ({ ...m, source: "catalog" })),
    };
  }

  const merged = new Map<string, DiscoveredGeminiModelDto>();
  let pageToken = "";
  let pages = 0;

  try {
    do {
      const url = new URL(
        "https://generativelanguage.googleapis.com/v1beta/models"
      );
      url.searchParams.set("pageSize", "100");
      if (pageToken) {
        url.searchParams.set("pageToken", pageToken);
      }

      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "x-goog-api-key": cleanKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(12_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          throw new Error(
            `A chave Gemini foi rejeitada ao listar modelos (HTTP ${res.status}): ${
              body.slice(0, 160) || "verifique se a chave está ativa."
            }`
          );
        }
        break;
      }

      const payload = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          description?: string;
          supportedGenerationMethods?: string[];
        }>;
        nextPageToken?: string;
      };

      for (const raw of payload.models ?? []) {
        const id = (raw.name ?? "").replace(/^models\//, "").trim();
        if (!id) continue;
        const lower = id.toLowerCase();
        if (lower.includes("embedding") && !lower.includes("gemini")) {
          continue;
        }
        const curated = catalogById.get(id);
        const methods = Array.isArray(raw.supportedGenerationMethods)
          ? raw.supportedGenerationMethods
          : [];
        const category = curated?.category ?? inferGeminiCategory(id, methods);

        merged.set(id, {
          id,
          name: curated?.name || raw.displayName?.trim() || id,
          family: curated?.family || inferGeminiFamily(id),
          category,
          description:
            curated?.description ||
            raw.description?.trim() ||
            "Modelo disponível na sua conta Google Gemini.",
          tier: curated?.tier,
          recommended: curated?.recommended,
          source: "live",
        });
      }

      pageToken = payload.nextPageToken?.trim() || "";
      pages += 1;
    } while (pageToken && pages < 3);
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes("A chave Gemini foi rejeitada")
    ) {
      throw err;
    }
  }

  for (const item of GEMINI_MODEL_CATALOG) {
    if (!merged.has(item.id)) {
      merged.set(item.id, { ...item, source: "catalog" });
    }
  }

  if (merged.size === 0) {
    return {
      source: "catalog",
      models: GEMINI_MODEL_CATALOG.map((m) => ({ ...m, source: "catalog" })),
    };
  }

  const hasLive = Array.from(merged.values()).some((m) => m.source === "live");
  return {
    source: hasLive ? "live" : "catalog",
    models: Array.from(merged.values()),
  };
}

export type DiscoveredOpenAiModelDto = {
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

function inferOpenAiCategory(id: string): OpenAiModelCategory {
  if (isOpenAiImageModelId(id)) return "image";
  if (isOpenAiTranscribeModelId(id)) return "transcribe";
  if (isOpenAiTtsModelId(id)) return "tts";
  if (isOpenAiRealtimeModelId(id)) return "live";
  return "text";
}

function inferOpenAiFamily(
  id: string
): DiscoveredOpenAiModelDto["family"] {
  const lower = id.toLowerCase();
  if (isOpenAiImageModelId(lower)) return "GPT-Image";
  if (
    isOpenAiTtsModelId(lower) ||
    isOpenAiTranscribeModelId(lower) ||
    isOpenAiRealtimeModelId(lower)
  ) {
    return "Audio & Realtime";
  }
  if (lower.startsWith("gpt-6")) return "GPT-6";
  if (lower.startsWith("gpt-5")) return "GPT-5";
  if (lower.startsWith("gpt-4") || lower.startsWith("chatgpt-4")) return "GPT-4";
  return "Open-Weight & Outros";
}

export async function discoverOpenAiModelsForKey(
  apiKey?: string | null
): Promise<{
  source: "live" | "catalog";
  models: DiscoveredOpenAiModelDto[];
}> {
  const catalogById = new Map(OPENAI_MODEL_CATALOG.map((m) => [m.id, m]));
  const cleanKey = (apiKey ?? "").trim();

  if (!cleanKey) {
    return {
      source: "catalog",
      models: OPENAI_MODEL_CATALOG.map((m) => ({ ...m, source: "catalog" })),
    };
  }

  const merged = new Map<string, DiscoveredOpenAiModelDto>();
  try {
    const res = await fetch("https://api.openai.com/v1/models", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cleanKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          `A chave OpenAI foi rejeitada ao listar modelos (HTTP ${res.status}): ${
            body.slice(0, 160) || "verifique se a chave está ativa."
          }`
        );
      }
    } else {
      const payload = (await res.json()) as {
        data?: Array<{ id?: string; owned_by?: string }>;
      };

      for (const raw of payload.data ?? []) {
        const id = (raw.id ?? "").trim();
        if (!id) continue;
        const lower = id.toLowerCase();
        if (lower.includes("embedding") || lower.includes("moderation")) {
          continue;
        }
        const curated = catalogById.get(id);
        merged.set(id, {
          id,
          name: curated?.name || id,
          family: curated?.family || inferOpenAiFamily(id),
          category: curated?.category ?? inferOpenAiCategory(id),
          description:
            curated?.description ||
            "Modelo disponível na sua conta OpenAI API.",
          recommended: curated?.recommended,
          source: "live",
        });
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes("A chave OpenAI foi rejeitada")
    ) {
      throw err;
    }
  }

  for (const item of OPENAI_MODEL_CATALOG) {
    if (!merged.has(item.id)) {
      merged.set(item.id, { ...item, source: "catalog" });
    }
  }

  const hasLive = Array.from(merged.values()).some((m) => m.source === "live");
  return {
    source: hasLive ? "live" : "catalog",
    models: Array.from(merged.values()),
  };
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
    if (params.provider === "replicate") {
      const res = await fetch("https://api.replicate.com/v1/account", {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        return { ok: false, error: `Replicate retornou HTTP ${res.status}: ${body.slice(0, 180) || "verifique o token."}` };
      }
      return {
        ok: true,
        message: `Token Replicate validado. Modelo selecionado nas configurações: ${model}. A disponibilidade específica do modelo será confirmada quando a primeira imagem for gerada.`,
      };
    }

    if (params.provider === "gemini") {
      const cleanModel = model || catalog.defaultModel;
      const isSpecializedModel =
        isGeminiImageModelId(cleanModel) ||
        isGeminiTtsModelId(cleanModel) ||
        isGeminiTranscribeModelId(cleanModel) ||
        cleanModel.toLowerCase().includes("live");

      if (isSpecializedModel) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            cleanModel
          )}`,
          {
            method: "GET",
            headers: {
              "x-goog-api-key": apiKey,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(12_000),
          }
        );
        if (!res.ok) {
          const errTxt = await res.text().catch(() => "");
          return {
            ok: false,
            error: `Gemini retornou HTTP ${res.status} para ${cleanModel}: ${
              errTxt.slice(0, 180) || "verifique a chave ou o nome do modelo."
            }`,
          };
        }
        return {
          ok: true,
          message: `Chave ${catalog.label} validada com sucesso (${cleanModel}).`,
        };
      }

      const ai = new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });
      await ai.models.generateContent({
        model: cleanModel,
        contents: "Respond with OK.",
      });
      return {
        ok: true,
        message: `Chave ${catalog.label} validada com sucesso (${cleanModel}).`,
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
