import { NextRequest, NextResponse } from "next/server";
import { isProviderTimeoutError } from "@/lib/ai-providers";
import { generateAudioSrt } from "@/lib/audio-studio/subtitle-generator";
import {
  AudioTranscriptionError,
  MAX_AUDIO_STUDIO_UPLOAD_BYTES,
  transcribeAudioStudioWav,
} from "@/lib/audio-studio/transcription";
import { resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";

export const maxDuration = 60;

function isBlobLike(value: unknown): value is Blob {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).size === "number"
  );
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let wavBuffer: Buffer;
    let language = "pt";

    if (contentType.includes("multipart/form-data")) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch (err) {
        const msg = `Falha ao ler envio multipart/form-data: ${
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
        const msg = 'Arquivo de áudio WAV obrigatório no campo "audio".';
        return NextResponse.json(
          { erro: msg, error: msg, stage: "validation" },
          { status: 400 }
        );
      }
      if (audioFile.size === 0) {
        const msg = "O arquivo de áudio enviado está vazio.";
        return NextResponse.json(
          { erro: msg, error: msg, stage: "validation" },
          { status: 400 }
        );
      }
      if (audioFile.size > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
        const msg = "O arquivo de áudio excede o limite máximo de 100 MB.";
        return NextResponse.json(
          { erro: msg, error: msg, stage: "validation" },
          { status: 413 }
        );
      }

      if (typeof langField === "string" && langField.trim()) {
        language = langField.trim();
      }
      wavBuffer = Buffer.from(await audioFile.arrayBuffer());
    } else {
      const body = await req.json().catch(() => null);
      if (
        !body ||
        typeof body !== "object" ||
        typeof (body as { audioBase64?: unknown }).audioBase64 !== "string"
      ) {
        const msg =
          'Envie o áudio via multipart/form-data ("audio") ou JSON ("audioBase64").';
        return NextResponse.json(
          { erro: msg, error: msg, stage: "request_parse" },
          { status: 400 }
        );
      }

      const { audioBase64, language: rawLang } = body as {
        audioBase64: string;
        language?: unknown;
      };
      if (typeof rawLang === "string" && rawLang.trim()) {
        language = rawLang.trim();
      }
      wavBuffer = Buffer.from(audioBase64, "base64");
      if (wavBuffer.length > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
        const msg = "O arquivo de áudio excede o limite máximo de 100 MB.";
        return NextResponse.json(
          { erro: msg, error: msg, stage: "validation" },
          { status: 413 }
        );
      }
    }

    const runtimeKeys = await resolveUserRuntimeKeysForRequest();
    const transcription = await transcribeAudioStudioWav({
      wavBuffer,
      language,
      runtimeKeys,
    });

    const srt = generateAudioSrt(
      transcription.segments,
      transcription.words,
      "word"
    );
    const srtSegments = generateAudioSrt(
      transcription.segments,
      transcription.words,
      "segment"
    );

    return NextResponse.json({
      text: transcription.text,
      language: transcription.language,
      duration: transcription.duration,
      segments: transcription.segments,
      words: transcription.words,
      provider: transcription.provider,
      srt,
      srtSegments,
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
      ? "A transcrição do áudio demorou além do limite. Tente novamente em instantes."
      : error instanceof Error
      ? error.message
      : "Erro inesperado ao transcrever o áudio.";

    return NextResponse.json(
      {
        erro: message,
        error: message,
        stage:
          error instanceof AudioTranscriptionError
            ? error.stage
            : "transcription",
      },
      { status }
    );
  }
}
