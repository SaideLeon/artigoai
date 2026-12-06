export const USER_API_PROVIDER_IDS = [
  "gemini",
  "anthropic",
  "openai",
  "nvidia",
  "openrouter",
  "groq",
  "custom",
] as const;

export type UserApiProviderId = (typeof USER_API_PROVIDER_IDS)[number];

export type PreferredTextProvider = "auto" | UserApiProviderId;
export type PreferredImageProvider = "auto" | "nvidia" | "openai";

export type ProviderCapability = "text" | "search" | "image" | "audio";

export type UserApiProviderCatalogEntry = {
  id: UserApiProviderId;
  label: string;
  shortLabel: string;
  description: string;
  capabilities: ProviderCapability[];
  keyPlaceholder: string;
  defaultModel: string;
  defaultImageModel?: string;
  suggestedModels: string[];
  defaultBaseUrl: string;
  supportsCustomBaseUrl: boolean;
  docsUrl: string;
};

export const USER_API_PROVIDER_CATALOG: UserApiProviderCatalogEntry[] = [
  {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    description: "Geração de artigos, sugestões, narração e pesquisa com Google Search.",
    capabilities: ["text", "search"],
    keyPlaceholder: "AIzaSy...",
    defaultModel: "gemini-2.5-flash",
    suggestedModels: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-3.5-flash-lite"],
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    supportsCustomBaseUrl: false,
    docsUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    shortLabel: "Claude",
    description: "Escrita editorial refinada, esboços e revisão de narração com modelos Claude.",
    capabilities: ["text"],
    keyPlaceholder: "sk-ant-api03-...",
    defaultModel: "claude-sonnet-4-5",
    suggestedModels: [
      "claude-sonnet-4-5",
      "claude-3-7-sonnet-latest",
      "claude-3-5-haiku-latest",
    ],
    defaultBaseUrl: "https://api.anthropic.com",
    supportsCustomBaseUrl: false,
    docsUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "openai",
    label: "OpenAI (GPT & Imagens)",
    shortLabel: "OpenAI",
    description: "Geração de texto com modelos GPT, transcrição Whisper e criação de imagens.",
    capabilities: ["text", "image", "audio"],
    keyPlaceholder: "sk-proj-...",
    defaultModel: "gpt-4o-mini",
    defaultImageModel: "dall-e-3",
    suggestedModels: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o", "gpt-4.1"],
    defaultBaseUrl: "https://api.openai.com/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM",
    shortLabel: "NVIDIA",
    description: "Geração de imagens 16:9 (FLUX.3 Klein) e modelos de texto via NVIDIA NIM.",
    capabilities: ["image", "text"],
    keyPlaceholder: "nvapi-...",
    defaultModel: "meta/llama-3.3-70b-instruct",
    defaultImageModel: "black-forest-labs/flux-3-image-klein",
    suggestedModels: [
      "meta/llama-3.3-70b-instruct",
      "deepseek-ai/deepseek-r1",
    ],
    defaultBaseUrl: "https://integrate.api.nvidia.com/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://build.nvidia.com",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    description: "Acesso unificado a dezenas de modelos (Claude, GPT, Gemini, DeepSeek, Llama).",
    capabilities: ["text"],
    keyPlaceholder: "sk-or-v1-...",
    defaultModel: "openai/gpt-4o-mini",
    suggestedModels: [
      "openai/gpt-4o-mini",
      "anthropic/claude-sonnet-4",
      "google/gemini-2.5-flash",
      "deepseek/deepseek-chat-v3-0324",
    ],
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://openrouter.ai/keys",
  },
  {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    description: "Texto ultrarrápido, pesquisa web integrada e transcrição de áudio Whisper.",
    capabilities: ["text", "search", "audio"],
    keyPlaceholder: "gsk_...",
    defaultModel: "openai/gpt-oss-120b",
    suggestedModels: [
      "openai/gpt-oss-120b",
      "llama-3.3-70b-versatile",
      "qwen/qwen3-32b",
    ],
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://console.groq.com/keys",
  },
  {
    id: "custom",
    label: "Outro Provedor (Compatível OpenAI)",
    shortLabel: "Outro",
    description: "DeepSeek, Mistral, xAI Grok, Together AI, Fireworks ou outro endpoint HTTPS.",
    capabilities: ["text"],
    keyPlaceholder: "sk-...",
    defaultModel: "deepseek-chat",
    suggestedModels: ["deepseek-chat", "mistral-large-latest", "grok-3-mini"],
    defaultBaseUrl: "https://api.deepseek.com/v1",
    supportsCustomBaseUrl: true,
    docsUrl: "",
  },
];

export const USER_API_PROVIDER_MAP: Record<
  UserApiProviderId,
  UserApiProviderCatalogEntry
> = Object.fromEntries(
  USER_API_PROVIDER_CATALOG.map((entry) => [entry.id, entry])
) as Record<UserApiProviderId, UserApiProviderCatalogEntry>;

export function isValidUserApiProviderId(
  value: unknown
): value is UserApiProviderId {
  return (
    typeof value === "string" &&
    (USER_API_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export function isValidPreferredTextProvider(
  value: unknown
): value is PreferredTextProvider {
  return value === "auto" || isValidUserApiProviderId(value);
}

export function isValidPreferredImageProvider(
  value: unknown
): value is PreferredImageProvider {
  return value === "auto" || value === "nvidia" || value === "openai";
}

export function maskApiKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "";
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}••••`;
  }
  if (clean.length <= 14) {
    return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function sanitizeModelOverride(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[\r\n\t]/g, "").slice(0, 120);
  if (!cleaned) return null;
  if (!/^[A-Za-z0-9._:/-]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export type MaskedUserApiKeyDto = {
  provider: UserApiProviderId;
  hasKey: boolean;
  keyHint: string;
  modelOverride: string;
  baseUrl: string;
  isActive: boolean;
  updatedAt: string | null;
};

export type UserApiKeyPreferencesDto = {
  useCustomKeys: boolean;
  preferredTextProvider: PreferredTextProvider;
  preferredImageProvider: PreferredImageProvider;
};

export type UserApiKeysStateResponse = {
  authenticated: boolean;
  migrationPending: boolean;
  encryptionConfigured: boolean;
  preferences: UserApiKeyPreferencesDto;
  keys: MaskedUserApiKeyDto[];
  erro?: string;
  message?: string;
};
