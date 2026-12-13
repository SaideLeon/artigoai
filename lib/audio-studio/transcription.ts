import Groq, { toFile } from "groq-sdk";
import {
  createGeminiBetaClientWithKey,
  formatGeminiError,
  getGeminiBetaClient,
  isProviderTimeoutError,
} from "@/lib/ai-providers";
import {
  SUPPORTED_AUDIO_LANGUAGES,
  type AudioTranscriptionResult,
  type AudioTranscriptionSegment,
  type AudioTranscriptionWord,
} from "@/lib/audio-studio/options";
import { getAudioStudioWavDurationSeconds } from "@/lib/audio-studio/google-tts";
import {
  pickUserAudioProvider,
  type UserRuntimeApiKeys,
} from "@/lib/user-api-keys";

const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";
const MAX_CHUNK_BYTES = 23 * 1024 * 1024;
const MAX_GEMINI_INLINE_BYTES = 14 * 1024 * 1024;
export const MAX_AUDIO_STUDIO_UPLOAD_BYTES = 100 * 1024 * 1024;

interface WhisperVerboseResponse {
  text: string;
  language?: string;
  duration?: number;
  segments?: Array<{
    id?: number;
    start: number;
    end: number;
    text: string;
  }>;
  words?: Array<{
    word: string;
    start: number;
    end: number;
  }>;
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
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

function parseWavMetadata(wavBuffer: Buffer): WavMetadata {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString("ascii", 0, 4) !== "RIFF" ||
    wavBuffer.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error(
      "Formato inválido: o arquivo enviado não é um WAV válido."
    );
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

  return {
    byteRate: byteRate || sampleRate * channels * (bitsPerSample / 8),
    blockAlign: blockAlign || Math.max(1, channels * (bitsPerSample / 8)),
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

  if (wavBuffer.length <= MAX_CHUNK_BYTES) {
    const durationSeconds = meta.byteRate > 0 ? meta.dataSize / meta.byteRate : 0;
    return [{ buffer: wavBuffer, offsetSeconds: 0, durationSeconds }];
  }

  const maxPcmPerChunk =
    Math.floor((MAX_CHUNK_BYTES - 44) / meta.blockAlign) * meta.blockAlign;
  const chunks: Array<{
    buffer: Buffer;
    offsetSeconds: number;
    durationSeconds: number;
  }> = [];

  let cursor = 0;
  let elapsedSeconds = 0;

  while (cursor < meta.dataSize) {
    const remaining = meta.dataSize - cursor;
    const sliceLen = Math.min(maxPcmPerChunk, remaining);
    const startByte = meta.dataOffset + cursor;
    const pcmSlice = wavBuffer.subarray(startByte, startByte + sliceLen);
    const chunkDuration = meta.byteRate > 0 ? sliceLen / meta.byteRate : 0;

    chunks.push({
      buffer: buildWavChunk(pcmSlice, meta),
      offsetSeconds: elapsedSeconds,
      durationSeconds: chunkDuration,
    });

    cursor += sliceLen;
    elapsedSeconds += chunkDuration;
  }

  return chunks;
}

function estimateWordsAndSegmentsFromText(
  text: string,
  durationSeconds: number
): {
  words: AudioTranscriptionWord[];
  segments: AudioTranscriptionSegment[];
} {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { words: [], segments: [] };
  }

  const safeDuration = Math.max(
    1,
    durationSeconds > 0 ? durationSeconds : tokens.length * 0.42
  );
  const weights = tokens.map((w) => {
    let wt = Math.max(2, w.replace(/[.,!?;:…]+$/, "").length);
    if (/[.!?…]$/.test(w)) wt += 4;
    else if (/[,;:]$/.test(w)) wt += 2;
    return wt;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const words: AudioTranscriptionWord[] = [];
  let cursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    const span = (weights[i] / totalWeight) * safeDuration;
    const start = Number(cursor.toFixed(3));
    const end = Number(Math.max(start + 0.08, cursor + span).toFixed(3));
    words.push({ word: tokens[i], start, end });
    cursor = end;
  }

  const segments: AudioTranscriptionSegment[] = [];
  let current: AudioTranscriptionWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    current.push(w);
    if (
      /[.!?…]$/.test(w.word) ||
      current.length >= 12 ||
      i === words.length - 1
    ) {
      segments.push({
        id: segments.length + 1,
        start: current[0].start,
        end: current[current.length - 1].end,
        text: current.map((c) => c.word).join(" "),
      });
      current = [];
    }
  }

  return { words, segments };
}

async function transcribeWithOpenAiWhisper(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  languageCode: string;
  apiKey: string;
  model?: string;
}): Promise<WhisperVerboseResponse> {
  const modelName = params.model?.trim() || "gpt-transcribe";
  const supportsVerbose = modelName.toLowerCase() === "whisper-1";

  const sendRequest = async (useVerbose: boolean) => {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(params.buffer)], {
      type: params.mimeType,
    });
    form.append("file", blob, params.filename);
    form.append("model", modelName);
    form.append("response_format", useVerbose ? "verbose_json" : "json");
    if (useVerbose) {
      form.append("timestamp_granularities[]", "word");
      form.append("timestamp_granularities[]", "segment");
    }
    form.append("language", params.languageCode);

    return fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: form,
      signal: AbortSignal.timeout(38_000),
    });
  };

  let res = await sendRequest(supportsVerbose);
  if (!res.ok && supportsVerbose && res.status === 400) {
    res = await sendRequest(false);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new AudioTranscriptionError(
      `OpenAI Audio (${modelName} · ${res.status}): ${
        errText.slice(0, 220) || "verifique a sua chave OpenAI nas Definições."
      }`,
      { statusCode: res.status, stage: "openai_api" }
    );
  }

  return (await res.json()) as WhisperVerboseResponse;
}

async function transcribeWithGeminiFallback(params: {
  buffer: Buffer;
  mimeType: string;
  languageCode: string;
  durationHint: number;
  userGeminiKey?: string;
  modelOverride?: string;
}): Promise<AudioTranscriptionResult> {
  if (params.buffer.length > MAX_GEMINI_INLINE_BYTES) {
    throw new AudioTranscriptionError(
      "O arquivo de áudio é muito grande para transcrição direta via Gemini. Envie em partes menores ou configure uma chave Groq/OpenAI.",
      { statusCode: 413, stage: "validation" }
    );
  }

  const usingUserKey = Boolean(params.userGeminiKey?.trim());
  const ai = usingUserKey
    ? createGeminiBetaClientWithKey(params.userGeminiKey!)
    : getGeminiBetaClient();
  const modelName = params.modelOverride?.trim() || "gemini-3.5-transcribe";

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
                mimeType: params.mimeType,
                data: params.buffer.toString("base64"),
              },
            },
            {
              text: "Transcribe the spoken audio accurately, keeping natural punctuation. Output only the clean transcription text.",
            },
          ],
        },
      ],
      config: {
        abortSignal: AbortSignal.timeout(30_000),
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err, usingUserKey);
    throw new AudioTranscriptionError(formatted.message, {
      statusCode: isProviderTimeoutError(err) ? 504 : 502,
      stage: "gemini_api",
      cause: err,
    });
  }

  const text = (response.text ?? "").trim();
  if (!text) {
    throw new AudioTranscriptionError(
      "Não foi possível reconhecer fala clara no áudio enviado.",
      { statusCode: 422, stage: "gemini_empty" }
    );
  }

  const estDuration =
    params.durationHint > 0
      ? params.durationHint
      : Math.max(2, Number(((text.split(/\s+/).length / 2.4)).toFixed(2)));
  const { words, segments } = estimateWordsAndSegmentsFromText(
    text,
    estDuration
  );

  return {
    text,
    language: params.languageCode,
    duration: estDuration,
    segments,
    words,
    provider: "gemini-transcribe",
  };
}

export async function transcribeAudioStudioWav(params: {
  wavBuffer: Buffer;
  language: string;
  runtimeKeys: UserRuntimeApiKeys | null;
}): Promise<AudioTranscriptionResult> {
  const { wavBuffer, language, runtimeKeys } = params;

  if (!wavBuffer || wavBuffer.length === 0) {
    throw new AudioTranscriptionError(
      "O arquivo de áudio para transcrição está vazio.",
      { statusCode: 400, stage: "validation" }
    );
  }
  if (wavBuffer.length > MAX_AUDIO_STUDIO_UPLOAD_BYTES) {
    throw new AudioTranscriptionError(
      "O arquivo de áudio excede o limite máximo suportado de 100 MB.",
      { statusCode: 413, stage: "validation" }
    );
  }

  const languageInfo = SUPPORTED_AUDIO_LANGUAGES.find(
    (l) => l.code === language
  );
  if (!languageInfo) {
    throw new AudioTranscriptionError(
      `Idioma inválido para transcrição: "${language}".`,
      { statusCode: 400, stage: "validation" }
    );
  }

  const audioPref = runtimeKeys?.preferences.preferredAudioProvider ?? "auto";
  const forceSystemAudio = audioPref === "system";
  const userAudioProvider = pickUserAudioProvider(runtimeKeys);
  const userGeminiCred = forceSystemAudio
    ? undefined
    : runtimeKeys?.activeProviders.gemini;
  const userGeminiKey = userGeminiCred?.apiKey?.trim();
  const userGeminiTranscribeModel = userGeminiCred?.transcribeModel?.trim();
  const groqKey =
    userAudioProvider?.provider === "groq"
      ? userAudioProvider.apiKey.trim()
      : process.env.GROQ_API_KEY?.trim() || "";
  const openAiKey =
    userAudioProvider?.provider === "openai"
      ? userAudioProvider.apiKey.trim()
      : "";
  const hasGeminiKey = Boolean(userGeminiKey || process.env.GEMINI_API_KEY?.trim());

  if (userAudioProvider?.provider === "gemini") {
    const durationHint = getAudioStudioWavDurationSeconds(wavBuffer);
    return transcribeWithGeminiFallback({
      buffer: wavBuffer,
      mimeType: "audio/wav",
      languageCode: languageInfo.code,
      durationHint,
      userGeminiKey: userAudioProvider.apiKey,
      modelOverride: userAudioProvider.transcribeModel,
    });
  }

  let chunks: Array<{
    buffer: Buffer;
    offsetSeconds: number;
    durationSeconds: number;
  }>;
  try {
    chunks = splitWavIntoChunks(wavBuffer);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Falha ao analisar cabeçalho WAV.";
    throw new AudioTranscriptionError(msg, {
      statusCode: 400,
      stage: "wav_parse",
      cause: err,
    });
  }

  if (openAiKey) {
    const openAiTranscribeModel =
      userAudioProvider?.provider === "openai"
        ? userAudioProvider.transcribeModel?.trim()
        : undefined;
    const combinedTextParts: string[] = [];
    const combinedSegments: AudioTranscriptionSegment[] = [];
    const combinedWords: AudioTranscriptionWord[] = [];
    let totalDuration = 0;
    let detectedLanguage = languageInfo.code;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const rawResponse = await transcribeWithOpenAiWhisper({
        buffer: chunk.buffer,
        filename: `audio_part_${i + 1}.wav`,
        mimeType: "audio/wav",
        languageCode: languageInfo.code,
        apiKey: openAiKey,
        model: openAiTranscribeModel,
      });

      if (rawResponse.language) detectedLanguage = rawResponse.language;
      const chunkText = rawResponse.text?.trim() || "";
      if (chunkText) {
        combinedTextParts.push(chunkText);
      }

      const offset = chunk.offsetSeconds;
      const chunkDuration = rawResponse.duration ?? chunk.durationSeconds;
      const hasNativeSegments =
        Array.isArray(rawResponse.segments) && rawResponse.segments.length > 0;
      const hasNativeWords =
        Array.isArray(rawResponse.words) && rawResponse.words.length > 0;

      if (hasNativeSegments || hasNativeWords) {
        for (const seg of rawResponse.segments ?? []) {
          const cleaned = seg.text?.trim();
          if (!cleaned) continue;
          combinedSegments.push({
            id: combinedSegments.length + 1,
            start: Number((seg.start + offset).toFixed(3)),
            end: Number((seg.end + offset).toFixed(3)),
            text: cleaned,
          });
        }
        for (const w of rawResponse.words ?? []) {
          if (!w.word) continue;
          combinedWords.push({
            word: w.word.trim(),
            start: Number((w.start + offset).toFixed(3)),
            end: Number((w.end + offset).toFixed(3)),
          });
        }
      } else if (chunkText) {
        const estimated = estimateWordsAndSegmentsFromText(
          chunkText,
          chunkDuration
        );
        for (const seg of estimated.segments) {
          combinedSegments.push({
            id: combinedSegments.length + 1,
            start: Number((seg.start + offset).toFixed(3)),
            end: Number((seg.end + offset).toFixed(3)),
            text: seg.text,
          });
        }
        for (const w of estimated.words) {
          combinedWords.push({
            word: w.word,
            start: Number((w.start + offset).toFixed(3)),
            end: Number((w.end + offset).toFixed(3)),
          });
        }
      }
      totalDuration += chunkDuration;
    }

    return {
      text: combinedTextParts.join(" ").trim(),
      language: detectedLanguage,
      duration: Number(totalDuration.toFixed(2)),
      segments: combinedSegments,
      words: combinedWords,
      provider: "openai-whisper",
    };
  }

  let groqError: unknown = null;
  if (groqKey) {
    try {
      const groq = new Groq({
        apiKey: groqKey,
        timeout: 32_000,
        maxRetries: 1,
      });

      const combinedTextParts: string[] = [];
      const combinedSegments: AudioTranscriptionSegment[] = [];
      const combinedWords: AudioTranscriptionWord[] = [];
      let totalDuration = 0;
      let detectedLanguage = languageInfo.code;

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const file = await toFile(chunk.buffer, `audio_part_${i + 1}.wav`, {
          type: "audio/wav",
        });

        const rawResponse = (await groq.audio.transcriptions.create({
          file,
          model: GROQ_WHISPER_MODEL,
          language: languageInfo.code,
          response_format: "verbose_json",
          timestamp_granularities: ["word", "segment"],
          temperature: 0,
        })) as unknown as WhisperVerboseResponse;

        if (rawResponse.language) detectedLanguage = rawResponse.language;
        if (rawResponse.text?.trim()) {
          combinedTextParts.push(rawResponse.text.trim());
        }

        const offset = chunk.offsetSeconds;
        for (const seg of rawResponse.segments ?? []) {
          const cleaned = seg.text?.trim();
          if (!cleaned) continue;
          combinedSegments.push({
            id: combinedSegments.length + 1,
            start: Number((seg.start + offset).toFixed(3)),
            end: Number((seg.end + offset).toFixed(3)),
            text: cleaned,
          });
        }
        for (const w of rawResponse.words ?? []) {
          if (!w.word) continue;
          combinedWords.push({
            word: w.word.trim(),
            start: Number((w.start + offset).toFixed(3)),
            end: Number((w.end + offset).toFixed(3)),
          });
        }
        totalDuration += rawResponse.duration ?? chunk.durationSeconds;
      }

      return {
        text: combinedTextParts.join(" ").trim(),
        language: detectedLanguage,
        duration: Number(totalDuration.toFixed(2)),
        segments: combinedSegments,
        words: combinedWords,
        provider: "groq-whisper",
      };
    } catch (err) {
      groqError = err;
      if (
        userAudioProvider?.provider === "groq" ||
        !hasGeminiKey ||
        wavBuffer.length > MAX_GEMINI_INLINE_BYTES
      ) {
        const isTimeout = isProviderTimeoutError(err);
        throw new AudioTranscriptionError(
          isTimeout
            ? "O serviço de transcrição demorou além do esperado. Tente novamente."
            : err instanceof Error
            ? err.message
            : "Erro ao transcrever o áudio com Groq Whisper.",
          { statusCode: isTimeout ? 504 : 502, stage: "groq_api", cause: err }
        );
      }
    }
  }

  if (hasGeminiKey) {
    const durationHint = getAudioStudioWavDurationSeconds(wavBuffer);
    return transcribeWithGeminiFallback({
      buffer: wavBuffer,
      mimeType: "audio/wav",
      languageCode: languageInfo.code,
      durationHint,
      userGeminiKey,
      modelOverride: userGeminiTranscribeModel,
    });
  }

  if (groqError instanceof Error) {
    throw new AudioTranscriptionError(groqError.message, {
      statusCode: 502,
      stage: "groq_api",
    });
  }

  throw new AudioTranscriptionError(
    "Nenhuma chave de transcrição configurada (GROQ_API_KEY, GEMINI_API_KEY ou chave OpenAI/Groq nas Definições).",
    { statusCode: 500, stage: "config" }
  );
}

export async function transcribeAudioStudioDictation(params: {
  audioBuffer: Buffer;
  mimeType: string;
  filename: string;
  language: string;
  runtimeKeys: UserRuntimeApiKeys | null;
}): Promise<string> {
  const { audioBuffer, mimeType, filename, language, runtimeKeys } = params;

  if (!audioBuffer || audioBuffer.length === 0) {
    throw new AudioTranscriptionError("A gravação de áudio está vazia.", {
      statusCode: 400,
      stage: "validation",
    });
  }
  if (audioBuffer.length > MAX_CHUNK_BYTES) {
    throw new AudioTranscriptionError(
      "A gravação excede o limite de 23 MB suportado pela transcrição.",
      { statusCode: 413, stage: "validation" }
    );
  }

  const languageInfo = SUPPORTED_AUDIO_LANGUAGES.find(
    (l) => l.code === language
  );
  if (!languageInfo) {
    throw new AudioTranscriptionError(
      "Idioma inválido para transcrição do microfone.",
      { statusCode: 400, stage: "validation" }
    );
  }

  const audioPref = runtimeKeys?.preferences.preferredAudioProvider ?? "auto";
  const forceSystemAudio = audioPref === "system";
  const userAudioProvider = pickUserAudioProvider(runtimeKeys);
  const userGeminiCred = forceSystemAudio
    ? undefined
    : runtimeKeys?.activeProviders.gemini;
  const userGeminiKey = userGeminiCred?.apiKey?.trim();
  const userGeminiTranscribeModel = userGeminiCred?.transcribeModel?.trim();
  const groqKey =
    userAudioProvider?.provider === "groq"
      ? userAudioProvider.apiKey.trim()
      : process.env.GROQ_API_KEY?.trim() || "";
  const openAiKey =
    userAudioProvider?.provider === "openai"
      ? userAudioProvider.apiKey.trim()
      : "";
  const hasGeminiKey = Boolean(userGeminiKey || process.env.GEMINI_API_KEY?.trim());

  if (userAudioProvider?.provider === "gemini") {
    const fallback = await transcribeWithGeminiFallback({
      buffer: audioBuffer,
      mimeType,
      languageCode: languageInfo.code,
      durationHint: 0,
      userGeminiKey: userAudioProvider.apiKey,
      modelOverride: userAudioProvider.transcribeModel,
    });
    return fallback.text;
  }

  if (openAiKey) {
    const openAiTranscribeModel =
      userAudioProvider?.provider === "openai"
        ? userAudioProvider.transcribeModel?.trim()
        : undefined;
    const rawResponse = await transcribeWithOpenAiWhisper({
      buffer: audioBuffer,
      filename,
      mimeType,
      languageCode: languageInfo.code,
      apiKey: openAiKey,
      model: openAiTranscribeModel,
    });
    const text = (rawResponse.text ?? "").trim();
    if (!text) {
      throw new AudioTranscriptionError(
        "Não foi possível reconhecer fala no áudio gravado.",
        { statusCode: 400, stage: "openai_empty" }
      );
    }
    return text;
  }

  if (groqKey) {
    try {
      const groq = new Groq({
        apiKey: groqKey,
        timeout: 30_000,
        maxRetries: 1,
      });
      const file = await toFile(audioBuffer, filename, { type: mimeType });
      const rawResponse = (await groq.audio.transcriptions.create({
        file,
        model: GROQ_WHISPER_MODEL,
        language: languageInfo.code,
        response_format: "verbose_json",
        temperature: 0,
      })) as unknown as WhisperVerboseResponse;

      const text = (rawResponse.text ?? "").trim();
      if (!text) {
        throw new AudioTranscriptionError(
          "Não foi possível reconhecer fala no áudio gravado.",
          { statusCode: 400, stage: "groq_empty" }
        );
      }
      return text;
    } catch (err) {
      if (
        err instanceof AudioTranscriptionError ||
        userAudioProvider?.provider === "groq" ||
        !hasGeminiKey ||
        audioBuffer.length > MAX_GEMINI_INLINE_BYTES
      ) {
        if (err instanceof AudioTranscriptionError) throw err;
        throw new AudioTranscriptionError(
          err instanceof Error
            ? err.message
            : "Erro ao transcrever gravação do microfone.",
          { statusCode: 502, stage: "groq_api", cause: err }
        );
      }
    }
  }

  if (hasGeminiKey) {
    const fallback = await transcribeWithGeminiFallback({
      buffer: audioBuffer,
      mimeType,
      languageCode: languageInfo.code,
      durationHint: 0,
      userGeminiKey,
      modelOverride: userGeminiTranscribeModel,
    });
    return fallback.text;
  }

  throw new AudioTranscriptionError(
    "Nenhuma chave de transcrição configurada (GROQ_API_KEY, GEMINI_API_KEY ou chave OpenAI/Groq nas Definições).",
    { statusCode: 500, stage: "config" }
  );
}
