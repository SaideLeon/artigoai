import { NextResponse } from "next/server";
import { Groq } from "groq-sdk";
import {
  createGeminiBetaClientWithKey,
  formatGeminiError,
  getGeminiBetaClient,
  isProviderTimeoutError,
} from "@/lib/ai-providers";
import {
  pickUserAudioProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";
import {
  clampWordsToDuration,
  estimateWordTimestampsFromText,
  getWavDurationSeconds,
  segmentsToWordTimestamps,
  WHITEBOARD_AUDIO_EXTENSIONS,
  wordsToSrt,
  type WhiteboardWord,
} from "@/lib/whiteboard/srt";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 24 * 1024 * 1024; // 24 MB
const MAX_GEMINI_INLINE_BYTES = 14 * 1024 * 1024; // 14 MB inline base64 cap

function mapLanguageCode(idioma?: string | null): string | undefined {
  if (!idioma) return undefined;
  const lower = idioma.toLowerCase();
  if (lower.includes("portugu")) return "pt";
  if (lower.includes("english") || lower === "en") return "en";
  if (lower.includes("espa") || lower === "es") return "es";
  if (lower.includes("fran") || lower === "fr") return "fr";
  return undefined;
}

function resolveAudioFilename(
  originalName: string,
  mimeType: string
): { filename: string; mime: string } {
  const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
  const extFromName = originalName.split(".").pop()?.toLowerCase() ?? "";

  if (WHITEBOARD_AUDIO_EXTENSIONS.has(extFromName)) {
    return {
      filename: `narration.${extFromName}`,
      mime: cleanMime || `audio/${extFromName}`,
    };
  }
  if (cleanMime.includes("mp4") || cleanMime.includes("m4a")) {
    return { filename: "narration.m4a", mime: "audio/mp4" };
  }
  if (cleanMime.includes("mpeg") || cleanMime.includes("mp3")) {
    return { filename: "narration.mp3", mime: "audio/mpeg" };
  }
  if (cleanMime.includes("ogg")) {
    return { filename: "narration.ogg", mime: "audio/ogg" };
  }
  if (cleanMime.includes("wav")) {
    return { filename: "narration.wav", mime: "audio/wav" };
  }
  if (cleanMime.includes("flac")) {
    return { filename: "narration.flac", mime: "audio/flac" };
  }
  return { filename: "narration.webm", mime: "audio/webm" };
}

type WhisperVerbosePayload = {
  text?: string;
  duration?: number;
  language?: string;
  words?: Array<{ word?: string; start?: number; end?: number }>;
  segments?: Array<{ text?: string; start?: number; end?: number }>;
};

function extractWordsFromWhisperPayload(
  payload: WhisperVerbosePayload,
  fallbackDuration: number | null
): { words: WhiteboardWord[]; duration: number } {
  const detectedDuration =
    typeof payload.duration === "number" &&
    Number.isFinite(payload.duration) &&
    payload.duration > 0
      ? payload.duration
      : fallbackDuration ?? 10;

  if (Array.isArray(payload.words) && payload.words.length > 0) {
    const rawWords: WhiteboardWord[] = payload.words
      .filter((item) => item && typeof item.word === "string" && item.word.trim())
      .map((item) => ({
        w: (item.word ?? "").trim(),
        ini: Math.max(0, Number(item.start ?? 0)),
        fim: Math.max(Number(item.start ?? 0) + 0.05, Number(item.end ?? 0)),
      }));
    if (rawWords.length > 0) {
      const clamped = clampWordsToDuration(rawWords, detectedDuration);
      return { words: clamped, duration: detectedDuration };
    }
  }

  if (Array.isArray(payload.segments) && payload.segments.length > 0) {
    const segWords = segmentsToWordTimestamps(payload.segments, detectedDuration);
    if (segWords.length > 0) {
      return { words: segWords, duration: detectedDuration };
    }
  }

  const text = (payload.text ?? "").trim();
  const est = estimateWordTimestampsFromText(text, detectedDuration);
  return { words: est, duration: detectedDuration };
}

export async function POST(req: Request) {
  try {
    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const audioPref = userRuntime?.preferences.preferredAudioProvider ?? "auto";
    const forceSystemAudio = audioPref === "system";
    const userAudioProvider = pickUserAudioProvider(userRuntime);
    const userGemini = forceSystemAudio
      ? undefined
      : userRuntime?.activeProviders.gemini;

    const groqKey =
      userAudioProvider?.provider === "groq"
        ? userAudioProvider.apiKey.trim()
        : process.env.GROQ_API_KEY?.trim() || "";
    const openAiKey =
      userAudioProvider?.provider === "openai"
        ? userAudioProvider.apiKey.trim()
        : "";
    const hasGeminiKey = Boolean(
      userGemini?.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim()
    );

    if (!openAiKey && !groqKey && !hasGeminiKey) {
      return NextResponse.json(
        {
          erro: "Nenhuma chave de transcrição configurada (GROQ_API_KEY, GEMINI_API_KEY ou chave Gemini/OpenAI/Groq nas Definições).",
        },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const audioEntry = formData.get("file");
    const idiomaRaw = formData.get("idioma");
    const durationRaw = formData.get("durationSeconds");

    const idioma = typeof idiomaRaw === "string" ? idiomaRaw : undefined;
    const durationHint =
      typeof durationRaw === "string" && Number.isFinite(Number(durationRaw))
        ? Number(durationRaw)
        : null;

    if (!(audioEntry instanceof File)) {
      return NextResponse.json(
        { erro: "Nenhum arquivo de áudio válido foi enviado." },
        { status: 400 }
      );
    }

    if (audioEntry.size === 0) {
      return NextResponse.json(
        { erro: "O áudio enviado está vazio." },
        { status: 400 }
      );
    }

    if (audioEntry.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { erro: "O áudio excede o limite de 24 MB." },
        { status: 413 }
      );
    }

    const cleanType = (audioEntry.type || "").toLowerCase();
    const rawExt = audioEntry.name.split(".").pop()?.toLowerCase() ?? "";
    const isAudioType =
      cleanType.startsWith("audio/") ||
      cleanType.startsWith("video/webm") ||
      cleanType.startsWith("video/mp4") ||
      WHITEBOARD_AUDIO_EXTENSIONS.has(rawExt);

    if (!isAudioType) {
      return NextResponse.json(
        {
          erro: "Formato de áudio não suportado. Use wav, mp3, m4a, ogg, opus, flac ou webm.",
        },
        { status: 400 }
      );
    }

    const { filename, mime } = resolveAudioFilename(
      audioEntry.name || "narration.webm",
      audioEntry.type || "audio/webm"
    );
    const buffer = await audioEntry.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const wavDuration = getWavDurationSeconds(bytes);
    const fallbackDuration = wavDuration ?? durationHint;
    const languageCode = mapLanguageCode(idioma);
    const deadlineAt = Date.now() + 45_000;

    if (openAiKey) {
      const openAiModel =
        userAudioProvider?.provider === "openai" &&
        userAudioProvider.transcribeModel?.trim()
          ? userAudioProvider.transcribeModel.trim()
          : "gpt-transcribe";
      const supportsVerbose = openAiModel.toLowerCase() === "whisper-1";

      const sendOpenAiTranscribe = async (useVerbose: boolean) => {
        const normalizedFile = new File([buffer], filename, { type: mime });
        const openAiForm = new FormData();
        openAiForm.append("file", normalizedFile);
        openAiForm.append("model", openAiModel);
        openAiForm.append("response_format", useVerbose ? "verbose_json" : "json");
        if (useVerbose) {
          openAiForm.append("timestamp_granularities[]", "word");
          openAiForm.append("timestamp_granularities[]", "segment");
        }
        if (languageCode) {
          openAiForm.append("language", languageCode);
        }

        return fetch("https://api.openai.com/v1/audio/transcriptions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openAiKey}`,
          },
          body: openAiForm,
          signal: AbortSignal.timeout(38_000),
        });
      };

      let res = await sendOpenAiTranscribe(supportsVerbose);
      if (!res.ok && supportsVerbose && res.status === 400) {
        res = await sendOpenAiTranscribe(false);
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(
          `OpenAI Audio (${openAiModel} · ${res.status}): ${
            errBody.slice(0, 220) || "verifique sua chave OpenAI nas Definições."
          }`
        );
      }

      const verboseResult = (await res.json()) as WhisperVerbosePayload;
      const text = (verboseResult.text ?? "").trim();
      if (!text) {
        return NextResponse.json(
          { erro: "Não foi possível detectar fala clara no áudio." },
          { status: 422 }
        );
      }

      const estimatedFallback =
        fallbackDuration ??
        Math.max(4, Math.round((text.split(/\s+/).length / 2.3) * 10) / 10);
      const { words, duration } = extractWordsFromWhisperPayload(
        verboseResult,
        estimatedFallback
      );
      return NextResponse.json({
        text,
        words,
        srtText: wordsToSrt(words),
        duration,
        language: verboseResult.language ?? languageCode ?? null,
        provider: "openai-whisper",
        modelo: openAiModel,
        usedOwnKey: true,
      });
    }

    if (userAudioProvider?.provider === "gemini") {
      if (bytes.length > MAX_GEMINI_INLINE_BYTES) {
        return NextResponse.json(
          {
            erro: "O arquivo de áudio é muito pesado para transcrição direta via Gemini (máx. 14 MB). Comprima em MP3/M4A ou envie junto com o .srt.",
          },
          { status: 413 }
        );
      }

      const ai = createGeminiBetaClientWithKey(userAudioProvider.apiKey);
      const modelName =
        userAudioProvider.transcribeModel?.trim() || "gemini-3.5-transcribe";
      const base64Audio = Buffer.from(bytes).toString("base64");
      let response;
      try {
        response = await ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: mime,
                    data: base64Audio,
                  },
                },
                {
                  text: "Transcreva exatamente o áudio falado, mantendo pontuação natural (pontos finais, vírgulas, interrogações). Responda apenas com a transcrição limpa.",
                },
              ],
            },
          ],
          config: {
            abortSignal: AbortSignal.timeout(Math.min(35_000, deadlineAt - Date.now())),
          },
        });
      } catch (err) {
        throw formatGeminiError(err, true);
      }

      const text = (response.text ?? "").trim();
      if (!text) {
        return NextResponse.json(
          { erro: "Não foi possível detectar fala clara no áudio." },
          { status: 422 }
        );
      }

      const safeDuration =
        fallbackDuration ??
        Math.max(4, Math.round((text.split(/\s+/).length / 2.3) * 10) / 10);
      const words = estimateWordTimestampsFromText(text, safeDuration);

      return NextResponse.json({
        text,
        words,
        srtText: wordsToSrt(words),
        duration: safeDuration,
        language: languageCode ?? null,
        provider: "gemini-transcribe",
        usedOwnKey: true,
      });
    }

    let groqError: unknown = null;
    if (groqKey) {
      try {
        const normalizedFile = new File([buffer], filename, { type: mime });
        const groq = new Groq({
          apiKey: groqKey,
          timeout: 26_000,
          maxRetries: 0,
        });

        const transcription = await groq.audio.transcriptions.create({
          file: normalizedFile,
          model: "whisper-large-v3-turbo",
          temperature: 0,
          response_format: "verbose_json",
          timestamp_granularities: ["word", "segment"],
          ...(languageCode ? { language: languageCode } : {}),
        });

        const verboseResult = transcription as unknown as WhisperVerbosePayload;
        const text = (verboseResult.text ?? "").trim();
        if (!text) {
          return NextResponse.json(
            { erro: "Não foi possível detectar fala clara no áudio." },
            { status: 422 }
          );
        }

        const { words, duration } = extractWordsFromWhisperPayload(
          verboseResult,
          fallbackDuration
        );
        return NextResponse.json({
          text,
          words,
          srtText: wordsToSrt(words),
          duration,
          language: verboseResult.language ?? languageCode ?? null,
          provider: "groq-whisper",
          usedOwnKey: userAudioProvider?.provider === "groq",
        });
      } catch (err) {
        groqError = err;
        // If user explicitly provided their own Groq key or no Gemini fallback exists, rethrow
        if (
          userAudioProvider?.provider === "groq" ||
          !hasGeminiKey ||
          bytes.length > MAX_GEMINI_INLINE_BYTES
        ) {
          throw err;
        }
      }
    }

    const remainingMs = deadlineAt - Date.now();
    if (!hasGeminiKey || remainingMs < 5_000) {
      if (groqError) throw groqError;
      throw new Error("O servidor de transcrição demorou além do tempo esperado.");
    }

    if (bytes.length > MAX_GEMINI_INLINE_BYTES) {
      return NextResponse.json(
        {
          erro: "O arquivo de áudio é muito pesado para transcrição direta. Comprima em MP3/M4A ou envie junto com o .srt.",
        },
        { status: 413 }
      );
    }

    // Fallback: Gemini transcription model
    const usingUserGemini = Boolean(userGemini?.apiKey?.trim());
    const ai = usingUserGemini
      ? createGeminiBetaClientWithKey(userGemini!.apiKey)
      : getGeminiBetaClient();
    const geminiModel =
      userGemini?.transcribeModel?.trim() || "gemini-3.5-transcribe";

    const base64Audio = Buffer.from(bytes).toString("base64");
    const response = await ai.models.generateContent({
      model: geminiModel,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: mime,
                data: base64Audio,
              },
            },
            {
              text: "Transcreva exatamente o áudio falado, mantendo pontuação natural (pontos finais, vírgulas, interrogações). Responda apenas com a transcrição limpa.",
            },
          ],
        },
      ],
      config: {
        abortSignal: AbortSignal.timeout(Math.min(30_000, remainingMs)),
      },
    });

    const text = (response.text ?? "").trim();
    if (!text) {
      return NextResponse.json(
        { erro: "Não foi possível detectar fala clara no áudio." },
        { status: 422 }
      );
    }

    const safeDuration =
      fallbackDuration ??
      Math.max(4, Math.round((text.split(/\s+/).length / 2.3) * 10) / 10);
    const words = estimateWordTimestampsFromText(text, safeDuration);

    return NextResponse.json({
      text,
      words,
      srtText: wordsToSrt(words),
      duration: safeDuration,
      language: languageCode ?? null,
      provider: "gemini-transcribe",
      usedOwnKey: Boolean(userGemini?.apiKey?.trim()),
    });
  } catch (e) {
    const isTimeout = isProviderTimeoutError(e);
    return NextResponse.json(
      {
        erro: isTimeout
          ? "A transcrição do áudio demorou além do limite. Tente novamente com um áudio menor ou envie o .srt junto."
          : e instanceof Error
          ? e.message
          : "Erro ao gerar legendas e tempos das palavras.",
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
