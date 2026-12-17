import Groq, { toFile } from "groq-sdk";
import {
  SUPPORTED_AUDIO_LANGUAGES,
  type AudioTranscriptionResult,
  type AudioTranscriptionSegment,
  type AudioTranscriptionWord,
} from "@/lib/audio-studio/options";
import {
  type UserRuntimeApiKeys,
} from "@/lib/user-api-keys";

const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";
const MAX_CHUNK_BYTES = 23 * 1024 * 1024;
export const MAX_AUDIO_STUDIO_UPLOAD_BYTES = 100 * 1024 * 1024;

interface WhisperVerboseResponse {
  text: string;
  language?: string;
  duration?: number;
  segments?: Array<{ id?: number; start: number; end: number; text: string }>;
  words?: Array<{ word: string; start: number; end: number }>;
}

interface WavMetadata {
  byteRate: number;
  blockAlign: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

export class AudioTranscriptionError extends Error {
  readonly statusCode: number;
  readonly stage: string;

  constructor(
    message: string,
    options: { statusCode?: number; stage?: string; cause?: unknown } = {}
  ) {
    super(message);
    this.name = "AudioTranscriptionError";
    this.statusCode = options.statusCode ?? 500;
    this.stage = options.stage ?? "transcription";
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

function getGroqApiKey(runtimeKeys: UserRuntimeApiKeys | null): string {
  return (
    runtimeKeys?.activeProviders.groq?.apiKey?.trim() ||
    process.env.GROQ_API_KEY?.trim() ||
    ""
  );
}

function requireGroqApiKey(runtimeKeys: UserRuntimeApiKeys | null): string {
  const key = getGroqApiKey(runtimeKeys);
  if (!key) {
    throw new AudioTranscriptionError(
      "A transcrição requer uma chave Groq válida. Configure a sua chave Groq nas Definições ou contacte o suporte.",
      { statusCode: 503, stage: "groq_config" }
    );
  }
  return key;
}

function parseWavMetadata(wavBuffer: Buffer): WavMetadata {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString("ascii", 0, 4) !== "RIFF" ||
    wavBuffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("Formato inválido: o arquivo enviado não é um WAV válido.");
  }

  let offset = 12;
  let channels = 1;
  let sampleRate = 24000;
  let byteRate = 48000;
  let blockAlign = 2;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataSize = wavBuffer.length - 44;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 24 <= wavBuffer.length) {
      channels = wavBuffer.readUInt16LE(offset + 10);
      sampleRate = wavBuffer.readUInt32LE(offset + 12);
      byteRate = wavBuffer.readUInt32LE(offset + 16);
      blockAlign = wavBuffer.readUInt16LE(offset + 20);
      bitsPerSample = wavBuffer.readUInt16LE(offset + 22);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, wavBuffer.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0 || blockAlign <= 0 || dataSize < 0) {
    throw new Error("O cabeçalho WAV contém parâmetros inválidos.");
  }

  return {
    byteRate,
    blockAlign,
    channels,
    sampleRate,
    bitsPerSample,
    dataOffset,
    dataSize,
  };
}

function buildWavChunk(pcmSlice: Buffer, meta: WavMetadata): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmSlice.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(meta.channels, 22);
  header.writeUInt32LE(meta.sampleRate, 24);
  header.writeUInt32LE(meta.byteRate, 28);
  header.writeUInt16LE(meta.blockAlign, 32);
  header.writeUInt16LE(meta.bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmSlice.length, 40);
  return Buffer.concat([header, pcmSlice]);
}

function splitWavIntoChunks(
  wavBuffer: Buffer
): Array<{ buffer: Buffer; offsetSeconds: number; durationSeconds: number }> {
  const meta = parseWavMetadata(wavBuffer);
  const totalDuration = meta.dataSize / meta.byteRate;

  if (wavBuffer.length <= MAX_CHUNK_BYTES) {
    return [{ buffer: wavBuffer, offsetSeconds: 0, durationSeconds: totalDuration }];
  }

  const maxPcmPerChunk =
    Math.floor((MAX_CHUNK_BYTES - 44) / meta.blockAlign) * meta.blockAlign;
  if (maxPcmPerChunk <= 0) {
    throw new Error("Não foi possível dividir o WAV em partes válidas.");
  }

  const chunks: Array<{
    buffer: Buffer;
    offsetSeconds: number;
    durationSeconds: number;
  }> = [];
  let cursor = 0;

  while (cursor < meta.dataSize) {
    const sliceLen = Math.min(maxPcmPerChunk, meta.dataSize - cursor);
    const pcmSlice = wavBuffer.subarray(
      meta.dataOffset + cursor,
      meta.dataOffset + cursor + sliceLen
    );
    chunks.push({
      buffer: buildWavChunk(pcmSlice, meta),
      offsetSeconds: cursor / meta.byteRate,
      durationSeconds: sliceLen / meta.byteRate,
    });
    cursor += sliceLen;
  }

  return chunks;
}

function normalizeTimestamp(value: number, maxDuration: number): number {
  return Number(Math.min(maxDuration, Math.max(0, value)).toFixed(3));
}

function addChunkTimestamps(
  response: WhisperVerboseResponse,
  offset: number,
  chunkDuration: number,
  segments: AudioTranscriptionSegment[],
  words: AudioTranscriptionWord[]
): void {
  for (const segment of response.segments ?? []) {
    const start = Number(segment.start);
    const end = Number(segment.end);
    const text = segment.text?.trim();
    if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const localStart = normalizeTimestamp(start, chunkDuration);
    const localEnd = normalizeTimestamp(end, chunkDuration);
    if (localEnd <= localStart) continue;
    segments.push({
      id: segments.length + 1,
      start: Number((offset + localStart).toFixed(3)),
      end: Number((offset + localEnd).toFixed(3)),
      text,
    });
  }

  for (const item of response.words ?? []) {
    const start = Number(item.start);
    const end = Number(item.end);
    const word = item.word?.trim();
    if (!word || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const localStart = normalizeTimestamp(start, chunkDuration);
    const localEnd = normalizeTimestamp(end, chunkDuration);
    if (localEnd <= localStart) continue;
    words.push({
      word,
      start: Number((offset + localStart).toFixed(3)),
      end: Number((offset + localEnd).toFixed(3)),
    });
  }
}

async function transcribeGroqChunk(params: {
  groq: Groq;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode: string;
}): Promise<WhisperVerboseResponse> {
  const file = await toFile(params.buffer, params.filename, { type: params.mimeType });
  return (await params.groq.audio.transcriptions.create({
    file,
    model: GROQ_WHISPER_MODEL,
    language: params.languageCode,
    response_format: "verbose_json",
    timestamp_granularities: ["word", "segment"],
    temperature: 0,
  })) as unknown as WhisperVerboseResponse;
}

function toTranscriptionError(error: unknown, stage = "groq_api"): AudioTranscriptionError {
  const message =
    error instanceof Error ? error.message : "Não foi possível concluir a transcrição com Groq Whisper.";
  const isTimeout =
    error instanceof Error &&
    (error.name.toLowerCase().includes("timeout") || error.message.toLowerCase().includes("timeout"));
  return new AudioTranscriptionError(
    isTimeout
      ? "O serviço de transcrição demorou além do esperado. Tente novamente."
      : "O Groq Whisper não conseguiu transcrever este áudio. Verifique a chave Groq e tente novamente.",
    { statusCode: isTimeout ? 504 : 502, stage, cause: error }
  );
}

export async function transcribeAudioStudioWav(params: {
  wavBuffer: Buffer;
  language: string;
  runtimeKeys: UserRuntimeApiKeys | null;
}): Promise<AudioTranscriptionResult> {
  const { wavBuffer, language, runtimeKeys } = params;
  if (!wavBuffer?.length) {
    throw new AudioTranscriptionError("O arquivo de áudio para transcrição está vazio.", {
      statusCode: 400,
      stage: "validation",
    });
  }
  if (wavBuffer.length > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
    throw new AudioTranscriptionError("O arquivo de áudio excede o limite máximo suportado de 100 MB.", {
      statusCode: 413,
      stage: "validation",
    });
  }

  const languageInfo = SUPPORTED_AUDIO_LANGUAGES.find((item) => item.code === language);
  if (!languageInfo) {
    throw new AudioTranscriptionError(`Idioma inválido para transcrição: "${language}".`, {
      statusCode: 400,
      stage: "validation",
    });
  }

  const groqKey = requireGroqApiKey(runtimeKeys);
  let chunks: ReturnType<typeof splitWavIntoChunks>;
  try {
    chunks = splitWavIntoChunks(wavBuffer);
  } catch (error) {
    throw new AudioTranscriptionError(
      error instanceof Error ? error.message : "Falha ao analisar o arquivo WAV.",
      { statusCode: 400, stage: "wav_parse", cause: error }
    );
  }

  const groq = new Groq({ apiKey: groqKey, timeout: 32_000, maxRetries: 1 });
  const textParts: string[] = [];
  const segments: AudioTranscriptionSegment[] = [];
  const words: AudioTranscriptionWord[] = [];

  try {
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      const response = await transcribeGroqChunk({
        groq,
        buffer: chunk.buffer,
        filename: `audio_part_${index + 1}.wav`,
        mimeType: "audio/wav",
        languageCode: languageInfo.code,
      });
      if (response.text?.trim()) textParts.push(response.text.trim());
      addChunkTimestamps(
        response,
        chunk.offsetSeconds,
        chunk.durationSeconds,
        segments,
        words
      );
    }
  } catch (error) {
    throw toTranscriptionError(error);
  }

  const text = textParts.join(" ").trim();
  if (!text) {
    throw new AudioTranscriptionError("Não foi possível reconhecer fala clara no áudio enviado.", {
      statusCode: 422,
      stage: "groq_empty",
    });
  }

  const wavDuration = parseWavMetadata(wavBuffer).dataSize / parseWavMetadata(wavBuffer).byteRate;
  return {
    text,
    language: languageInfo.code,
    duration: Number(wavDuration.toFixed(3)),
    segments,
    words,
    provider: "groq-whisper",
  };
}

export async function transcribeAudioStudioDictation(params: {
  audioBuffer: Buffer;
  mimeType: string;
  filename: string;
  language: string;
  runtimeKeys: UserRuntimeApiKeys | null;
}): Promise<string> {
  const { audioBuffer, mimeType, filename, language, runtimeKeys } = params;
  if (!audioBuffer?.length) {
    throw new AudioTranscriptionError("A gravação de áudio está vazia.", {
      statusCode: 400,
      stage: "validation",
    });
  }
  if (audioBuffer.length > MAX_CHUNK_BYTES) {
    throw new AudioTranscriptionError("A gravação excede o limite de 23 MB suportado pela transcrição.", {
      statusCode: 413,
      stage: "validation",
    });
  }

  const languageInfo = SUPPORTED_AUDIO_LANGUAGES.find((item) => item.code === language);
  if (!languageInfo) {
    throw new AudioTranscriptionError("Idioma inválido para transcrição do microfone.", {
      statusCode: 400,
      stage: "validation",
    });
  }

  const groq = new Groq({
    apiKey: requireGroqApiKey(runtimeKeys),
    timeout: 30_000,
    maxRetries: 1,
  });
  try {
    const response = await transcribeGroqChunk({
      groq,
      buffer: audioBuffer,
      filename,
      mimeType,
      languageCode: languageInfo.code,
    });
    const text = response.text?.trim() ?? "";
    if (!text) {
      throw new AudioTranscriptionError("Não foi possível reconhecer fala no áudio gravado.", {
        statusCode: 422,
        stage: "groq_empty",
      });
    }
    return text;
  } catch (error) {
    if (error instanceof AudioTranscriptionError) throw error;
    throw toTranscriptionError(error);
  }
}
