import {
  NVIDIA_IMAGE_HEIGHT,
  NVIDIA_IMAGE_MODEL,
  NVIDIA_IMAGE_STEPS,
  NVIDIA_IMAGE_URL,
  NVIDIA_IMAGE_WIDTH,
} from "@/lib/ai-providers";
import type { ResolvedUserProviderCredential } from "@/lib/user-api-keys";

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
export async function generateNvidiaImage(
  prompt: string,
  options?: { apiKey?: string; model?: string }
): Promise<string> {
  const apiKey = options?.apiKey?.trim() || process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "NVIDIA_API_KEY não configurada no servidor para gerar imagens com FLUX.3 Klein."
    );
  }

  const customModel = options?.model?.trim();
  const targetUrl =
    customModel &&
    customModel !== NVIDIA_IMAGE_MODEL &&
    /^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(customModel) &&
    !customModel.startsWith("meta/")
      ? `https://ai.api.nvidia.com/v1/genai/${customModel}`
      : NVIDIA_IMAGE_URL;

  const requestImage = async (width: number, height: number) => {
    try {
      return await fetch(targetUrl, {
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
        signal: AbortSignal.timeout(48_000),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        throw new Error(
          "A API da NVIDIA demorou mais de 48 segundos para gerar a imagem. Tente novamente."
        );
      }
      throw err;
    }
  };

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
      `Falha na NVIDIA (${response.status}): ${errBody.slice(0, 300) || "erro desconhecido"}`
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

export async function generateOpenAiImage(
  prompt: string,
  options: { apiKey: string; model?: string }
): Promise<{ url: string; model: string; width: number; height: number }> {
  const model =
    options.model?.trim().toLowerCase().includes("image") ||
    options.model?.trim().toLowerCase().includes("dall-e")
      ? options.model.trim()
      : "dall-e-3";
  const isGptImage = model.startsWith("gpt-image");
  const size = isGptImage ? "1536x1024" : "1792x1024";
  const [width, height] = isGptImage ? [1536, 1024] : [1792, 1024];

  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt: prompt.slice(0, 3900),
      n: 1,
      size,
      ...(isGptImage ? {} : { response_format: "b64_json" }),
    }),
    signal: AbortSignal.timeout(48_000),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new Error(
      `Falha na OpenAI Imagens (${response.status}): ${
        errBody.slice(0, 260) || "verifique sua chave OpenAI nas Definições."
      }`
    );
  }

  const body = (await response.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = body.data?.[0];
  if (first?.b64_json) {
    return {
      url: toImageDataUri(first.b64_json),
      model,
      width,
      height,
    };
  }
  if (first?.url) {
    return {
      url: first.url,
      model,
      width,
      height,
    };
  }
  throw new Error("A API da OpenAI não devolveu imagem válida.");
}

export async function generateImageWithProvider(
  prompt: string,
  userImageProvider?: ResolvedUserProviderCredential | null
): Promise<{
  url: string;
  provedor: "nvidia" | "openai";
  modelo: string;
  width: number;
  height: number;
  usedOwnKey: boolean;
}> {
  if (userImageProvider?.provider === "openai") {
    const out = await generateOpenAiImage(prompt, {
      apiKey: userImageProvider.apiKey,
      model: userImageProvider.model,
    });
    return {
      url: out.url,
      provedor: "openai",
      modelo: out.model,
      width: out.width,
      height: out.height,
      usedOwnKey: true,
    };
  }

  if (userImageProvider?.provider === "nvidia") {
    const url = await generateNvidiaImage(prompt, {
      apiKey: userImageProvider.apiKey,
      model: userImageProvider.model,
    });
    return {
      url,
      provedor: "nvidia",
      modelo: userImageProvider.model || NVIDIA_IMAGE_MODEL,
      width: NVIDIA_IMAGE_WIDTH,
      height: NVIDIA_IMAGE_HEIGHT,
      usedOwnKey: true,
    };
  }

  const url = await generateNvidiaImage(prompt);
  return {
    url,
    provedor: "nvidia",
    modelo: NVIDIA_IMAGE_MODEL,
    width: NVIDIA_IMAGE_WIDTH,
    height: NVIDIA_IMAGE_HEIGHT,
    usedOwnKey: false,
  };
}
