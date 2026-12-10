import { NextRequest, NextResponse } from "next/server";
import { isProviderTimeoutError } from "@/lib/ai-providers";
import { reviewDictatedText } from "@/lib/audio-studio/text-reviewer";
import {
  AudioTranscriptionError,
  transcribeAudioStudioDictation,
} from "@/lib/audio-studio/transcription";
import {
  pickUserTextProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

const MAX_DICTATION_BYTES = 23 * 1024 * 1024;

function isBlobLike(value: unknown): value is Blob {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).size === "number"
  );
}

function normalizeAudioExtension(mimeType: string): {
  ext: string;
  cleanMime: string;
} {
  const baseMime = mimeType.split(";")[0].trim().toLowerCase();
  if (baseMime.includes("webm")) return { ext: "webm", cleanMime: "audio/webm" };
  if (baseMime.includes("mp4") || baseMime.includes("m4a")) {
    return { ext: "mp4", cleanMime: "audio/mp4" };
  }
  if (baseMime.includes("ogg")) return { ext: "ogg", cleanMime: "audio/ogg" };
  if (baseMime.includes("wav")) return { ext: "wav", cleanMime: "audio/wav" };
  if (baseMime.includes("mpeg") || baseMime.includes("mp3")) {
    return { ext: "mp3", cleanMime: "audio/mpeg" };
  }
  return { ext: "webm", cleanMime: "audio/webm" };
}

export async function POST(req: NextRequest) {
  try {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch (err) {
      const msg = `Falha ao ler gravação enviada ao servidor: ${
        err instanceof Error ? err.message : String(err)
      }`;
      return NextResponse.json(
        { erro: msg, error: msg, stage: "request_parse" },
        { status: 400 }
      );
    }

    const audioFile = formData.get("audio");
    const langField = formData.get("language");

    if (!isBlobLike(audioFile)) {
      const msg = 'Gravação de áudio obrigatória no campo "audio".';
      return NextResponse.json(
        { erro: msg, error: msg, stage: "validation" },
        { status: 400 }
      );
    }
    if (audioFile.size === 0) {
      const msg = "A gravação de áudio está vazia.";
      return NextResponse.json(
        { erro: msg, error: msg, stage: "validation" },
        { status: 400 }
      );
    }
    if (audioFile.size > MAX_DICTATION_BYTES) {
      const msg = "A gravação excede o limite máximo de 23 MB.";
      return NextResponse.json(
        { erro: msg, error: msg, stage: "validation" },
        { status: 413 }
      );
    }

    const language =
      typeof langField === "string" && langField.trim() ? langField.trim() : "pt";
    const { ext, cleanMime } = normalizeAudioExtension(
      audioFile.type || "audio/webm"
    );
    const buffer = Buffer.from(await audioFile.arrayBuffer());

    const runtimeKeys = await resolveUserRuntimeKeysForRequest();
    const userTextProvider = pickUserTextProvider(runtimeKeys);

    // Passo 1: Transcrição do áudio falado
    const rawText = await transcribeAudioStudioDictation({
      audioBuffer: buffer,
      mimeType: cleanMime,
      filename: `dictation.${ext}`,
      language,
      runtimeKeys,
    });

    // Passo 2: Revisão gramatical e pontuação preservando exatamente as palavras do utilizador
    const reviewedText = await reviewDictatedText(
      rawText,
      language,
      userTextProvider
    );

    return NextResponse.json({
      rawText,
      reviewedText,
    });
  } catch (error) {
    const isTimeout = isProviderTimeoutError(error);
    const status = isTimeout
      ? 504
      : error instanceof AudioTranscriptionError &&
        error.statusCode >= 400 &&
        error.statusCode <= 599
      ? error.statusCode
      : 500;
    const message = isTimeout
      ? "O processamento do ditado demorou além do limite. Tente uma gravação mais curta."
      : error instanceof Error
      ? error.message
      : "Erro inesperado ao transcrever e revisar o ditado.";

    return NextResponse.json(
      {
        erro: message,
        error: message,
        stage:
          error instanceof AudioTranscriptionError ? error.stage : "dictation",
      },
      { status }
    );
  }
}
