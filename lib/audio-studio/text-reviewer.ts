import { ThinkingLevel } from "@google/genai";
import {
  createGeminiClientWithKey,
  generateArticleText,
  getGeminiBetaClient,
  isProviderTimeoutError,
  type CustomTextProviderRuntime,
} from "@/lib/ai-providers";
import {
  MAX_AUDIO_STUDIO_TEXT_LENGTH,
  SUPPORTED_AUDIO_LANGUAGES,
} from "@/lib/audio-studio/options";
import { sanitizeAudioProjectTitle } from "@/lib/audio-studio/wav-utils";

const REVIEWER_MODEL = "gemini-3.1-flash-lite";

export async function reviewDictatedText(
  rawText: string,
  languageCode: string,
  userProvider?: CustomTextProviderRuntime | null
): Promise<string> {
  const cleaned = rawText.trim();
  if (!cleaned) {
    throw new Error("Nenhuma fala foi reconhecida na gravação.");
  }

  const langInfo = SUPPORTED_AUDIO_LANGUAGES.find((l) => l.code === languageCode);
  const langLabel = langInfo ? langInfo.promptName : "Brazilian Portuguese";

  const systemInstruction = [
    `You are a strict text editor and proofreader for ${langLabel} narration scripts.`,
    "Your job is to review, structure, punctuate, and improve the readability and formatting of the user's dictated speech WITHOUT changing their words.",
    "STRICT RULES:",
    "1. DO NOT replace, substitute, paraphrase, summarize, remove, or add new content words.",
    "2. Keep the user's exact words in the exact order they were spoken.",
    "3. Only add/fix punctuation (periods, commas, question marks, exclamation marks), capitalization, spelling/accents of the spoken words, and clear paragraph/sentence breaks so the script flows cleanly when narrated.",
    "4. Return ONLY the revised text itself, with no explanations, prefixes, quotes, or commentary.",
  ].join(" ");

  if (userProvider && userProvider.provider !== "gemini") {
    const res = await generateArticleText(cleaned, {
      systemInstruction,
      userProvider,
      timeoutMs: 22_000,
    });
    return (res.text.trim() || cleaned).slice(0, MAX_AUDIO_STUDIO_TEXT_LENGTH);
  }

  const isUserGemini = userProvider?.provider === "gemini";
  try {
    const ai = isUserGemini
      ? createGeminiClientWithKey(userProvider.apiKey)
      : getGeminiBetaClient();

    const response = await ai.models.generateContent({
      model: userProvider?.model?.trim() || REVIEWER_MODEL,
      contents: cleaned,
      config: {
        systemInstruction,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MINIMAL,
        },
        abortSignal: AbortSignal.timeout(20_000),
      },
    });

    const reviewed = (response.text ?? "").trim();
    if (reviewed) {
      return reviewed.slice(0, MAX_AUDIO_STUDIO_TEXT_LENGTH);
    }
  } catch (err) {
    if (isProviderTimeoutError(err)) {
      return cleaned.slice(0, MAX_AUDIO_STUDIO_TEXT_LENGTH);
    }
    const fallbackRes = await generateArticleText(cleaned, {
      systemInstruction,
      userProvider,
      timeoutMs: 18_000,
      maxModelsToTry: 2,
    });
    return (fallbackRes.text.trim() || cleaned).slice(
      0,
      MAX_AUDIO_STUDIO_TEXT_LENGTH
    );
  }

  return cleaned.slice(0, MAX_AUDIO_STUDIO_TEXT_LENGTH);
}

function buildFallbackProjectTitle(text: string): string {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 4);
  return sanitizeAudioProjectTitle(words.join("_"));
}

export async function generateAudioProjectTitle(
  text: string,
  languageCode: string,
  userProvider?: CustomTextProviderRuntime | null
): Promise<string> {
  const cleaned = text.trim();
  if (!cleaned) {
    return "Meu_Projeto";
  }

  const langInfo = SUPPORTED_AUDIO_LANGUAGES.find((l) => l.code === languageCode);
  const langLabel = langInfo ? langInfo.promptName : "Brazilian Portuguese";

  try {
    const res = await generateArticleText(cleaned.slice(0, 1400), {
      systemInstruction: [
        `Analyze the context and central subject of this ${langLabel} narration script and generate a concise, descriptive file title in ${langLabel}.`,
        "Rules:",
        "1. Use 2 to 5 words maximum.",
        "2. Return ONLY the title words, with no quotes, no file extension, no punctuation, and no explanations.",
        "3. Capture the core theme of the text cleanly.",
      ].join(" "),
      userProvider,
      timeoutMs: 10_000,
      maxModelsToTry: 1,
    });

    const candidate = res.text.trim();
    if (!candidate) {
      return buildFallbackProjectTitle(cleaned);
    }
    return sanitizeAudioProjectTitle(candidate);
  } catch {
    return buildFallbackProjectTitle(cleaned);
  }
}
