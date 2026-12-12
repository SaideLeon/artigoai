import { GoogleGenAI } from "@google/genai";
import { mergeWavBuffers } from "@/lib/admin-scripts";
import { splitTextForTts } from "@/lib/admin-scripts-shared";
import {
  formatGeminiError,
  getGeminiBetaClient,
} from "@/lib/ai-providers";
import {
  AUDIO_NARRATION_STYLES,
  AUDIO_STUDIO_VOICES,
  MAX_AUDIO_STUDIO_TEXT_LENGTH,\n  MAX_AUDIO_STUDIO_WORDS,\n  countAudioStudioWords,
  SUPPORTED_AUDIO_LANGUAGES,
} from "@/lib/audio-studio/options";

const TTS_MODEL = "gemini-3.8-flash-lite-tts";
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_CHANNELS = 1;
const DEFAULT_BITS_PER_SAMPLE = 16;

export interface GenerateAudioStudioTtsParams {
  text: string;
  language: string;
  voice: string;
  style?: string;
  apiKeyOverride?: string;
}

export interface GenerateAudioStudioTtsResult {
  wavBuffer: Buffer;
  durationSeconds: number;
  mimeType: "audio/wav";
}

function isWavBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 44 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WAVE"
  );
}

function wrapPcmInWav(
  pcmData: Buffer,
  sampleRate = DEFAULT_SAMPLE_RATE,
  channels = DEFAULT_CHANNELS,
  bitsPerSample = DEFAULT_BITS_PER_SAMPLE
): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

export function getAudioStudioWavDurationSeconds(wavBuffer: Buffer): number {
  if (!isWavBuffer(wavBuffer)) {
    return 0;
  }
  let offset = 12;
  let byteRate =
    DEFAULT_SAMPLE_RATE * DEFAULT_CHANNELS * (DEFAULT_BITS_PER_SAMPLE / 8);
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 28 <= wavBuffer.length) {
      byteRate = wavBuffer.readUInt32LE(offset + 16) || byteRate;
    } else if (chunkId === "data") {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataSize === 0) {
    dataSize = Math.max(0, wavBuffer.length - 44);
  }

  return byteRate > 0 ? Number((dataSize / byteRate).toFixed(2)) : 0;
}

export async function generateAudioStudioTts(
  params: GenerateAudioStudioTtsParams
): Promise<GenerateAudioStudioTtsResult> {
  const text = params.text?.trim() ?? "";
  if (!text) {
    throw new Error("O texto para narração não pode estar vazio.");
  }
  const wordCount = countAudioStudioWords(text);
  if (wordCount > MAX_AUDIO_STUDIO_WORDS) {
    throw new Error(
      `O texto contém ${wordCount.toLocaleString("pt-BR")} palavras. O limite do Estúdio de Áudio é de ${MAX_AUDIO_STUDIO_WORDS.toLocaleString("pt-BR")} palavras.`
    );
  }
  if (text.length > MAX_AUDIO_STUDIO_TEXT_LENGTH) {
    throw new Error(
      `O texto excede o limite máximo de ${MAX_AUDIO_STUDIO_TEXT_LENGTH} caracteres.`
    );
  }

  const languageInfo = SUPPORTED_AUDIO_LANGUAGES.find(
    (l) => l.code === params.language
  );
  if (!languageInfo) {
    throw new Error("Idioma selecionado inválido.");
  }

  const voiceInfo = AUDIO_STUDIO_VOICES.find((v) => v.id === params.voice);
  if (!voiceInfo) {
    throw new Error("Voz selecionada inválida.");
  }

  const presetStyle = AUDIO_NARRATION_STYLES.find((s) => s.id === params.style);
  const styleText =
    presetStyle && presetStyle.id !== "custom"
      ? presetStyle.instruction
      : (params.style || "").trim() ||
        "Clear, natural, balanced studio narration";

  const languageDirective =
    languageInfo.code === "pt"
      ? "Speak naturally in Brazilian Portuguese (pt-BR) with an authentic Brazilian accent and cadence. Never use European Portuguese (pt-PT)."
      : `Speak naturally in ${languageInfo.promptName}.`;

  const combinedStyle = `${styleText}. ${languageDirective}`;

  const cleanOverride = params.apiKeyOverride?.trim();
  const ttsAi = cleanOverride
    ? new GoogleGenAI({
        apiKey: cleanOverride,
        apiVersion: "v1beta",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      })
    : getGeminiBetaClient();

  const textChunks = splitTextForTts(text, 1500);
  const chunksToSynthesize = textChunks.length > 0 ? textChunks : [text];
  const deadlineAt = Date.now() + 45_000;

  const synthesizeChunk = async (chunkText: string): Promise<Buffer> => {
    const remainingMs = Math.max(6_000, deadlineAt - Date.now());
    try {
      const response = await ttsAi.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: chunkText,
                speechMetadata: {
                  style: combinedStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            ...(languageInfo.ttsLanguageCode
              ? { languageCode: languageInfo.ttsLanguageCode }
              : {}),
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voiceInfo.id,
              },
            },
          },
          abortSignal: AbortSignal.timeout(Math.min(35_000, remainingMs)),
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((p) => p.inlineData?.data);
      if (!audioPart?.inlineData?.data) {
        throw new Error(
          "O modelo Gemini TTS não retornou dados de áudio válidos."
        );
      }

      const rawBuffer = Buffer.from(audioPart.inlineData.data, "base64");
      if (rawBuffer.length === 0) {
        throw new Error("O áudio retornado pelo Gemini TTS está vazio.");
      }

      return isWavBuffer(rawBuffer) ? rawBuffer : wrapPcmInWav(rawBuffer);
    } catch (err) {
      throw formatGeminiError(err, Boolean(cleanOverride));
    }
  };

  const wavSegments: Buffer[] = new Array<Buffer>(chunksToSynthesize.length);
  for (let i = 0; i < chunksToSynthesize.length; i += 2) {
    const batch = chunksToSynthesize.slice(i, i + 2);
    const results = await Promise.all(batch.map((c) => synthesizeChunk(c)));
    for (let j = 0; j < results.length; j++) {
      wavSegments[i + j] = results[j];
    }
  }

  const wavBuffer =
    wavSegments.length === 1 ? wavSegments[0] : mergeWavBuffers(wavSegments);
  const durationSeconds = getAudioStudioWavDurationSeconds(wavBuffer);

  return {
    wavBuffer,
    durationSeconds,
    mimeType: "audio/wav",
  };
}
