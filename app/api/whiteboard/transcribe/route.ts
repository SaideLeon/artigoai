import { NextResponse } from "next/server";
import { Groq } from "groq-sdk";
import {
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";
import {
  clampWordsToDuration,
  getWavDurationSeconds,
  WHITEBOARD_AUDIO_EXTENSIONS,
  wordsToSrt,
  type WhiteboardWord,
} from "@/lib/whiteboard/srt";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";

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
  if (cleanMime.includes("ogg")) return { filename: "narration.ogg", mime: "audio/ogg" };
  if (cleanMime.includes("wav")) return { filename: "narration.wav", mime: "audio/wav" };
  if (cleanMime.includes("flac")) return { filename: "narration.flac", mime: "audio/flac" };
  return { filename: "narration.webm", mime: "audio/webm" };
}

type GroqVerbosePayload = {
  text?: string;
  duration?: number;
  language?: string;
  words?: Array<{ word?: string; start?: number; end?: number }>;
};

function extractNativeWords(
  payload: GroqVerbosePayload,
  durationLimit: number | null
): WhiteboardWord[] {
  if (!Array.isArray(payload.words)) return [];

  const validWords: WhiteboardWord[] = payload.words
    .filter((item) => {
      const start = Number(item?.start);
      const end = Number(item?.end);
      return (
        typeof item?.word === "string" &&
        item.word.trim().length > 0 &&
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        start >= 0 &&
        end > start
      );
    })
    .map((item) => ({
      w: item.word!.trim(),
      ini: Number(item.start),
      fim: Number(item.end),
    }));

  if (!durationLimit || durationLimit <= 0) return validWords;
  return clampWordsToDuration(validWords, durationLimit);
}

export async function POST(req: Request) {
  try {
    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const groqKey =
      userRuntime?.activeProviders.groq?.apiKey?.trim() ||
      process.env.GROQ_API_KEY?.trim() ||
      "";

    if (!groqKey) {
      return NextResponse.json(
        {
          erro: "A transcrição requer uma chave Groq válida. Configure a sua chave Groq nas Definições ou contacte o suporte.",
        },
        { status: 503 }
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
      return NextResponse.json({ erro: "O áudio enviado está vazio." }, { status: 400 });
    }
    if (audioEntry.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ erro: "O áudio excede o limite de 24 MB." }, { status: 413 });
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
        { erro: "Formato de áudio não suportado. Use wav, mp3, m4a, ogg, opus, flac ou webm." },
        { status: 400 }
      );
    }

    const { filename, mime } = resolveAudioFilename(
      audioEntry.name || "narration.webm",
      audioEntry.type || "audio/webm"
    );
    const buffer = Buffer.from(await audioEntry.arrayBuffer());
    const wavDuration = getWavDurationSeconds(new Uint8Array(buffer));
    const durationHintSafe =
      durationHint !== null && durationHint > 0 ? durationHint : null;
    const durationLimit = wavDuration ?? durationHintSafe;
    const languageCode = mapLanguageCode(idioma);

    const groq = new Groq({
      apiKey: groqKey,
      timeout: 42_000,
      maxRetries: 0,
    });
    const normalizedFile = new File([new Uint8Array(buffer)], filename, { type: mime });
    const transcription = await groq.audio.transcriptions.create({
      file: normalizedFile,
      model: GROQ_WHISPER_MODEL,
      temperature: 0,
      response_format: "verbose_json",
      timestamp_granularities: ["word", "segment"],
      ...(languageCode ? { language: languageCode } : {}),
    });

    const payload = transcription as unknown as GroqVerbosePayload;
    const text = (payload.text ?? "").trim();
    if (!text) {
      return NextResponse.json(
        { erro: "Não foi possível detectar fala clara no áudio." },
        { status: 422 }
      );
    }

    const words = extractNativeWords(payload, durationLimit);
    if (words.length === 0) {
      return NextResponse.json(
        { erro: "O Groq Whisper transcreveu o áudio, mas não devolveu timestamps por palavra. Não serão criados tempos estimados; tente novamente ou utilize outro ficheiro de áudio." },
        { status: 422 }
      );
    }
    const lastWordEnd = words[words.length - 1].fim;
    const duration =
      typeof payload.duration === "number" && Number.isFinite(payload.duration) && payload.duration > 0
        ? payload.duration
        : durationLimit ?? lastWordEnd ?? 0;

    return NextResponse.json({
      text,
      words,
      srtText: wordsToSrt(words),
      duration,
      language: payload.language ?? languageCode ?? null,
      provider: "groq-whisper",
      usedOwnKey: Boolean(userRuntime?.activeProviders.groq?.apiKey?.trim()),
      timestampsAvailable: words.length > 0,
    });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    const errorMessage = error instanceof Error ? error.message : "Unknown transcription error";
    console.error("[Whiteboard transcription] Groq Whisper request failed", {
      errorName,
      errorMessage,
    });
    const isTimeout =
      errorName.toLowerCase().includes("timeout") ||
      errorMessage.toLowerCase().includes("timeout");
    return NextResponse.json(
      {
        erro: isTimeout
          ? "A transcrição do áudio demorou além do limite. Tente novamente com um áudio menor."
          : "O Groq Whisper não conseguiu transcrever este áudio. Verifique a chave Groq e tente novamente.",
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}
