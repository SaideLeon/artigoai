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
export type PreferredImageProvider =
  | "auto"
  | "system"
  | "gemini"
  | "nvidia"
  | "openai";
export type PreferredAudioProvider =
  | "auto"
  | "system"
  | "gemini"
  | "groq"
  | "openai";

export type ProviderCapability = "text" | "search" | "image" | "audio";

export type GeminiModelCategory =
  | "text"
  | "image"
  | "tts"
  | "transcribe"
  | "live";

export type GeminiCatalogModel = {
  id: string;
  name: string;
  family: "Gemini 4" | "Gemini 3" | "Gemini 2.5" | "Nano Banana";
  category: GeminiModelCategory;
  description: string;
  tier?: "free" | "paid" | "preview" | "legacy";
  recommended?: boolean;
};

export const GEMINI_MODEL_CATALOG: GeminiCatalogModel[] = [
  // Texto, Artigos, Pesquisa e Direção de Vídeo
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    family: "Gemini 3",
    category: "text",
    description: "Rápido, econômico e ótimo para artigos, SEO e planos de vídeo.",
    tier: "free",
    recommended: true,
  },
  {
    id: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    family: "Gemini 4",
    category: "text",
    description: "Geração Gemini 4 ágil e versátil para texto, pesquisa e roteiros.",
    tier: "free",
    recommended: true,
  },
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    family: "Gemini 4",
    category: "text",
    description: "Equilíbrio avançado entre velocidade e raciocínio complexo.",
    tier: "paid",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    family: "Gemini 4",
    category: "text",
    description: "Máxima profundidade de raciocínio, análise e escrita estruturada.",
    tier: "paid",
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    family: "Gemini 3",
    category: "text",
    description: "Modelo multimodal rápido da família Gemini 3.8.",
    tier: "free",
  },
  {
    id: "gemini-3.6-flash",
    name: "Gemini 3.6 Flash",
    family: "Gemini 3",
    category: "text",
    description: "Bom desempenho geral para tarefas editoriais e JSON estruturado.",
    tier: "free",
  },
  {
    id: "gemini-3.1-flash-lite",
    name: "Gemini 3.1 Flash-Lite",
    family: "Gemini 3",
    category: "text",
    description: "Leve e de baixa latência para respostas rápidas.",
    tier: "free",
  },
  {
    id: "gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro",
    family: "Gemini 3",
    category: "text",
    description: "Modelo Pro da série 3 para conteúdos densos e técnicos.",
    tier: "preview",
  },
  {
    id: "gemini-3-flash-preview",
    name: "Gemini 3 Flash",
    family: "Gemini 3",
    category: "text",
    description: "Preview rápido da família Gemini 3.",
    tier: "preview",
  },
  {
    id: "gemini-omni-1.2-flash",
    name: "Gemini Omni Flash",
    family: "Gemini 3",
    category: "text",
    description: "Modelo multimodal unificado para compreensão ampla.",
    tier: "paid",
  },
  {
    id: "gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash-Lite",
    family: "Gemini 2.5",
    category: "text",
    description: "Modelo 2.5 ativo para compatibilidade com fluxos existentes.",
    tier: "legacy",
  },

  // Geração de Imagens (Nano Banana)
  {
    id: "gemini-3.1-flash-lite-image",
    name: "Nano Banana 2 Lite",
    family: "Nano Banana",
    category: "image",
    description: "Geração rápida e nítida de imagens em 16:9, 9:16 e 1:1.",
    tier: "paid",
    recommended: true,
  },
  {
    id: "gemini-nano-banana-3",
    name: "Nano Banana 3",
    family: "Nano Banana",
    category: "image",
    description: "Modelo mais avançado de imagens do Gemini (1K/2K/4K e busca visual).",
    tier: "paid",
    recommended: true,
  },
  {
    id: "gemini-nano-banana-2.1",
    name: "Nano Banana 2.1",
    family: "Nano Banana",
    category: "image",
    description: "Alta fidelidade estética e consistência visual.",
    tier: "paid",
  },
  {
    id: "gemini-3.1-flash-image",
    name: "Nano Banana 2",
    family: "Nano Banana",
    category: "image",
    description: "Equilíbrio entre velocidade e riqueza visual para cenas e artigos.",
    tier: "paid",
  },
  {
    id: "gemini-3-pro-image",
    name: "Nano Banana Pro",
    family: "Nano Banana",
    category: "image",
    description: "Fotorrealismo editorial e detalhes finos.",
    tier: "paid",
  },
  {
    id: "gemini-2.5-flash-image",
    name: "Nano Banana (2.5 Flash Image)",
    family: "Nano Banana",
    category: "image",
    description: "Geração criativa rápida da série 2.5.",
    tier: "legacy",
  },

  // Narração / Áudio TTS
  {
    id: "gemini-3.8-flash-lite-tts",
    name: "Gemini 3.8 Flash-Lite TTS",
    family: "Gemini 3",
    category: "tts",
    description: "Síntese de voz natural, rápida e recomendada para estúdio e vídeo.",
    tier: "free",
    recommended: true,
  },
  {
    id: "gemini-3.8-flash-tts",
    name: "Gemini 3.8 Flash TTS",
    family: "Gemini 3",
    category: "tts",
    description: "Alta expressividade e controle de estilo de locução.",
    tier: "free",
  },
  {
    id: "gemini-3.1-flash-tts-preview",
    name: "Gemini 3.1 Flash TTS",
    family: "Gemini 3",
    category: "tts",
    description: "Preview rápido de texto para fala.",
    tier: "preview",
  },
  {
    id: "gemini-2.5-flash-preview-tts",
    name: "Gemini 2.5 Flash TTS",
    family: "Gemini 2.5",
    category: "tts",
    description: "Síntese controlável com ajuste fino de ritmo.",
    tier: "legacy",
  },
  {
    id: "gemini-2.5-pro-preview-tts",
    name: "Gemini 2.5 Pro TTS",
    family: "Gemini 2.5",
    category: "tts",
    description: "Alta fidelidade para podcasts, narrações longas e audiobooks.",
    tier: "legacy",
  },

  // Transcrição de Áudio
  {
    id: "gemini-3.5-transcribe",
    name: "Gemini 3.5 Transcribe",
    family: "Gemini 3",
    category: "transcribe",
    description: "Transcrição precisa de áudio com pontuação natural.",
    tier: "free",
    recommended: true,
  },
  {
    id: "gemini-3.5-transcribe-live",
    name: "Gemini 3.5 Transcribe Live",
    family: "Gemini 3",
    category: "transcribe",
    description: "Transcrição otimizada para fala contínua em tempo real.",
    tier: "free",
  },

  // Modelos Live & Tradução
  {
    id: "gemini-4-live",
    name: "Gemini 4 Live",
    family: "Gemini 4",
    category: "live",
    description: "Áudio e vídeo em tempo real via Live API / WebSocket.",
    tier: "free",
  },
  {
    id: "gemini-4-live-translate",
    name: "Gemini 4 Live Translate",
    family: "Gemini 4",
    category: "live",
    description: "Tradução simultânea de fala via Live API.",
    tier: "free",
  },
  {
    id: "gemini-3.8-live",
    name: "Gemini 3.8 Live",
    family: "Gemini 3",
    category: "live",
    description: "Conversação em tempo real da família 3.8.",
    tier: "free",
  },
  {
    id: "gemini-3.8-live-extended-thinking",
    name: "Gemini 3.8 Live Extended Thinking",
    family: "Gemini 3",
    category: "live",
    description: "Live API com raciocínio estendido.",
    tier: "free",
  },
  {
    id: "gemini-3.5-live-translate-preview",
    name: "Gemini 3.5 Live Translate",
    family: "Gemini 3",
    category: "live",
    description: "Tradução de voz ao vivo (preview).",
    tier: "preview",
  },
  {
    id: "gemini-3.1-flash-live-preview",
    name: "Gemini 3.1 Flash Live",
    family: "Gemini 3",
    category: "live",
    description: "Streaming de áudio de baixa latência (preview).",
    tier: "preview",
  },
  {
    id: "gemini-2.5-flash-native-audio-preview-12-2025",
    name: "Gemini 2.5 Flash Live",
    family: "Gemini 2.5",
    category: "live",
    description: "Áudio nativo em tempo real da série 2.5.",
    tier: "legacy",
  },
];

export function isGeminiImageModelId(modelId: string): boolean {
  const lower = modelId.trim().toLowerCase();
  return (
    lower.includes("image") ||
    lower.includes("nano-banana") ||
    lower.includes("imagen")
  );
}

export function isGeminiTtsModelId(modelId: string): boolean {
  return modelId.trim().toLowerCase().includes("tts");
}

export function isGeminiTranscribeModelId(modelId: string): boolean {
  const lower = modelId.trim().toLowerCase();
  return lower.includes("transcribe");
}

export type UserApiProviderCatalogEntry = {
  id: UserApiProviderId;
  label: string;
  shortLabel: string;
  description: string;
  capabilities: ProviderCapability[];
  keyPlaceholder: string;
  defaultModel: string;
  defaultImageModel?: string;
  defaultAudioModel?: string;
  defaultTranscribeModel?: string;
  suggestedModels: string[];
  suggestedImageModels?: string[];
  suggestedAudioModels?: string[];
  suggestedTranscribeModels?: string[];
  defaultBaseUrl: string;
  supportsCustomBaseUrl: boolean;
  docsUrl: string;
};

export const USER_API_PROVIDER_CATALOG: UserApiProviderCatalogEntry[] = [
  {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    description:
      "Artigos, sugestões, pesquisa Google Search, imagens (Nano Banana), narração TTS e transcrição com qualquer modelo Gemini.",
    capabilities: ["text", "search", "image", "audio"],
    keyPlaceholder: "AIzaSy...",
    defaultModel: "gemini-3.5-flash-lite",
    defaultImageModel: "gemini-3.1-flash-lite-image",
    defaultAudioModel: "gemini-3.8-flash-lite-tts",
    defaultTranscribeModel: "gemini-3.5-transcribe",
    suggestedModels: [
      "gemini-3.5-flash-lite",
      "gemini-4-hydrogen",
      "gemini-4-neon",
      "gemini-4-carbon",
      "gemini-3.8-flash",
      "gemini-3.1-flash-lite",
    ],
    suggestedImageModels: [
      "gemini-3.1-flash-lite-image",
      "gemini-nano-banana-3",
      "gemini-nano-banana-2.1",
      "gemini-3.1-flash-image",
      "gemini-3-pro-image",
      "gemini-2.5-flash-image",
    ],
    suggestedAudioModels: [
      "gemini-3.8-flash-lite-tts",
      "gemini-3.8-flash-tts",
      "gemini-3.1-flash-tts-preview",
      "gemini-2.5-flash-preview-tts",
      "gemini-2.5-pro-preview-tts",
    ],
    suggestedTranscribeModels: [
      "gemini-3.5-transcribe",
      "gemini-3.5-transcribe-live",
      "gemini-3.8-flash",
    ],
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    supportsCustomBaseUrl: false,
    docsUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    shortLabel: "Claude",
    description:
      "Escrita editorial refinada, esboços e revisão de narração com modelos Claude.",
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
    description:
      "Geração de texto com modelos GPT, transcrição Whisper e criação de imagens.",
    capabilities: ["text", "image", "audio"],
    keyPlaceholder: "sk-proj-...",
    defaultModel: "gpt-4o-mini",
    defaultImageModel: "dall-e-3",
    suggestedModels: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o", "gpt-4.1"],
    suggestedImageModels: ["dall-e-3", "gpt-image-1"],
    defaultBaseUrl: "https://api.openai.com/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM",
    shortLabel: "NVIDIA",
    description:
      "Geração de imagens 16:9 (FLUX.3 Klein) e modelos de texto via NVIDIA NIM.",
    capabilities: ["image", "text"],
    keyPlaceholder: "nvapi-...",
    defaultModel: "meta/llama-3.3-70b-instruct",
    defaultImageModel: "black-forest-labs/flux-3-image-klein",
    suggestedModels: [
      "meta/llama-3.3-70b-instruct",
      "deepseek-ai/deepseek-r1",
    ],
    suggestedImageModels: [
      "black-forest-labs/flux-3-image-klein",
      "black-forest-labs/flux.2-klein-4b",
      "stabilityai/stable-diffusion-3-medium",
    ],
    defaultBaseUrl: "https://integrate.api.nvidia.com/v1",
    supportsCustomBaseUrl: false,
    docsUrl: "https://build.nvidia.com",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    description:
      "Acesso unificado a dezenas de modelos (Claude, GPT, Gemini, DeepSeek, Llama).",
    capabilities: ["text"],
    keyPlaceholder: "sk-or-v1-...",
    defaultModel: "openai/gpt-4o-mini",
    suggestedModels: [
      "openai/gpt-4o-mini",
      "anthropic/claude-sonnet-4",
      "google/gemini-3.5-flash-lite",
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
    description:
      "Texto ultrarrápido, pesquisa web integrada e transcrição de áudio Whisper.",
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
    description:
      "DeepSeek, Mistral, xAI Grok, Together AI, Fireworks ou outro endpoint HTTPS.",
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
  return (
    value === "auto" ||
    value === "system" ||
    value === "gemini" ||
    value === "nvidia" ||
    value === "openai"
  );
}

export function isValidPreferredAudioProvider(
  value: unknown
): value is PreferredAudioProvider {
  return (
    value === "auto" ||
    value === "system" ||
    value === "gemini" ||
    value === "groq" ||
    value === "openai"
  );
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
  imageModelOverride?: string;
  audioModelOverride?: string;
  transcribeModelOverride?: string;
  baseUrl: string;
  isActive: boolean;
  updatedAt: string | null;
};

export type UserApiKeyPreferencesDto = {
  useCustomKeys: boolean;
  preferredTextProvider: PreferredTextProvider;
  preferredImageProvider: PreferredImageProvider;
  preferredAudioProvider?: PreferredAudioProvider;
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
