import zlib from "node:zlib";
import {
  NVIDIA_IMAGE_HEIGHT,
  NVIDIA_IMAGE_MODEL,
  NVIDIA_IMAGE_STEPS,
  NVIDIA_IMAGE_URL,
  NVIDIA_IMAGE_WIDTH,
} from "@/lib/ai-providers";
import type { ResolvedUserProviderCredential } from "@/lib/user-api-keys";

const NVIDIA_FLUX_SCHNELL_URL =
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell";
const NVIDIA_FLUX_DEV_URL =
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev";

function normalizeBase64(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
}

function toImageDataUri(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("data:") || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const cleanB64 = normalizeBase64(trimmed);
  const mime = cleanB64.startsWith("/9j/")
    ? "image/jpeg"
    : cleanB64.startsWith("UklGR")
    ? "image/webp"
    : "image/png";
  return `data:${mime};base64,${cleanB64}`;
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

export type NvidiaArtifactExtraction = {
  image: string | null;
  finishReason?: string;
  filtered: boolean;
};

export function extractNvidiaArtifactResult(
  responseBody: unknown
): NvidiaArtifactExtraction {
  if (responseBody && typeof responseBody === "object") {
    const obj = responseBody as Record<string, unknown>;

    const topFinish =
      typeof obj.finishReason === "string"
        ? obj.finishReason
        : typeof obj.finish_reason === "string"
        ? obj.finish_reason
        : undefined;

    if (
      obj.nsfw === true ||
      (Array.isArray(obj.has_nsfw_concepts) && obj.has_nsfw_concepts[0] === true)
    ) {
      return {
        image: null,
        finishReason: topFinish || "CONTENT_FILTERED",
        filtered: true,
      };
    }

    if (topFinish && topFinish.toUpperCase() !== "SUCCESS") {
      return {
        image: null,
        finishReason: topFinish,
        filtered: true,
      };
    }

    if (Array.isArray(obj.artifacts) && obj.artifacts.length > 0) {
      for (const item of obj.artifacts) {
        if (!item || typeof item !== "object") continue;
        const artifact = item as Record<string, unknown>;
        const artifactFinish =
          typeof artifact.finishReason === "string"
            ? artifact.finishReason
            : typeof artifact.finish_reason === "string"
            ? artifact.finish_reason
            : undefined;

        if (
          artifactFinish &&
          artifactFinish.toUpperCase() !== "SUCCESS"
        ) {
          return {
            image: null,
            finishReason: artifactFinish,
            filtered: true,
          };
        }

        const candidate = findImageInPayload(artifact);
        if (candidate) {
          return {
            image: candidate,
            finishReason: artifactFinish,
            filtered: false,
          };
        }
      }
    }
  }

  const extracted = findImageInPayload(responseBody);
  return {
    image: extracted,
    filtered: false,
  };
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function inspectPngBuffer(bytes: Buffer): { blank: boolean; reason?: string } {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.length) break;

    if (type === "IHDR" && length >= 13) {
      width = bytes.readUInt32BE(dataStart);
      height = bytes.readUInt32BE(dataStart + 4);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      interlace = bytes[dataStart + 12];
    } else if (type === "PLTE") {
      palette = bytes.subarray(dataStart, dataEnd);
    } else if (type === "IDAT") {
      idatChunks.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }

    offset = dataEnd + 4;
  }

  if (!width || !height || idatChunks.length === 0) {
    return { blank: false };
  }

  if (bitDepth !== 8 || interlace !== 0) {
    // Fallback leve para 16-bit ou interlaced
    if (width >= 256 && height >= 256 && bytes.length < 4096) {
      return { blank: true, reason: "Imagem PNG vazia ou corrompida." };
    }
    return { blank: false };
  }

  const channels =
    colorType === 6
      ? 4
      : colorType === 2
      ? 3
      : colorType === 4
      ? 2
      : colorType === 0 || colorType === 3
      ? 1
      : 0;
  if (!channels) return { blank: false };

  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return { blank: false };
  }

  const stride = width * channels;
  const scanlineSize = 1 + stride;
  if (raw.length < scanlineSize * height) {
    return { blank: false };
  }

  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);

  const rowStep = Math.max(1, Math.floor(height / 48));
  const colStep = Math.max(1, Math.floor(width / 48));

  let opaqueCount = 0;
  let maxChannel = 0;
  let minLum = 255;
  let maxLum = 0;
  const distinctSamples = new Set<number>();

  for (let y = 0; y < height; y++) {
    const rowStart = y * scanlineSize;
    const filterType = raw[rowStart];

    for (let x = 0; x < stride; x++) {
      const filt = raw[rowStart + 1 + x];
      const a = x >= channels ? currRow[x - channels] : 0;
      const b = prevRow[x];
      const c = x >= channels ? prevRow[x - channels] : 0;

      let recon = filt;
      if (filterType === 1) {
        recon = (filt + a) & 0xff;
      } else if (filterType === 2) {
        recon = (filt + b) & 0xff;
      } else if (filterType === 3) {
        recon = (filt + ((a + b) >> 1)) & 0xff;
      } else if (filterType === 4) {
        recon = (filt + paethPredictor(a, b, c)) & 0xff;
      }
      currRow[x] = recon;
    }

    if (y % rowStep === 0 || y === height - 1) {
      for (let col = 0; col < width; col += colStep) {
        const px = col * channels;
        let r = 0;
        let g = 0;
        let b = 0;
        let alpha = 255;

        if (colorType === 2) {
          r = currRow[px];
          g = currRow[px + 1];
          b = currRow[px + 2];
        } else if (colorType === 6) {
          r = currRow[px];
          g = currRow[px + 1];
          b = currRow[px + 2];
          alpha = currRow[px + 3];
        } else if (colorType === 0) {
          r = g = b = currRow[px];
        } else if (colorType === 4) {
          r = g = b = currRow[px];
          alpha = currRow[px + 1];
        } else if (colorType === 3 && palette) {
          const idx = currRow[px] * 3;
          if (idx + 2 < palette.length) {
            r = palette[idx];
            g = palette[idx + 1];
            b = palette[idx + 2];
          }
        }

        if (alpha <= 5) continue;
        opaqueCount++;
        const localMax = Math.max(r, g, b);
        if (localMax > maxChannel) maxChannel = localMax;
        const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
        distinctSamples.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      }
    }

    prevRow.set(currRow);
  }

  if (opaqueCount === 0) {
    return { blank: true, reason: "A imagem PNG gerada está totalmente transparente." };
  }
  if (maxChannel <= 8) {
    return {
      blank: true,
      reason: "A API devolveu uma imagem PNG totalmente preta (#000000).",
    };
  }
  if (
    width >= 64 &&
    height >= 64 &&
    opaqueCount >= 16 &&
    distinctSamples.size <= 1 &&
    maxLum - minLum === 0
  ) {
    return {
      blank: true,
      reason: "A API devolveu uma imagem PNG de cor sólida uniforme sem conteúdo visual.",
    };
  }

  return { blank: false };
}

function inspectJpegBuffer(bytes: Buffer): { blank: boolean; reason?: string } {
  let width = 0;
  let height = 0;
  let sosDataStart = -1;
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset++];
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    if (marker === 0xd9) break;
    if (offset + 2 > bytes.length) break;

    const segLen = bytes.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > bytes.length) break;

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segLen >= 7) {
        height = bytes.readUInt16BE(offset + 3);
        width = bytes.readUInt16BE(offset + 5);
      }
    } else if (marker === 0xda) {
      sosDataStart = offset + segLen;
      break;
    }
    offset += segLen;
  }

  if (width >= 256 && height >= 256 && sosDataStart > 0) {
    const scanLen = Math.max(0, bytes.length - 2 - sosDataStart);
    const totalPixels = width * height;
    const bytesPerPixel = scanLen / totalPixels;

    if (scanLen < 2048 || (bytesPerPixel < 0.032 && scanLen < totalPixels * 0.035)) {
      const sampleEnd = Math.min(bytes.length - 2, sosDataStart + 65536);
      const freq = new Uint32Array(256);
      let sampled = 0;
      for (let i = sosDataStart; i < sampleEnd; i++) {
        freq[bytes[i]]++;
        sampled++;
      }
      if (sampled > 0) {
        const sorted = Array.from(freq).sort((a, b) => b - a);
        const top4Share = (sorted[0] + sorted[1] + sorted[2] + sorted[3]) / sampled;
        if (top4Share >= 0.85 || bytesPerPixel < 0.015) {
          return {
            blank: true,
            reason:
              "A API devolveu uma imagem JPEG sólida/preta sem conteúdo visual.",
          };
        }
      }
    }
  }

  return { blank: false };
}

export function isSolidBlackOrBlankImageBuffer(
  bytes: Buffer
): { blank: boolean; reason?: string } {
  if (!bytes || bytes.length < 32) {
    return { blank: true, reason: "Imagem vazia ou truncada." };
  }

  // PNG
  if (
    bytes.length >= 24 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return inspectPngBuffer(bytes);
  }

  // JPEG
  if (bytes.length >= 16 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return inspectJpegBuffer(bytes);
  }

  // WebP
  if (
    bytes.length >= 16 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    if (bytes.length < 2500) {
      return { blank: true, reason: "A imagem WebP gerada está vazia ou preta." };
    }
  }

  return { blank: false };
}

export function decodeDataUriToBuffer(dataUri: string): Buffer | null {
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]+)$/i.exec(
    dataUri.trim()
  );
  if (!match) return null;
  try {
    return Buffer.from(normalizeBase64(match[1]), "base64");
  } catch {
    return null;
  }
}

export function inspectImageDataUri(dataUri: string): {
  valid: boolean;
  reason?: string;
} {
  const buf = decodeDataUriToBuffer(dataUri);
  if (!buf) {
    return { valid: true };
  }
  const check = isSolidBlackOrBlankImageBuffer(buf);
  return check.blank ? { valid: false, reason: check.reason } : { valid: true };
}

type NvidiaAttemptSpec = {
  label: string;
  url: string;
  modelName: string;
  width: number;
  height: number;
  steps: number;
  cfgScale?: number;
  mode?: string;
  includeSamples?: boolean;
};

function sanitizePromptForRetry(prompt: string): string {
  return prompt
    .replace(/\bstrictly no [^,.]+(?:,|\.)?/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
}

function buildNvidiaAttemptPlan(
  targetUrl: string,
  resolvedModel: string,
  allowCrossModelFallback: boolean
): NvidiaAttemptSpec[] {
  const lower = `${resolvedModel} ${targetUrl}`.toLowerCase();
  const isKleinDistilled = lower.includes("klein") && !lower.includes("base");
  const isSchnell = lower.includes("schnell");

  const primaryWidth = NVIDIA_IMAGE_WIDTH;
  const primaryHeight = NVIDIA_IMAGE_HEIGHT;

  if (isKleinDistilled) {
    // black-forest-labs/flux-3-image-klein (distilled) usa 16 steps e cfg_scale 1.0 por padrão;
    // enviar 50 steps sem cfg_scale faz a trajetória divergir e decodificar imagens totalmente pretas.
    const distilledSteps =
      NVIDIA_IMAGE_STEPS >= 1 && NVIDIA_IMAGE_STEPS <= 24
        ? NVIDIA_IMAGE_STEPS
        : 16;

    const plan: NvidiaAttemptSpec[] = [
      {
        label: "klein-distilled-primary",
        url: targetUrl,
        modelName: resolvedModel,
        width: primaryWidth,
        height: primaryHeight,
        steps: distilledSteps,
        cfgScale: 1,
        includeSamples: true,
      },
      {
        label: "klein-square-cfg",
        url: targetUrl,
        modelName: resolvedModel,
        width: 1024,
        height: 1024,
        steps: Math.min(Math.max(NVIDIA_IMAGE_STEPS, 20), 50),
        cfgScale: 3.5,
        includeSamples: true,
      },
    ];

    if (allowCrossModelFallback) {
      plan.push(
        {
          label: "fallback-flux-schnell",
          url: NVIDIA_FLUX_SCHNELL_URL,
          modelName: "black-forest-labs/flux.1-schnell",
          width: 1024,
          height: 1024,
          steps: 4,
          cfgScale: 0,
          includeSamples: true,
        },
        {
          label: "fallback-flux-dev",
          url: NVIDIA_FLUX_DEV_URL,
          modelName: "black-forest-labs/flux.1-dev",
          width: 1024,
          height: 1024,
          steps: 28,
          cfgScale: 3.5,
          mode: "base",
          includeSamples: true,
        }
      );
    }
    return plan;
  }

  if (isSchnell) {
    const plan: NvidiaAttemptSpec[] = [
      {
        label: "schnell-primary",
        url: targetUrl,
        modelName: resolvedModel,
        width: primaryWidth,
        height: primaryHeight,
        steps: 4,
        cfgScale: 0,
        includeSamples: true,
      },
      {
        label: "schnell-square",
        url: targetUrl,
        modelName: resolvedModel,
        width: 1024,
        height: 1024,
        steps: 4,
        cfgScale: 0,
      },
    ];
    if (allowCrossModelFallback && targetUrl !== NVIDIA_FLUX_DEV_URL) {
      plan.push({
        label: "fallback-flux-dev",
        url: NVIDIA_FLUX_DEV_URL,
        modelName: "black-forest-labs/flux.1-dev",
        width: 1024,
        height: 1024,
        steps: 28,
        cfgScale: 3.5,
        mode: "base",
      });
    }
    return plan;
  }

  const baseSteps = Math.min(Math.max(NVIDIA_IMAGE_STEPS, 12), 50);
  const plan: NvidiaAttemptSpec[] = [
    {
      label: "base-primary",
      url: targetUrl,
      modelName: resolvedModel,
      width: primaryWidth,
      height: primaryHeight,
      steps: baseSteps,
      cfgScale: 3.5,
      includeSamples: true,
    },
    {
      label: "base-square",
      url: targetUrl,
      modelName: resolvedModel,
      width: 1024,
      height: 1024,
      steps: Math.min(baseSteps, 32),
      cfgScale: 3.5,
    },
  ];

  if (allowCrossModelFallback && targetUrl !== NVIDIA_FLUX_SCHNELL_URL) {
    plan.push({
      label: "fallback-flux-schnell",
      url: NVIDIA_FLUX_SCHNELL_URL,
      modelName: "black-forest-labs/flux.1-schnell",
      width: 1024,
      height: 1024,
      steps: 4,
      cfgScale: 0,
    });
  }

  return plan;
}

export type NvidiaImageOutput = {
  url: string;
  modelo: string;
  width: number;
  height: number;
};

async function invokeSingleNvidiaAttempt(params: {
  apiKey: string;
  spec: NvidiaAttemptSpec;
  prompt: string;
  timeoutMs: number;
}): Promise<
  | { ok: true; dataUri: string; width: number; height: number }
  | { ok: false; reason: string; retryableSchema: boolean; filtered: boolean }
> {
  const { apiKey, spec, prompt, timeoutMs } = params;

  const sendPayload = async (
    w: number,
    h: number,
    minimalFields: boolean
  ): Promise<Response> => {
    const seed = Math.floor(Math.random() * 2_147_483_646) + 1;
    const payload: Record<string, unknown> = {
      prompt,
      width: w,
      height: h,
      steps: spec.steps,
    };
    if (!minimalFields) {
      if (typeof spec.cfgScale === "number") payload.cfg_scale = spec.cfgScale;
      if (spec.mode) payload.mode = spec.mode;
      if (spec.includeSamples) payload.samples = 1;
      payload.seed = seed;
    }

    return fetch(spec.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Math.max(4_000, timeoutMs)),
    });
  };

  let usedWidth = spec.width;
  let usedHeight = spec.height;

  let response: Response;
  try {
    response = await sendPayload(usedWidth, usedHeight, false);
    if (!response.ok && (response.status === 400 || response.status === 422)) {
      usedWidth = 1024;
      usedHeight = 1024;
      response = await sendPayload(1024, 1024, true);
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      return {
        ok: false,
        reason:
          "A API da NVIDIA demorou além do tempo limite para gerar a imagem.",
        retryableSchema: false,
        filtered: false,
      };
    }
    throw err;
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    return {
      ok: false,
      reason: `Falha na NVIDIA (${response.status}): ${
        errBody.slice(0, 260) || "erro desconhecido"
      }`,
      retryableSchema: response.status === 400 || response.status === 422,
      filtered: false,
    };
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.startsWith("image/")) {
    const buf = Buffer.from(await response.arrayBuffer());
    const blackCheck = isSolidBlackOrBlankImageBuffer(buf);
    if (blackCheck.blank) {
      return {
        ok: false,
        reason:
          blackCheck.reason ||
          "A API da NVIDIA devolveu uma imagem totalmente preta.",
        retryableSchema: false,
        filtered: false,
      };
    }
    return {
      ok: true,
      dataUri: `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`,
      width: usedWidth,
      height: usedHeight,
    };
  }

  const rawText = await response.text();
  let responseBody: unknown = null;
  try {
    responseBody = JSON.parse(rawText);
  } catch {
    if (isLikelyImagePayload(rawText)) {
      const uri = toImageDataUri(rawText);
      const check = inspectImageDataUri(uri);
      if (!check.valid) {
        return {
          ok: false,
          reason:
            check.reason ||
            "A API da NVIDIA devolveu uma imagem totalmente preta.",
          retryableSchema: false,
          filtered: false,
        };
      }
      return { ok: true, dataUri: uri, width: usedWidth, height: usedHeight };
    }
    return {
      ok: false,
      reason: `Resposta inesperada da NVIDIA (não JSON): ${rawText.slice(0, 180)}`,
      retryableSchema: false,
      filtered: false,
    };
  }

  const extraction = extractNvidiaArtifactResult(responseBody);
  if (extraction.filtered) {
    return {
      ok: false,
      reason: `Imagem bloqueada pelo filtro da NVIDIA (finishReason: ${
        extraction.finishReason || "CONTENT_FILTERED"
      }).`,
      retryableSchema: false,
      filtered: true,
    };
  }

  if (extraction.image) {
    const uri = toImageDataUri(extraction.image);
    const check = inspectImageDataUri(uri);
    if (!check.valid) {
      return {
        ok: false,
        reason:
          check.reason ||
          "A API da NVIDIA devolveu uma imagem totalmente preta.",
        retryableSchema: false,
        filtered: false,
      };
    }
    return { ok: true, dataUri: uri, width: usedWidth, height: usedHeight };
  }

  const keys =
    responseBody && typeof responseBody === "object"
      ? Object.keys(responseBody as Record<string, unknown>).join(", ")
      : typeof responseBody;
  return {
    ok: false,
    reason: `A API da NVIDIA não devolveu nenhuma imagem${
      keys ? ` [chaves: ${keys}]` : ""
    }.`,
    retryableSchema: false,
    filtered: false,
  };
}

/**
 * Gera imagens com o modelo NVIDIA NIM (black-forest-labs/flux-3-image-klein),
 * valida pixels para rejeitar imagens pretas/vazias e aplica fallback automático entre perfis e modelos.
 */
export async function generateNvidiaImageDetailed(
  prompt: string,
  options?: { apiKey?: string; model?: string }
): Promise<NvidiaImageOutput> {
  const apiKey = options?.apiKey?.trim() || process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "NVIDIA_API_KEY não configurada no servidor para gerar imagens com FLUX.3 Klein."
    );
  }

  const customModel = options?.model?.trim();
  const hasCustomModelOverride = Boolean(
    customModel && customModel !== NVIDIA_IMAGE_MODEL
  );
  const targetUrl =
    hasCustomModelOverride &&
    customModel &&
    /^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(customModel) &&
    !customModel.startsWith("meta/")
      ? `https://ai.api.nvidia.com/v1/genai/${customModel}`
      : NVIDIA_IMAGE_URL;
  const resolvedModel = customModel || NVIDIA_IMAGE_MODEL;

  const cleanPrompt = prompt.trim().slice(0, 1950);
  const attempts = buildNvidiaAttemptPlan(
    targetUrl,
    resolvedModel,
    !hasCustomModelOverride
  );

  const deadlineAt = Date.now() + 48_000;
  let activePrompt = cleanPrompt;
  let lastErrorReason =
    "Não foi possível gerar uma imagem válida pela API da NVIDIA.";

  for (const spec of attempts) {
    const remaining = deadlineAt - Date.now();
    if (remaining < 4_500) {
      break;
    }

    const result = await invokeSingleNvidiaAttempt({
      apiKey,
      spec,
      prompt: activePrompt,
      timeoutMs: Math.min(24_000, remaining),
    });

    if (result.ok) {
      return {
        url: result.dataUri,
        modelo: spec.modelName,
        width: result.width,
        height: result.height,
      };
    }

    lastErrorReason = result.reason;
    console.warn(`[NVIDIA Image][${spec.label}] rejeitado: ${result.reason}`);

    if (result.filtered) {
      activePrompt = sanitizePromptForRetry(activePrompt);
    }
  }

  throw new Error(lastErrorReason);
}

export async function generateNvidiaImage(
  prompt: string,
  options?: { apiKey?: string; model?: string }
): Promise<string> {
  const out = await generateNvidiaImageDetailed(prompt, options);
  return out.url;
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
    const uri = toImageDataUri(first.b64_json);
    const check = inspectImageDataUri(uri);
    if (!check.valid) {
      throw new Error(
        check.reason || "A OpenAI devolveu uma imagem totalmente preta."
      );
    }
    return {
      url: uri,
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
    const out = await generateNvidiaImageDetailed(prompt, {
      apiKey: userImageProvider.apiKey,
      model: userImageProvider.model,
    });
    return {
      url: out.url,
      provedor: "nvidia",
      modelo: out.modelo,
      width: out.width,
      height: out.height,
      usedOwnKey: true,
    };
  }

  const out = await generateNvidiaImageDetailed(prompt);
  return {
    url: out.url,
    provedor: "nvidia",
    modelo: out.modelo,
    width: out.width,
    height: out.height,
    usedOwnKey: false,
  };
}
