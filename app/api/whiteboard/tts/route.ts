import { NextResponse } from "next/server";
import {
  synthesizeScriptSpeechWithGoogle,
  type GeminiTtsVoiceName,
} from "@/lib/admin-scripts";
import { normalizePlano } from "@/lib/ai-providers";
import { generateOpenAiStudioTts } from "@/lib/audio-studio/openai-tts";
import { enforceGenerationQuota } from "@/lib/usage-enforcement";
import {
  pickUserTtsCredential,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";
import {
  estimateWordTimestampsFromText,
  getWavDurationSeconds,
  wordsToSrt,
} from "@/lib/whiteboard/srt";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      text?: unknown;
      voiceName?: unknown;
      styleInstruction?: unknown;
      plano?: unknown;
      sessionKey?: unknown;
    };

    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 10) {
      return NextResponse.json(
        { erro: "Escreva pelo menos 10 caracteres de narração para gerar o áudio." },
        { status: 400 }
      );
    }
    if (text.length > 3600) {
      return NextResponse.json(
        {
          erro: "O texto excede 3.600 caracteres (~3 minutos). Resuma a narração para vídeo vertical.",
        },
        { status: 400 }
      );
    }

    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userTts = pickUserTtsCredential(userRuntime);
    const requestedPlano = normalizePlano(body.plano);

    if (!userTts) {
      const quotaDecision = await enforceGenerationQuota({
        req,
        requestedPlano,
        action: "verify_plan",
        sessionKey:
          typeof body.sessionKey === "string" ? body.sessionKey : undefined,
      });

      if (!quotaDecision.allowed) {
        return NextResponse.json(
          {
            erro: quotaDecision.error,
            code: quotaDecision.code,
            quota: quotaDecision.snapshot,
          },
          { status: quotaDecision.status }
        );
      }
    }

    const voiceName =
      typeof body.voiceName === "string"
        ? (body.voiceName as GeminiTtsVoiceName)
        : "Kore";
    const styleInstruction =
      typeof body.styleInstruction === "string"
        ? body.styleInstruction
        : "Locução clara, natural e envolvente para vídeo curto educativo.";

    if (userTts?.provider === "openai") {
      const openAiRes = await generateOpenAiStudioTts({
        text,
        apiKey: userTts.apiKey,
        model: userTts.model,
        language: "pt",
        voice: voiceName,
        style: styleInstruction,
      });
      const wavBytes = new Uint8Array(openAiRes.wavBuffer);
      const exactDuration =
        getWavDurationSeconds(wavBytes) || openAiRes.durationSeconds;
      const words = estimateWordTimestampsFromText(text, exactDuration);

      return NextResponse.json({
        audioBase64: openAiRes.wavBuffer.toString("base64"),
        mimeType: openAiRes.mimeType,
        duration: exactDuration,
        words,
        srtText: wordsToSrt(words),
        voiceName,
        usedOwnKey: true,
      });
    }

    const result = await synthesizeScriptSpeechWithGoogle({
      text,
      voiceName,
      model:
        userTts?.provider === "gemini"
          ? userTts.model
          : "gemini-3.8-flash-lite-tts",
      styleInstruction,
      apiKeyOverride:
        userTts?.provider === "gemini" ? userTts.apiKey : undefined,
    });

    const wavBytes = new Uint8Array(Buffer.from(result.audioBase64, "base64"));
    const exactDuration =
      getWavDurationSeconds(wavBytes) ?? result.durationApproxSeconds;
    const words = estimateWordTimestampsFromText(text, exactDuration);

    return NextResponse.json({
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      duration: exactDuration,
      words,
      srtText: wordsToSrt(words),
      voiceName: result.voiceName,
      usedOwnKey: Boolean(userTts),
    });
  } catch (e) {
    return NextResponse.json(
      {
        erro:
          e instanceof Error
            ? e.message
            : "Erro ao gerar áudio de narração por IA.",
      },
      { status: 500 }
    );
  }
}
