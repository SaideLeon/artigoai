import { NextRequest, NextResponse } from "next/server";
import { isProviderTimeoutError, normalizePlano } from "@/lib/ai-providers";
import { generateAudioStudioTts } from "@/lib/audio-studio/google-tts";
import { generateOpenAiStudioTts } from "@/lib/audio-studio/openai-tts";
import { generateAudioProjectTitle } from "@/lib/audio-studio/text-reviewer";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import {
  pickUserTextProvider,
  pickUserTtsCredential,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { erro: "Corpo da requisição JSON inválido.", error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }

    const { text, language, voice, style, plano, sessionKey } = body as {
      text?: unknown;
      language?: unknown;
      voice?: unknown;
      style?: unknown;
      plano?: unknown;
      sessionKey?: unknown;
    };

    if (
      typeof text !== "string" ||
      typeof language !== "string" ||
      typeof voice !== "string"
    ) {
      const msg = "Parâmetros obrigatórios ausentes: text, language e voice.";
      return NextResponse.json({ erro: msg, error: msg }, { status: 400 });
    }

    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userTts = pickUserTtsCredential(userRuntime);
    const userTextProvider = pickUserTextProvider(userRuntime);
    const requestedPlano = normalizePlano(plano);

    let guestCookieToAttach: string | undefined;

    if (!userTts) {
      const quotaDecision = await enforceGenerationQuota({
        req,
        requestedPlano,
        action: "verify_plan",
        sessionKey: typeof sessionKey === "string" ? sessionKey : undefined,
      });

      if (!quotaDecision.allowed) {
        return NextResponse.json(
          {
            erro: quotaDecision.error,
            error: quotaDecision.error,
            code: quotaDecision.code,
            quota: quotaDecision.snapshot,
          },
          { status: quotaDecision.status }
        );
      }
      guestCookieToAttach = quotaDecision.updatedGuestCookieValue;
    }

    const [result, projectTitle] = await Promise.all([
      userTts?.provider === "openai"
        ? generateOpenAiStudioTts({
            text,
            apiKey: userTts.apiKey,
            model: userTts.model,
            language,
            voice,
            style: typeof style === "string" ? style : undefined,
          })
        : generateAudioStudioTts({
            text,
            language,
            voice,
            style: typeof style === "string" ? style : undefined,
            apiKeyOverride:
              userTts?.provider === "gemini" ? userTts.apiKey : undefined,
            modelOverride:
              userTts?.provider === "gemini" ? userTts.model : undefined,
          }),
      generateAudioProjectTitle(text, language, userTextProvider),
    ]);

    const res = NextResponse.json({
      audioBase64: result.wavBuffer.toString("base64"),
      mimeType: result.mimeType,
      durationSeconds: result.durationSeconds,
      sizeBytes: result.wavBuffer.length,
      chunksCount: result.chunksCount,
      projectTitle,
      usedOwnKey: Boolean(userTts),
    });

    return attachGuestQuotaCookie(res, guestCookieToAttach);
  } catch (error) {
    const isTimeout = isProviderTimeoutError(error);
    const message = isTimeout
      ? "A síntese de áudio demorou além do limite. Tente um texto mais curto ou tente novamente."
      : error instanceof Error
      ? error.message
      : "Erro inesperado ao gerar áudio com TTS.";

    const lower = message.toLowerCase();
    const status = isTimeout
      ? 504
      : lower.includes("inválid") ||
        lower.includes("vazio") ||
        lower.includes("excede")
      ? 400
      : lower.includes("429") || lower.includes("resource_exhausted")
      ? 429
      : 500;

    return NextResponse.json({ erro: message, error: message }, { status });
  }
}
