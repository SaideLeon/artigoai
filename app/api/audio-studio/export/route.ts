import { NextRequest, NextResponse } from "next/server";
import { MAX_AUDIO_STUDIO_UPLOAD_BYTES } from "@/lib/audio-studio/transcription";
import { createAudioProjectZipBytes } from "@/lib/audio-studio/wav-utils";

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
    let wavBytes: Uint8Array;
    let srt = "";
    let title = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const audioFile = formData.get("audio");
      const srtField = formData.get("srt");
      const titleField = formData.get("title");

      if (!isBlobLike(audioFile)) {
        const msg = "Arquivo de áudio obrigatório para exportação.";
        return NextResponse.json({ erro: msg, error: msg }, { status: 400 });
      }
      if (audioFile.size > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
        const msg =
          "O arquivo de áudio excede o limite de exportação de 100 MB.";
        return NextResponse.json({ erro: msg, error: msg }, { status: 413 });
      }
      if (typeof srtField !== "string" || !srtField.trim()) {
        const msg =
          "O conteúdo das legendas SRT é obrigatório para exportação.";
        return NextResponse.json({ erro: msg, error: msg }, { status: 400 });
      }

      wavBytes = new Uint8Array(await audioFile.arrayBuffer());
      srt = srtField;
      if (typeof titleField === "string") {
        title = titleField;
      }
    } else {
      const body = await req.json().catch(() => null);
      if (
        !body ||
        typeof body !== "object" ||
        typeof (body as { audioBase64?: unknown }).audioBase64 !== "string" ||
        typeof (body as { srt?: unknown }).srt !== "string"
      ) {
        const msg = "Dados inválidos para exportação do projeto ZIP.";
        return NextResponse.json({ erro: msg, error: msg }, { status: 400 });
      }

      const raw = Buffer.from(
        (body as { audioBase64: string }).audioBase64,
        "base64"
      );
      if (raw.length > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
        const msg =
          "O arquivo de áudio excede o limite de exportação de 100 MB.";
        return NextResponse.json({ erro: msg, error: msg }, { status: 413 });
      }

      wavBytes = new Uint8Array(raw);
      srt = (body as { srt: string }).srt;
      if (typeof (body as { title?: unknown }).title === "string") {
        title = (body as { title: string }).title;
      }
    }

    const { zipBytes, filename } = createAudioProjectZipBytes(
      wavBytes,
      srt,
      title
    );

    const zipBuffer = new ArrayBuffer(zipBytes.byteLength);
    new Uint8Array(zipBuffer).set(zipBytes);

    return new NextResponse(zipBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Erro inesperado ao gerar o arquivo ZIP.";
    return NextResponse.json({ erro: message, error: message }, { status: 400 });
  }
}
