import { NextResponse } from "next/server";
import { Groq } from "groq-sdk";
import {
  createGeminiBetaClientWithKey,
  formatGeminiError,
  getGeminiBetaClient,
} from "@/lib/ai-providers";
import {
  pickUserAudioProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 24 * 1024 * 1024; // 24 MB (Groq Whisper limit is 25 MB)
const MAX_GEMINI_INLINE_BYTES = 14 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  "flac",
  "mp3",
  "mp4",
  "mpeg",
  "mpga",
  "m4a",
  "ogg",
  "wav",
  "webm",
]);

function mapLanguageCode(idioma?: string | null): string | undefined {
  if (!idioma) return undefined;
  const lower = idioma.toLowerCase();
  if (lower.includes("portugu")) return "pt";
  if (lower.includes("english") || lower === "en") return "en";
  if (lower.includes("espa") || lower === "es") return "es";
  if (lower.includes("fran") || lower === "fr") return "fr";
  return undefined;
}

function resolveAudioFilename(originalName: string, mimeType: string): {
  filename: string;
  mime: string;
} {
  const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
  const extFromName = originalName.split(".").pop()?.toLowerCase() ?? "";

  if (ALLOWED_EXTENSIONS.has(extFromName)) {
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

async function transcribeWithGemini(params: {
  buffer: ArrayBuffer;
  mimeType: string;
  languageCode?: string;
  userGeminiKey?: string;
  modelOverride?: string;
}): Promise<string> {
  if (params.buffer.byteLength > MAX_GEMINI_INLINE_BYTES) {
    throw new Error(
      "O áudio excede o limite de 14 MB suportado para transcrição direta via Gemini."
    );
  }

  const usingUserKey = Boolean(params.userGeminiKey?.trim());
  const ai = usingUserKey
    ? createGeminiBetaClientWithKey(params.userGeminiKey!)
    : getGeminiBetaClient();
  const modelName = params.modelOverride?.trim() || "gemini-3.5-transcribe";

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: Buffer.from(params.buffer).toString("base64"),
              },
            },
            {
              text: "Transcreva exatamente o áudio falado, mantendo pontuação natural. Responda apenas com a transcrição limpa.",
            },
          ],
        },
      ],
      config: {
        abortSignal: AbortSignal.timeout(35_000),
      },
    });
    return (response.text ?? "").trim();
  } catch (err) {
    throw formatGeminiError(err, usingUserKey);
  }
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
    const idioma = typeof idiomaRaw === "string" ? idiomaRaw : undefined;

    if (!(audioEntry instanceof File)) {
      return NextResponse.json(
        { erro: "Nenhum ficheiro de áudio válido foi enviado." },
        { status: 400 }
      );
    }

    if (audioEntry.size === 0) {
      return NextResponse.json(
        { erro: "A gravação está vazia. Tente gravar novamente." },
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
      ALLOWED_EXTENSIONS.has(rawExt);

    if (!isAudioType) {
      return NextResponse.json(
        {
          erro: "Formato de ficheiro não suportado. Use áudio (webm, m4a, mp3, wav, ogg).",
        },
        { status: 400 }
      );
    }

    const { filename, mime } = resolveAudioFilename(
      audioEntry.name || "narration.webm",
      audioEntry.type || "audio/webm"
    );
    const buffer = await audioEntry.arrayBuffer();
    const normalizedFile = new File([buffer], filename, { type: mime });
    const languageCode = mapLanguageCode(idioma);

    if (userAudioProvider?.provider === "gemini") {
      const text = await transcribeWithGemini({
        buffer,
        mimeType: mime,
        languageCode,
        userGeminiKey: userAudioProvider.apiKey,
        modelOverride: userAudioProvider.transcribeModel,
      });
      if (!text) {
        return NextResponse.json(
          {
            erro: "Não foi possível detectar fala clara no áudio. Tente aproximar-se do microfone.",
          },
          { status: 422 }
        );
      }
      return NextResponse.json({
        text,
        duration: null,
        language: languageCode ?? null,
        usedOwnKey: true,
      });
    }

    if (openAiKey) {
      const openAiModel =
        userAudioProvider?.provider === "openai" &&
        userAudioProvider.transcribeModel?.trim()
          ? userAudioProvider.transcribeModel.trim()
          : "gpt-transcribe";
      const supportsVerbose = openAiModel.toLowerCase() === "whisper-1";

      const openAiForm = new FormData();
      openAiForm.append("file", normalizedFile);
      openAiForm.append("model", openAiModel);
      openAiForm.append(
        "response_format",
        supportsVerbose ? "verbose_json" : "json"
      );
      if (languageCode) {
        openAiForm.append("language", languageCode);
      }

      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openAiKey}`,
        },
        body: openAiForm,
        signal: AbortSignal.timeout(45_000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(
          `OpenAI Audio (${openAiModel} · ${res.status}): ${
            errBody.slice(0, 220) || "verifique sua chave OpenAI nas Definições."
          }`
        );
      }

      const verboseResult = (await res.json()) as {
        text?: string;
        duration?: number;
        language?: string;
      };
      const text = (verboseResult.text ?? "").trim();
      if (!text) {
        return NextResponse.json(
          {
            erro: "Não foi possível detectar fala clara no áudio. Tente aproximar-se do microfone.",
          },
          { status: 422 }
        );
      }

      return NextResponse.json({
        text,
        duration: verboseResult.duration ?? null,
        language: verboseResult.language ?? languageCode ?? null,
        usedOwnKey: true,
      });
    }

    let groqError: unknown = null;
    if (groqKey) {
      try {
        const groq = new Groq({ apiKey: groqKey });
        const transcription = await groq.audio.transcriptions.create({
          file: normalizedFile,
          model: "whisper-large-v3-turbo",
          temperature: 0,
          response_format: "verbose_json",
          ...(languageCode ? { language: languageCode } : {}),
        });

        const text = (transcription.text ?? "").trim();
        if (!text) {
          return NextResponse.json(
            {
              erro: "Não foi possível detectar fala clara no áudio. Tente aproximar-se do microfone.",
            },
            { status: 422 }
          );
        }

        const verboseResult = transcription as unknown as {
          text: string;
          duration?: number;
          language?: string;
        };

        return NextResponse.json({
          text,
          duration: verboseResult.duration ?? null,
          language: verboseResult.language ?? languageCode ?? null,
          usedOwnKey: userAudioProvider?.provider === "groq",
        });
      } catch (err) {
        groqError = err;
        if (userAudioProvider?.provider === "groq" || !hasGeminiKey) {
          throw err;
        }
      }
    }

    if (hasGeminiKey) {
      const text = await transcribeWithGemini({
        buffer,
        mimeType: mime,
        languageCode,
        userGeminiKey: userGemini?.apiKey,
        modelOverride: userGemini?.transcribeModel,
      });
      if (!text) {
        return NextResponse.json(
          {
            erro: "Não foi possível detectar fala clara no áudio. Tente aproximar-se do microfone.",
          },
          { status: 422 }
        );
      }
      return NextResponse.json({
        text,
        duration: null,
        language: languageCode ?? null,
        usedOwnKey: Boolean(userGemini?.apiKey?.trim()),
      });
    }

    throw groqError instanceof Error
      ? groqError
      : new Error("Erro ao transcrever narração.");
  } catch (e) {
    return NextResponse.json(
      {
        erro:
          e instanceof Error
            ? e.message
            : "Erro ao transcrever narração com Whisper.",
      },
      { status: 500 }
    );
  }
}
