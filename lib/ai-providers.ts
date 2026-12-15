import { GoogleGenAI, type Schema } from "@google/genai";
import type { PlanoGeracao } from "@/lib/types";
import {
  USER_API_PROVIDER_MAP,
  type UserApiProviderId,
} from "@/lib/user-api-keys-catalog";

// Geração de texto gratuita com Google Gemini (modelos 3.5/3.1 gratuitos — sem usar modelos pagos da série 4)
export const GEMINI_TEXT_MODEL =
  process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.5-flash-lite";
export const GEMINI_TEXT_FALLBACK_MODEL = "gemini-3.1-flash-lite";
export const GEMINI_TEXT_CANDIDATE_MODELS = Array.from(
  new Set([GEMINI_TEXT_MODEL, GEMINI_TEXT_FALLBACK_MODEL, "gemini-3.5-flash"])
);

// Pesquisa na web gratuita com Google Search grounding (sem modelos 2.5 descontinuados nem série 4)
export const GEMINI_RESEARCH_MODEL =
  process.env.GEMINI_RESEARCH_MODEL?.trim() || "gemini-3.5-flash-lite";
export const GEMINI_RESEARCH_FALLBACK_MODEL = "gemini-3.5-flash";
export const GEMINI_RESEARCH_CANDIDATE_MODELS = Array.from(
  new Set([
    GEMINI_RESEARCH_MODEL,
    GEMINI_RESEARCH_FALLBACK_MODEL,
    "gemini-3.1-flash-lite",
  ])
);

// Geração de imagem principal via Pollinations (black-forest-labs/flux.1-schnell)
export const POLLINATIONS_IMAGE_BASE_URL =
  process.env.POLLINATIONS_IMAGE_BASE_URL?.trim().replace(/\/+$/, "") ||
  "https://gen.pollinations.ai/image";
export const POLLINATIONS_IMAGE_MODEL =
  process.env.POLLINATIONS_IMAGE_MODEL?.trim() ||
  "black-forest-labs/flux.1-schnell";
export const POLLINATIONS_IMAGE_WIDTH = (() => {
  const parsed = Number(process.env.POLLINATIONS_IMAGE_WIDTH ?? "1344");
  return Number.isFinite(parsed) && parsed >= 256 && parsed <= 2048
    ? Math.round(parsed / 16) * 16
    : 1344;
})();
export const POLLINATIONS_IMAGE_HEIGHT = (() => {
  const parsed = Number(process.env.POLLINATIONS_IMAGE_HEIGHT ?? "768");
  return Number.isFinite(parsed) && parsed >= 256 && parsed <= 2048
    ? Math.round(parsed / 16) * 16
    : 768;
})();

// Fallback ("callback") de geração de imagem via NVIDIA NIM (black-forest-labs/flux-3-image-klein)
export const NVIDIA_IMAGE_URL =
  process.env.NVIDIA_IMAGE_URL?.trim() ||
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux-3-image-klein";
export const NVIDIA_IMAGE_MODEL =
  process.env.NVIDIA_IMAGE_MODEL?.trim() ||
  "black-forest-labs/flux-3-image-klein";
export const NVIDIA_IMAGE_STEPS = (() => {
  const parsed = Number(process.env.NVIDIA_IMAGE_STEPS ?? "50");
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 100
    ? Math.round(parsed)
    : 50;
})();
export const NVIDIA_IMAGE_WIDTH = (() => {
  const parsed = Number(process.env.NVIDIA_IMAGE_WIDTH ?? "1344");
  return Number.isFinite(parsed) && parsed >= 256 && parsed <= 2048
    ? Math.round(parsed / 16) * 16
    : 1344;
})();
export const NVIDIA_IMAGE_HEIGHT = (() => {
  const parsed = Number(process.env.NVIDIA_IMAGE_HEIGHT ?? "768");
  return Number.isFinite(parsed) && parsed >= 256 && parsed <= 2048
    ? Math.round(parsed / 16) * 16
    : 768;
})();

// Transcrição de áudio (Whisper via Groq)
export const GROQ_RESEARCH_MODEL =
  process.env.GROQ_RESEARCH_MODEL?.trim() || "openai/gpt-oss-120b";

export function normalizePlano(raw: unknown): PlanoGeracao {
  return raw === "paid" ? "paid" : "free";
}

export function createGeminiClientWithKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function createGeminiBetaClientWithKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY não configurada no servidor para geração de texto e pesquisa na web com Gemini gratuito."
    );
  }
  return createGeminiClientWithKey(apiKey);
}

export function getGeminiBetaClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY não configurada no servidor para geração de texto e áudio com Gemini."
    );
  }
  return createGeminiBetaClientWithKey(apiKey);
}

function extractReadableGeminiMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string; code?: number; status?: string };
        message?: string;
      };
      if (parsed?.error?.message) {
        return parsed.error.message;
      }
      if (parsed?.message) {
        return parsed.message;
      }
    } catch {
      // segue com texto bruto
    }
  }
  return trimmed;
}

export function isProviderTimeoutError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return true;
    }
    const lower = error.message.toLowerCase();
    return (
      lower.includes("timed out") ||
      lower.includes("timeout") ||
      lower.includes("aborted") ||
      lower.includes("504")
    );
  }
  const lower = String(error).toLowerCase();
  return lower.includes("timed out") || lower.includes("timeout");
}

export function formatGeminiError(error: unknown, isUserKey = false): Error {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const readable = extractReadableGeminiMessage(raw);
  const lower = readable.toLowerCase();
  const keyHint = isUserKey
    ? "Verifique a sua chave Google Gemini nas Definições."
    : "Verifique sua GEMINI_API_KEY nas variáveis de ambiente do servidor.";

  if (isProviderTimeoutError(error)) {
    const formatted = new Error("O modelo demorou além do tempo limite para responder. Tente novamente em instantes.") as Error & { diagnosticCause?: string };
    formatted.diagnosticCause = raw.slice(0, 1200) || String(error);
    return formatted;
  }

  if (
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key") ||
    lower.includes("403")
  ) {
    return new Error(
      `Falha de autenticação ou permissão na API Gemini (${readable}). ${keyHint}`
    );
  }

  if (
    lower.includes("not_found") ||
    lower.includes("no longer available") ||
    lower.includes("404")
  ) {
    return new Error(
      `Modelo Gemini indisponível ou descontinuado para esta chave (${readable}).`
    );
  }

  if (
    lower.includes("resource_exhausted") ||
    lower.includes("429") ||
    lower.includes("quota") ||
    lower.includes("billing")
  ) {
    return new Error(
      `Limite diário ou cota excedida na API Gemini (${readable}). Tente novamente em alguns instantes ou verifique a sua chave.`
    );
  }

  return new Error(readable || "Erro na API Gemini.");
}

export function stripReasoningTags(rawText: string): string {
  return rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export type CustomTextProviderRuntime = {
  provider: UserApiProviderId;
  apiKey: string;
  model?: string;
  baseUrl?: string;
};

export type ArticleTextGenerationResult = {
  text: string;
  provedor: "gemini" | UserApiProviderId;
  modelo: string;
  usedOwnKey?: boolean;
};

async function generateWithAnthropic(
  prompt: string,
  runtime: CustomTextProviderRuntime,
  options?: {
    responseSchema?: Schema;
    systemInstruction?: string;
    inlineImages?: Array<{ mimeType: string; data: string }>;
    timeoutMs?: number;
  }
): Promise<ArticleTextGenerationResult> {
  const model = runtime.model?.trim() || USER_API_PROVIDER_MAP.anthropic.defaultModel;
  const sysParts: string[] = [];
  if (options?.systemInstruction?.trim()) {
    sysParts.push(options.systemInstruction.trim());
  }
  if (options?.responseSchema) {
    sysParts.push(
      "Responde EXCLUSIVAMENTE com um objeto JSON válido, sem texto antes ou depois nem cercas Markdown."
    );
  }

  const contentBlocks: Array<Record<string, unknown>> = [];
  if (options?.inlineImages && options.inlineImages.length > 0) {
    for (const img of options.inlineImages) {
      contentBlocks.push({
        type: "image",
        source: {
          type: "base64",
          media_type: img.mimeType,
          data: img.data,
        },
      });
    }
  }
  contentBlocks.push({ type: "text", text: prompt });

  const requestTimeout = Math.max(5_000, Math.min(55_000, options?.timeoutMs ?? 42_000));

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": runtime.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      ...(sysParts.length > 0 ? { system: sysParts.join("\n\n") } : {}),
      messages: [
        {
          role: "user",
          content:
            contentBlocks.length === 1 ? prompt : contentBlocks,
        },
      ],
    }),
    signal: AbortSignal.timeout(requestTimeout),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Anthropic Claude (${res.status}): ${
        errText.slice(0, 260) || "verifique sua chave nas Definições."
      }`
    );
  }

  const body = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const rawText = (body.content ?? [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text ?? "")
    .join("\n");
  const text = stripReasoningTags(rawText);
  if (!text) {
    throw new Error(
      `O modelo Anthropic Claude (${model}) retornou uma resposta vazia.`
    );
  }

  return {
    text,
    provedor: "anthropic",
    modelo: model,
    usedOwnKey: true,
  };
}

async function generateWithOpenAiCompatible(
  prompt: string,
  runtime: CustomTextProviderRuntime,
  options?: {
    responseSchema?: Schema;
    systemInstruction?: string;
    inlineImages?: Array<{ mimeType: string; data: string }>;
    timeoutMs?: number;
  }
): Promise<ArticleTextGenerationResult> {
  const catalog = USER_API_PROVIDER_MAP[runtime.provider];
  const model = runtime.model?.trim() || catalog.defaultModel;
  const baseUrl = (runtime.baseUrl?.trim() || catalog.defaultBaseUrl).replace(
    /\/+$/,
    ""
  );

  const messages: Array<Record<string, unknown>> = [];
  const sysParts: string[] = [];
  if (options?.systemInstruction?.trim()) {
    sysParts.push(options.systemInstruction.trim());
  }
  if (options?.responseSchema) {
    sysParts.push(
      "Responde EXCLUSIVAMENTE com um objeto JSON válido, sem markdown nem comentários extras."
    );
  }
  if (sysParts.length > 0) {
    messages.push({ role: "system", content: sysParts.join("\n\n") });
  }

  if (options?.inlineImages && options.inlineImages.length > 0) {
    messages.push({
      role: "user",
      content: [
        ...options.inlineImages.map((img) => ({
          type: "image_url",
          image_url: {
            url: `data:${img.mimeType};base64,${img.data}`,
          },
        })),
        { type: "text", text: prompt },
      ],
    });
  } else {
    messages.push({ role: "user", content: prompt });
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${runtime.apiKey}`,
    "Content-Type": "application/json",
  };
  if (runtime.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://criador.artificializar.site";
    headers["X-Title"] = "Mulebi";
  }

  const deadlineAt = Date.now() + Math.max(8_000, Math.min(55_000, options?.timeoutMs ?? 42_000));

  const sendRequest = async (useJsonFormat: boolean) => {
    const remaining = Math.max(4_000, deadlineAt - Date.now());
    return fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages,
        ...(useJsonFormat
          ? { response_format: { type: "json_object" } }
          : {}),
      }),
      signal: AbortSignal.timeout(remaining),
    });
  };

  const wantsJson =
    Boolean(options?.responseSchema) && runtime.provider !== "nvidia";
  let res = await sendRequest(wantsJson);

  if (
    !res.ok &&
    wantsJson &&
    (res.status === 400 || res.status === 422) &&
    deadlineAt - Date.now() > 4_000
  ) {
    res = await sendRequest(false);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `${catalog.label} (${res.status}): ${
        errText.slice(0, 260) || "verifique sua chave e modelo nas Definições."
      }`
    );
  }

  const body = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | Array<{ text?: string }> };
    }>;
  };
  const rawContent = body.choices?.[0]?.message?.content;
  const rawText = Array.isArray(rawContent)
    ? rawContent.map((c) => c.text ?? "").join("\n")
    : typeof rawContent === "string"
    ? rawContent
    : "";

  const text = stripReasoningTags(rawText);
  if (!text) {
    throw new Error(
      `O modelo ${catalog.label} (${model}) retornou uma resposta vazia.`
    );
  }

  return {
    text,
    provedor: runtime.provider,
    modelo: model,
    usedOwnKey: true,
  };
}

/**
 * Gera texto de artigos (esboço, seções, sugestões e organização de narração)
 * usando Gemini da plataforma por padrão ou a chave opcional configurada pelo utilizador nas Definições.
 */
export async function generateArticleText(
  prompt: string,
  options?: {
    responseSchema?: Schema;
    systemInstruction?: string;
    tentativas?: number;
    inlineImages?: Array<{ mimeType: string; data: string }>;
    userProvider?: CustomTextProviderRuntime | null;
    timeoutMs?: number;
    perAttemptTimeoutMs?: number;
    maxModelsToTry?: number;
  }
): Promise<ArticleTextGenerationResult> {
  const custom = options?.userProvider;
  if (custom) {
    if (custom.provider === "anthropic") {
      return generateWithAnthropic(prompt, custom, options);
    }
    if (custom.provider !== "gemini") {
      return generateWithOpenAiCompatible(prompt, custom, options);
    }
  }

  const isUserGeminiKey = custom?.provider === "gemini";
  const ai = isUserGeminiKey
    ? createGeminiBetaClientWithKey(custom.apiKey)
    : getGeminiClient();
  const allModels = isUserGeminiKey
    ? Array.from(
        new Set(
          [custom.model?.trim(), ...GEMINI_TEXT_CANDIDATE_MODELS].filter(
            (m): m is string => Boolean(m)
          )
        )
      )
    : GEMINI_TEXT_CANDIDATE_MODELS;
  const candidateModels =
    options?.maxModelsToTry && options.maxModelsToTry > 0
      ? allModels.slice(0, options.maxModelsToTry)
      : allModels;

  const baseConfig: Record<string, unknown> = {};
  if (options?.systemInstruction?.trim()) {
    baseConfig.systemInstruction = options.systemInstruction.trim();
  }
  if (options?.responseSchema) {
    baseConfig.responseMimeType = "application/json";
    baseConfig.responseSchema = options.responseSchema;
  }

  const contents =
    options?.inlineImages && options.inlineImages.length > 0
      ? {
          parts: [
            ...options.inlineImages.map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            })),
            { text: prompt },
          ],
        }
      : prompt;

  const totalTimeoutMs = Math.max(8_000, Math.min(55_000, options?.timeoutMs ?? 45_000));
  const perAttemptCapMs = Math.max(5_000, options?.perAttemptTimeoutMs ?? 30_000);
  const deadlineAt = Date.now() + totalTimeoutMs;

  let lastError: unknown = null;

  for (const modelName of candidateModels) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 3_500) {
      break;
    }

    try {
      const attemptTimeoutMs = Math.min(remainingMs, perAttemptCapMs);
      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          ...baseConfig,
          abortSignal: AbortSignal.timeout(attemptTimeoutMs),
        },
      });

      const text = stripReasoningTags(response.text?.trim() ?? "");
      if (!text) {
        throw new Error(
          `O modelo Gemini (${modelName}) retornou uma resposta vazia.`
        );
      }

      return {
        text,
        provedor: "gemini",
        modelo: modelName,
        ...(isUserGeminiKey ? { usedOwnKey: true } : {}),
      };
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
      if (
        msg.includes("api_key_invalid") ||
        msg.includes("api key not valid") ||
        msg.includes("permission_denied") ||
        msg.includes("403")
      ) {
        break;
      }
    }
  }

  throw formatGeminiError(lastError, isUserGeminiKey);
}

/**
 * Aliases mantidos para compatibilidade: toda geração de texto usa Gemini gratuito.
 */
export async function generateFreeText(
  prompt: string,
  tentativas = 3
): Promise<ArticleTextGenerationResult> {
  return generateArticleText(prompt, { tentativas });
}

export async function generatePaidGeminiText(
  prompt: string,
  options?: {
    responseSchema?: Schema;
    systemInstruction?: string;
  }
): Promise<ArticleTextGenerationResult> {
  return generateArticleText(prompt, options);
}
