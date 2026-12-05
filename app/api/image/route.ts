import { NextResponse } from "next/server";
import {
  NVIDIA_IMAGE_HEIGHT,
  NVIDIA_IMAGE_MODEL,
  NVIDIA_IMAGE_STEPS,
  NVIDIA_IMAGE_URL,
  NVIDIA_IMAGE_WIDTH,
  normalizePlano,
} from "@/lib/ai-providers";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import { getEstiloImagemConfig } from "@/lib/types";

function toImageDataUri(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("data:") || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const mime = trimmed.startsWith("/9j/")
    ? "image/jpeg"
    : trimmed.startsWith("UklGR")
    ? "image/webp"
    : "image/png";
  return `data:${mime};base64,${trimmed}`;
}

function isLikelyImagePayload(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith("data:image/")) return true;
  if (/^https?:\/\/\S+/i.test(trimmed)) return true;
  return trimmed.length >= 128 && /^[A-Za-z0-9+/=_\r\n-]+$/.test(trimmed);
}

const IMAGE_KEYS = new Set([
  "base64",
  "b64_json",
  "image_data",
  "image",
  "url",
  "image_url",
  "src",
  "data",
  "output",
]);

function findImageInPayload(node: unknown, depth = 0): string | null {
  if (depth > 6 || node == null) return null;

  if (typeof node === "string") {
    return isLikelyImagePayload(node) ? node : null;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findImageInPayload(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (IMAGE_KEYS.has(key.toLowerCase())) {
        const val = obj[key];
        if (typeof val === "string" && isLikelyImagePayload(val)) {
          return val;
        }
      }
    }
    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val && typeof val === "object") {
        const found = findImageInPayload(val, depth + 1);
        if (found) return found;
      }
    }
  }

  return null;
}

/**
 * Gera imagens com o modelo NVIDIA NIM (black-forest-labs/flux-3-image-klein).
 */
async function gerarImagemNvidia(prompt: string): Promise<string> {
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "NVIDIA_API_KEY não configurada no servidor para gerar imagens com FLUX.3 Klein."
    );
  }

  const requestImage = async (width: number, height: number) =>
    fetch(NVIDIA_IMAGE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        width,
        height,
        steps: NVIDIA_IMAGE_STEPS,
      }),
    });

  let response = await requestImage(NVIDIA_IMAGE_WIDTH, NVIDIA_IMAGE_HEIGHT);

  if (
    !response.ok &&
    (response.status === 400 || response.status === 422) &&
    (NVIDIA_IMAGE_WIDTH !== 1024 || NVIDIA_IMAGE_HEIGHT !== 1024)
  ) {
    response = await requestImage(1024, 1024);
  }

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(
      `Falha na NVIDIA (${response.status}): ${errBody || "erro desconhecido"}`
    );
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.startsWith("image/")) {
    const buf = Buffer.from(await response.arrayBuffer());
    return `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`;
  }

  const rawText = await response.text();
  let responseBody: unknown = null;
  try {
    responseBody = JSON.parse(rawText);
  } catch {
    if (isLikelyImagePayload(rawText)) {
      return toImageDataUri(rawText);
    }
    throw new Error(
      `Resposta inesperada da NVIDIA (não JSON): ${rawText.slice(0, 180)}`
    );
  }

  const extracted = findImageInPayload(responseBody);
  if (extracted) {
    return toImageDataUri(extracted);
  }

  const keys =
    responseBody && typeof responseBody === "object"
      ? Object.keys(responseBody as Record<string, unknown>).join(", ")
      : typeof responseBody;
  const finishReason =
    responseBody &&
    typeof responseBody === "object" &&
    "artifacts" in responseBody &&
    Array.isArray(
      (responseBody as { artifacts?: Array<{ finishReason?: string }> })
        .artifacts
    )
      ? (responseBody as { artifacts?: Array<{ finishReason?: string }> })
          .artifacts?.[0]?.finishReason
      : undefined;

  throw new Error(
    `A API da NVIDIA não devolveu nenhuma imagem${
      finishReason ? ` (finishReason: ${finishReason})` : ""
    }${keys ? ` [chaves: ${keys}]` : ""}.`
  );
}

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

    const url = await gerarImagemNvidia(promptCompleto);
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
