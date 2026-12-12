export interface AudioLanguageOption {
  code: string;
  label: string;
  promptName: string;
  ttsLanguageCode?: string;
}

export interface AudioVoiceOption {
  id: string;
  label: string;
  description: string;
}

export interface AudioStyleOption {
  id: string;
  label: string;
  instruction: string;
}

export const SUPPORTED_AUDIO_LANGUAGES: AudioLanguageOption[] = [
  {
    code: "pt",
    label: "Português (Brasil)",
    promptName: "Brazilian Portuguese",
    ttsLanguageCode: "pt-BR",
  },
  { code: "en", label: "Inglês (English)", promptName: "English" },
  { code: "es", label: "Espanhol (Español)", promptName: "Spanish" },
  { code: "fr", label: "Francês (Français)", promptName: "French" },
  { code: "de", label: "Alemão (Deutsch)", promptName: "German" },
  { code: "it", label: "Italiano (Italiano)", promptName: "Italian" },
  { code: "ja", label: "Japonês (日本語)", promptName: "Japanese" },
  { code: "ko", label: "Coreano (한국어)", promptName: "Korean" },
];

export const AUDIO_STUDIO_VOICES: AudioVoiceOption[] = [
  { id: "Kore", label: "Kore", description: "Firme e clara" },
  { id: "Puck", label: "Puck", description: "Animada e expressiva" },
  { id: "Charon", label: "Charon", description: "Informativa e profunda" },
  { id: "Fenrir", label: "Fenrir", description: "Dinâmica e intensa" },
  { id: "Zephyr", label: "Zephyr", description: "Brilhante e leve" },
  { id: "Aoede", label: "Aoede", description: "Suave e natural" },
  { id: "Autonoe", label: "Autonoe", description: "Brilhante e acolhedora" },
  { id: "Achernar", label: "Achernar", description: "Macia e serena" },
  { id: "Achird", label: "Achird", description: "Amigável e conversacional" },
  { id: "Algieba", label: "Algieba", description: "Fluida e articulada" },
  { id: "Alnilam", label: "Alnilam", description: "Decidida e corporativa" },
  { id: "Algenib", label: "Algenib", description: "Grave e marcante" },
];

export const AUDIO_NARRATION_STYLES: AudioStyleOption[] = [
  {
    id: "natural",
    label: "Padrão (Natural)",
    instruction: "Clear, natural, balanced studio narration",
  },
  {
    id: "news",
    label: "Locutor Profissional",
    instruction: "Clear, authoritative, professional news anchor",
  },
  {
    id: "calm",
    label: "Calmo e Acolhedor",
    instruction: "Warm, calm, soothing, unhurried storytelling",
  },
  {
    id: "energetic",
    label: "Entusiasmado",
    instruction: "Upbeat, bright, energetic, engaging presenter",
  },
  {
    id: "documentary",
    label: "Documentário",
    instruction: "Measured, cinematic, thoughtful documentary narrator",
  },
  {
    id: "educational",
    label: "Didático",
    instruction: "Articulate, patient, clear educational instructor",
  },
  {
    id: "custom",
    label: "Personalizado...",
    instruction: "",
  },
];

export interface AudioTranscriptionWord {
  word: string;
  start: number;
  end: number;
}

export interface AudioTranscriptionSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface AudioTranscriptionResult {
  text: string;
  language: string;
  duration: number;
  segments: AudioTranscriptionSegment[];
  words: AudioTranscriptionWord[];
  provider?: string;
}

// O texto completo pode ter até 2.000 palavras; a síntese é dividida em blocos de até 700.
export const MAX_AUDIO_STUDIO_WORDS = 2000;
export const AUDIO_STUDIO_TTS_CHUNK_WORDS = 700;
export const MAX_AUDIO_STUDIO_TEXT_LENGTH = 12000;

export function countAudioStudioWords(value: string): number {
  const cleaned = value.trim();
  return cleaned ? cleaned.split(/\s+/).length : 0;
}

export function splitAudioStudioTextIntoChunks(
  value: string,
  maxWords = AUDIO_STUDIO_TTS_CHUNK_WORDS
): string[] {
  const tokens = value.match(/\S+\s*/g) ?? [];
  if (tokens.length === 0) return [];
  if (!Number.isInteger(maxWords) || maxWords < 1) {
    throw new Error("O tamanho de cada parte deve ser um número positivo de palavras.");
  }
  const chunks: string[] = [];
  let current: string[] = [];
  for (let index = 0; index < tokens.length; index++) {
    current.push(tokens[index]);
    if (current.length === maxWords || index === tokens.length - 1) {
      chunks.push(current.join("").trim());
      current = [];
    }
  }
  return chunks;
}

export function resolveAudioLanguageCode(idioma?: string | null): string {
  if (!idioma) return "pt";
  const lower = idioma.trim().toLowerCase();
  const exact = SUPPORTED_AUDIO_LANGUAGES.find((l) => l.code === lower);
  if (exact) return exact.code;
  if (lower.includes("english") || lower.includes("ingl")) return "en";
  if (lower.includes("espa") || lower.includes("span")) return "es";
  if (lower.includes("fran") || lower.includes("fren")) return "fr";
  if (lower.includes("alem") || lower.includes("germ") || lower === "de") return "de";
  if (lower.includes("ital")) return "it";
  if (lower.includes("japon") || lower.includes("japan")) return "ja";
  if (lower.includes("core") || lower.includes("kore")) return "ko";
  return "pt";
}
