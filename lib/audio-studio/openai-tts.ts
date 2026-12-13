import { mergeWavBuffers } from "@/lib/admin-scripts";
import { getAudioStudioWavDurationSeconds } from "@/lib/audio-studio/google-tts";
import {
  AUDIO_NARRATION_STYLES,
  AUDIO_STUDIO_TTS_CHUNK_WORDS,
  countAudioStudioWords,
  MAX_AUDIO_STUDIO_TEXT_LENGTH,
  MAX_AUDIO_STUDIO_WORDS,
  splitAudioStudioTextIntoChunks,
  SUPPORTED_AUDIO_LANGUAGES,
} from "@/lib/audio-studio/options";

const VOICE_MAP: Record<string, string> = {
  kore: "coral",
  puck: "echo",
  charon: "onyx",
  fenrir: "fable",
  zephyr: "nova",
  alloy: "alloy",
  ash: "ash",
  ballad: "ballad",
  coral: "coral",
  echo: "echo",
  fable: "fable",
  nova: "nova",
  onyx: "onyx",
  sage: "sage",
  shimmer: "shimmer",
  verse: "verse",
  marin: "marin",
  cedar: "cedar",
};

function mapToOpenAiVoice(voice: string): string {
  const clean = voice.trim().toLowerCase();
  return VOICE_MAP[clean] || "alloy";
}

export async function generateOpenAiStudioTts(params: {
  text: string;
  apiKey: string;
  model?: string;
  language?: string;
  voice?: string;
  style?: string;
}): Promise<{
  wavBuffer: Buffer;
  durationSeconds: number;
  mimeType: "audio/wav";
  chunksCount: number;
}> {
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
  const presetStyle = AUDIO_NARRATION_STYLES.find((s) => s.id === params.style);
  const styleText =
    presetStyle && presetStyle.id !== "custom"
      ? presetStyle.instruction
      : (params.style || "").trim() ||
        "Clear, natural, balanced studio narration";
  const languageDirective =
    languageInfo?.code === "pt"
      ? "Speak naturally in Brazilian Portuguese (pt-BR)."
      : languageInfo
      ? `Speak naturally in ${languageInfo.promptName}.`
      : "";
  const instructions = [styleText, languageDirective].filter(Boolean).join(" ");

  const apiKey = params.apiKey.trim();
  const model = params.model?.trim() || "gpt-4o-mini-tts";
  const openAiVoice = mapToOpenAiVoice(params.voice || "Kore");
  const isChatAudioModel = model.toLowerCase().startsWith("gpt-audio");
  const isClassicTts =
    model.toLowerCase() === "tts-1" || model.toLowerCase() === "tts-1-hd";

  const chunksToSynthesize = splitAudioStudioTextIntoChunks(
    text,
    AUDIO_STUDIO_TTS_CHUNK_WORDS
  );
  if (chunksToSynthesize.length === 0) {
    throw new Error("Não foi possível dividir o texto para síntese de voz.");
  }

  const synthesizeChunk = async (chunkText: string): Promise<Buffer> => {
    if (isChatAudioModel) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          modalities: ["text", "audio"],
          audio: {
            voice: openAiVoice,
            format: "wav",
          },
          messages: [
            {
              role: "system",
              content: `Read the user's narration text aloud verbatim without adding or omitting words. Style: ${instructions}`,
            },
            {
              role: "user",
              content: chunkText,
            },
          ],
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `OpenAI Audio (${res.status}): ${
            errText.slice(0, 240) || "verifique sua chave e modelo OpenAI."
          }`
        );
      }

      const payload = (await res.json()) as {
        choices?: Array<{
          message?: { audio?: { data?: string } };
        }>;
      };
      const b64 = payload.choices?.[0]?.message?.audio?.data;
      if (!b64) {
        throw new Error(
          `O modelo ${model} não retornou dados de áudio na resposta.`
        );
      }
      return Buffer.from(b64, "base64");
    }

    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        voice: openAiVoice,
        input: chunkText,
        response_format: "wav",
        ...(!isClassicTts && instructions ? { instructions } : {}),
      }),
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `OpenAI TTS (${res.status}): ${
          errText.slice(0, 240) || "verifique sua chave e modelo OpenAI."
        }`
      );
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      throw new Error("A API OpenAI TTS retornou um arquivo de áudio vazio.");
    }
    return buf;
  };

  const wavSegments = await Promise.all(
    chunksToSynthesize.map((chunk) => synthesizeChunk(chunk))
  );
  const wavBuffer =
    wavSegments.length === 1 ? wavSegments[0] : mergeWavBuffers(wavSegments);
  const durationSeconds = getAudioStudioWavDurationSeconds(wavBuffer);

  return {
    wavBuffer,
    durationSeconds,
    mimeType: "audio/wav",
    chunksCount: chunksToSynthesize.length,
  };
}
