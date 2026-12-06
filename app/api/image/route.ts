import { NextResponse } from "next/server";
import {
  NVIDIA_IMAGE_HEIGHT,
  NVIDIA_IMAGE_MODEL,
  NVIDIA_IMAGE_WIDTH,
  normalizePlano,
} from "@/lib/ai-providers";
import { generateNvidiaImage } from "@/lib/image-generation";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import { getEstiloImagemConfig } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const {
      prompt,
      estiloImagem,
      plano: rawPlano,
      sessionKey,
      articleId,
    } = await req.json();
    const requestedPlano = normalizePlano(rawPlano);
    const styleConfig = getEstiloImagemConfig(estiloImagem);
    const resolvedSessionKey =
      typeof sessionKey === "string" && sessionKey.trim()
        ? sessionKey
        : typeof articleId === "string" && articleId.trim()
        ? articleId
        : undefined;

    const quotaDecision = await enforceGenerationQuota({
      req,
      requestedPlano,
      action: "image",
      sessionKey: resolvedSessionKey,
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

    const promptCompleto = styleConfig.promptPrefix + String(prompt ?? "");
    const quotaPayload = {
      deductedArticleCredit: Boolean(quotaDecision.deductedArticleCreditForImage),
      articleImagesUsed: quotaDecision.articleImagesUsed ?? 1,
      articleImagesAllowance: quotaDecision.articleImagesAllowance ?? 7,
      snapshot: quotaDecision.snapshot,
    };

    const url = await generateNvidiaImage(promptCompleto);
    const response = NextResponse.json({
      url,
      provedor: "nvidia",
      modelo: NVIDIA_IMAGE_MODEL,
      estiloImagem: styleConfig.id,
      width: NVIDIA_IMAGE_WIDTH,
      height: NVIDIA_IMAGE_HEIGHT,
      quota: quotaPayload,
    });
    return attachGuestQuotaCookie(
      response,
      quotaDecision.updatedGuestCookieValue
    );
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}
