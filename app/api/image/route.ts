import { NextResponse } from "next/server";
import { normalizePlano } from "@/lib/ai-providers";
import { generateImageWithProvider } from "@/lib/image-generation";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import { getEstiloImagemConfig } from "@/lib/types";
import {
  pickUserImageProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const {
      prompt,
      estiloImagem,
      plano: rawPlano,
      sessionKey,
      articleId,
      width: rawWidth,
      height: rawHeight,
    } = await req.json();
    const safeDim = (value: unknown) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 512 && n <= 1536
        ? Math.round(n / 16) * 16
        : undefined;
    };
    const requestedWidth = safeDim(rawWidth);
    const requestedHeight = safeDim(rawHeight);
    const requestedPlano = normalizePlano(rawPlano);
    const styleConfig = getEstiloImagemConfig(estiloImagem);
    const resolvedSessionKey =
      typeof sessionKey === "string" && sessionKey.trim()
        ? sessionKey
        : typeof articleId === "string" && articleId.trim()
        ? articleId
        : undefined;

    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userImageProvider = pickUserImageProvider(userRuntime);
    if (userRuntime?.preferences.preferredImageProvider === "replicate" && !userImageProvider) {
      return NextResponse.json(
        { erro: "Replicate está selecionado como provedor primário, mas a chave de API não está configurada ou ativa. Adicione e ative o seu token Replicate nas configurações." },
        { status: 400 }
      );
    }

    const quotaDecision = userImageProvider
      ? null
      : await enforceGenerationQuota({
          req,
          requestedPlano,
          action: "image",
          sessionKey: resolvedSessionKey,
        });

    if (quotaDecision && !quotaDecision.allowed) {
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
    const quotaPayload =
      quotaDecision && quotaDecision.allowed
        ? {
            deductedArticleCredit: Boolean(
              quotaDecision.deductedArticleCreditForImage
            ),
            articleImagesUsed: quotaDecision.articleImagesUsed ?? 1,
            articleImagesAllowance: quotaDecision.articleImagesAllowance ?? 7,
            snapshot: quotaDecision.snapshot,
          }
        : undefined;

    const generated = await generateImageWithProvider(
      promptCompleto,
      userImageProvider,
      requestedWidth && requestedHeight
        ? { width: requestedWidth, height: requestedHeight }
        : undefined
    );
    const response = NextResponse.json({
      url: generated.url,
      provedor: generated.provedor,
      modelo: generated.modelo,
      estiloImagem: styleConfig.id,
      width: generated.width,
      height: generated.height,
      usedOwnKey: generated.usedOwnKey,
      ...(quotaPayload ? { quota: quotaPayload } : {}),
    });
    return attachGuestQuotaCookie(
      response,
      quotaDecision && quotaDecision.allowed
        ? quotaDecision.updatedGuestCookieValue
        : undefined
    );
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}
