import zlib from "node:zlib";
import {
  createGeminiBetaClientWithKey,
  formatGeminiError,
  NVIDIA_IMAGE_HEIGHT,
  NVIDIA_IMAGE_MODEL,
  NVIDIA_IMAGE_STEPS,
  NVIDIA_IMAGE_URL,
  NVIDIA_IMAGE_WIDTH,
  POLLINATIONS_IMAGE_BASE_URL,
  POLLINATIONS_IMAGE_HEIGHT,
  POLLINATIONS_IMAGE_MODEL,
  POLLINATIONS_IMAGE_WIDTH,
} from "@/lib/ai-providers";
import type { ResolvedUserProviderCredential } from "@/lib/user-api-keys";

const NVIDIA_FLUX2_KLEIN_URL =
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b";
const NVIDIA_SD3_MEDIUM_URL =
  "https://ai.api.nvidia.com/v1/genai/stabilityai/stable-diffusion-3-medium";
const NVIDIA_SDXL_TURBO_URL =
  "https://ai.api.nvidia.com/v1/genai/stabilityai/sdxl-turbo";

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

type NvidiaPayloadStyle = "flux" | "sd3" | "sdxl";

type NvidiaAttemptSpec = {
  label: string;
  url: string;
  modelName: string;
  payloadStyle: NvidiaPayloadStyle;
  width: number;
  height: number;
  steps: number;
  cfgScale?: number;
  mode?: string;
  generationModeField?: "mode" | "image_generation_mode";
  includeSamples?: boolean;
};

function sanitizePromptForRetry(prompt: string): string {
  return prompt
    .replace(/\bstrictly no [^,.]+(?:,|\.)?/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
}

function buildActiveFallbacks(skipUrls: Set<string>): NvidiaAttemptSpec[] {
  const fallbacks: NvidiaAttemptSpec[] = [];

  if (!skipUrls.has(NVIDIA_FLUX2_KLEIN_URL)) {
    fallbacks.push({
      label: "fallback-flux2-klein-4b",
      url: NVIDIA_FLUX2_KLEIN_URL,
      modelName: "black-forest-labs/flux.2-klein-4b",
      payloadStyle: "flux",
      width: 1024,
      height: 1024,
      steps: 4,
      mode: "Image Generation",
      generationModeField: "mode",
      includeSamples: true,
    });
  }

  if (!skipUrls.has(NVIDIA_SD3_MEDIUM_URL)) {
    fallbacks.push({
      label: "fallback-sd3-medium",
      url: NVIDIA_SD3_MEDIUM_URL,
      modelName: "stabilityai/stable-diffusion-3-medium",
      payloadStyle: "sd3",
      width: 1344,
      height: 768,
      steps: 35,
      cfgScale: 5,
    });
  }

  if (!skipUrls.has(NVIDIA_SDXL_TURBO_URL)) {
    fallbacks.push({
      label: "fallback-sdxl-turbo",
      url: NVIDIA_SDXL_TURBO_URL,
      modelName: "stabilityai/sdxl-turbo",
      payloadStyle: "sdxl",
      width: 512,
      height: 512,
      steps: 4,
    });
  }

  return fallbacks;
}

function buildNvidiaAttemptPlan(
  targetUrl: string,
  resolvedModel: string,
  allowCrossModelFallback: boolean
): NvidiaAttemptSpec[] {
  const lower = `${resolvedModel} ${targetUrl}`.toLowerCase();
  const isKlein3 = lower.includes("flux-3") || lower.includes("flux.3");
  const isKlein2 = lower.includes("flux.2-klein") || lower.includes("flux-2-klein");
  const isSd3 = lower.includes("stable-diffusion-3");
  const isSdxl = lower.includes("sdxl");

  const primaryWidth = NVIDIA_IMAGE_WIDTH;
  const primaryHeight = NVIDIA_IMAGE_HEIGHT;
  const skipUrls = new Set<string>([targetUrl]);

  if (isSd3) {
    const plan: NvidiaAttemptSpec[] = [
      {
        label: "sd3-primary",
        url: targetUrl,
        modelName: resolvedModel,
        payloadStyle: "sd3",
        width: primaryWidth,
        height: primaryHeight,
        steps: 35,
        cfgScale: 5,
      },
    ];
    if (allowCrossModelFallback) {
      plan.push(...buildActiveFallbacks(skipUrls));
    }
    return plan;
  }

  if (isSdxl) {
    const plan: NvidiaAttemptSpec[] = [
      {
        label: "sdxl-primary",
        url: targetUrl,
        modelName: resolvedModel,
        payloadStyle: "sdxl",
        width: primaryWidth,
        height: primaryHeight,
        steps: lower.includes("turbo") ? 4 : 30,
        cfgScale: lower.includes("turbo") ? undefined : 7,
      },
    ];
    if (allowCrossModelFallback) {
      plan.push(...buildActiveFallbacks(skipUrls));
    }
    return plan;
  }

  if (isKlein2) {
    const plan: NvidiaAttemptSpec[] = [
      {
        label: "klein2-primary",
        url: targetUrl,
        modelName: resolvedModel,
        payloadStyle: "flux",
        width: primaryWidth,
        height: primaryHeight,
        steps: 4,
        mode: "Image Generation",
        generationModeField: "mode",
        includeSamples: true,
      },
      {
        label: "klein2-square",
        url: targetUrl,
        modelName: resolvedModel,
        payloadStyle: "flux",
        width: 1024,
        height: 1024,
        steps: 4,
        mode: "Image Generation",
        generationModeField: "mode",
        includeSamples: true,
      },
    ];
    if (allowCrossModelFallback) {
      plan.push(...buildActiveFallbacks(skipUrls));
    }
    return plan;
  }

  if (isKlein3 || (lower.includes("klein") && !lower.includes("base"))) {
    // black-forest-labs/flux-3-image-klein (distilled) usa 16 steps e cfg_scale 1.0;
    // enviar 50 steps sem cfg_scale faz a trajetória divergir e decodificar imagens pretas.
    const distilledSteps =
      NVIDIA_IMAGE_STEPS >= 1 && NVIDIA_IMAGE_STEPS <= 24
        ? NVIDIA_IMAGE_STEPS
        : 16;

    const plan: NvidiaAttemptSpec[] = [
      {
        label: "klein-distilled-primary",
        url: targetUrl,
        modelName: resolvedModel,
        payloadStyle: "flux",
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
        payloadStyle: "flux",
        width: 1024,
        height: 1024,
        steps: Math.min(Math.max(NVIDIA_IMAGE_STEPS, 20), 50),
        cfgScale: 3.5,
        mode: "Image Generation",
        generationModeField: "image_generation_mode",
        includeSamples: true,
      },
    ];

    if (allowCrossModelFallback) {
      plan.push(...buildActiveFallbacks(skipUrls));
    }
    return plan;
  }

  const baseSteps = Math.min(Math.max(NVIDIA_IMAGE_STEPS, 12), 50);
  const plan: NvidiaAttemptSpec[] = [
    {
      label: "base-primary",
      url: targetUrl,
      modelName: resolvedModel,
      payloadStyle: "flux",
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
      payloadStyle: "flux",
      width: 1024,
      height: 1024,
      steps: Math.min(baseSteps, 32),
      cfgScale: 3.5,
    },
  ];

  if (allowCrossModelFallback) {
    plan.push(...buildActiveFallbacks(skipUrls));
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
  | {
      ok: false;
      reason: string;
      statusCode?: number;
      filtered: boolean;
    }
> {
  const { apiKey, spec, prompt, timeoutMs } = params;

  const buildBody = (
    w: number,
    h: number,
    minimalFields: boolean
  ): Record<string, unknown> => {
    const seed = Math.floor(Math.random() * 2_147_483_646) + 1;

    if (spec.payloadStyle === "sd3") {
      return {
        prompt,
        negative_prompt:
          "blurry, low quality, distorted, watermark, signature, text, letters, black screen",
        aspect_ratio: w > h ? "16:9" : w < h ? "9:16" : "1:1",
        cfg_scale: spec.cfgScale ?? 5,
        steps: spec.steps,
        seed: 0,
        output_format: "jpeg",
      };
    }

    if (spec.payloadStyle === "sdxl") {
      const payload: Record<string, unknown> = {
        text_prompts: [{ text: prompt, weight: 1 }],
        seed: 0,
        steps: spec.steps,
      };
      if (spec.steps <= 6) {
        payload.sampler = "K_EULER_ANCESTRAL";
      } else if (typeof spec.cfgScale === "number") {
        payload.cfg_scale = spec.cfgScale;
      }
      return payload;
    }

    const payload: Record<string, unknown> = {
      prompt,
      width: w,
      height: h,
      steps: spec.steps,
    };
    if (!minimalFields) {
      if (typeof spec.cfgScale === "number") payload.cfg_scale = spec.cfgScale;
      if (spec.mode) {
        payload[spec.generationModeField || "mode"] = spec.mode;
      }
      if (spec.includeSamples) payload.samples = 1;
      payload.seed = seed;
    }
    return payload;
  };

  const sendPayload = async (
    w: number,
    h: number,
    minimalFields: boolean
  ): Promise<Response> => {
    return fetch(spec.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildBody(w, h, minimalFields)),
      signal: AbortSignal.timeout(Math.max(4_000, timeoutMs)),
    });
  };

  let usedWidth = spec.width;
  let usedHeight = spec.height;

  let response: Response;
  try {
    response = await sendPayload(usedWidth, usedHeight, false);
    if (
      !response.ok &&
      spec.payloadStyle === "flux" &&
      (response.status === 400 || response.status === 422)
    ) {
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
        filtered: false,
      };
    }
    throw err;
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    return {
      ok: false,
      statusCode: response.status,
      reason: `Falha na NVIDIA (${response.status}): ${
        errBody.slice(0, 260) || "erro desconhecido"
      }`,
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
          filtered: false,
        };
      }
      return { ok: true, dataUri: uri, width: usedWidth, height: usedHeight };
    }
    return {
      ok: false,
      reason: `Resposta inesperada da NVIDIA (não JSON): ${rawText.slice(0, 180)}`,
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
    filtered: false,
  };
}

/**
 * Gera imagens com o modelo NVIDIA NIM (black-forest-labs/flux-3-image-klein),
 * valida pixels para rejeitar imagens pretas/vazias e aplica fallback automático
 * entre perfis e modelos ativos (flux.2-klein-4b, stable-diffusion-3-medium, sdxl-turbo).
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

  const rawCustomModel = options?.model?.trim();
  const isImageOverride = Boolean(
    rawCustomModel &&
      /(flux|stable-diffusion|sdxl|sd3|sana|imagen|kontext)/i.test(rawCustomModel)
  );
  const customModel = isImageOverride ? rawCustomModel : undefined;
  const hasCustomModelOverride = Boolean(
    customModel && customModel !== NVIDIA_IMAGE_MODEL
  );
  const targetUrl =
    hasCustomModelOverride &&
    customModel &&
    /^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(customModel)
      ? `https://ai.api.nvidia.com/v1/genai/${customModel}`
      : NVIDIA_IMAGE_URL;
  const resolvedModel = customModel || NVIDIA_IMAGE_MODEL;

  const cleanPrompt = prompt.trim().slice(0, 1950);
  const attempts = buildNvidiaAttemptPlan(
    targetUrl,
    resolvedModel,
    true
  );

  const deadlineAt = Date.now() + 45_000;
  let activePrompt = cleanPrompt;
  let primaryFailureReason: string | null = null;
  let lastErrorReason =
    "Não foi possível gerar uma imagem válida pela API da NVIDIA.";
  const goneUrls = new Set<string>();

  for (const spec of attempts) {
    if (goneUrls.has(spec.url)) {
      continue;
    }

    const remaining = deadlineAt - Date.now();
    if (remaining < 4_500) {
      break;
    }

    const result = await invokeSingleNvidiaAttempt({
      apiKey,
      spec,
      prompt: activePrompt,
      timeoutMs: Math.min(18_000, remaining),
    });

    if (result.ok) {
      return {
        url: result.dataUri,
        modelo: spec.modelName,
        width: result.width,
        height: result.height,
      };
    }

    if (result.statusCode === 410 || result.statusCode === 404) {
      goneUrls.add(spec.url);
    }

    if (!primaryFailureReason) {
      primaryFailureReason = result.reason;
    }
    lastErrorReason = result.reason;
    console.warn(`[NVIDIA Image][${spec.label}] rejeitado: ${result.reason}`);

    if (result.filtered) {
      activePrompt = sanitizePromptForRetry(activePrompt);
    }
  }

  throw new Error(
    primaryFailureReason && primaryFailureReason !== lastErrorReason
      ? `${primaryFailureReason} (Fallback: ${lastErrorReason})`
      : lastErrorReason
  );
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
  options: { apiKey: string; model?: string; width?: number; height?: number }
): Promise<{ url: string; model: string; width: number; height: number }> {
  const rawModel = options.model?.trim() || "";
  const model =
    rawModel.toLowerCase().includes("image") ||
    rawModel.toLowerCase().includes("dall-e")
      ? rawModel
      : "gpt-image-2.6-flare";
  const isGptImage = model.toLowerCase().startsWith("gpt-image");
  const targetRatio =
    (options.width ?? NVIDIA_IMAGE_WIDTH) /
    Math.max(1, options.height ?? NVIDIA_IMAGE_HEIGHT);

  let size: string;
  let width: number;
  let height: number;
  if (isGptImage) {
    if (targetRatio < 0.74) {
      size = "1024x1536";
      width = 1024;
      height = 1536;
    } else if (targetRatio <= 1.25) {
      size = "1024x1024";
      width = 1024;
      height = 1024;
    } else {
      size = "1536x1024";
      width = 1536;
      height = 1024;
    }
  } else {
    if (targetRatio < 0.74) {
      size = "1024x1792";
      width = 1024;
      height = 1792;
    } else if (targetRatio <= 1.25) {
      size = "1024x1024";
      width = 1024;
      height = 1024;
    } else {
      size = "1792x1024";
      width = 1792;
      height = 1024;
    }
  }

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

const POLLINATIONS_FALLBACK_MODELS = [
  "black-forest-labs/flux.2-klein-4b",
  "tongyi-mai/z-image-turbo",
] as const;

function sanitizePollinationsPathPrompt(prompt: string): string {
  const cleaned = prompt
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 1200) || "Editorial illustration";
}

function buildPollinationsAttemptPlan(
  primaryModel: string,
  width: number,
  height: number
): Array<{ label: string; model: string; width: number; height: number }> {
  const plan: Array<{
    label: string;
    model: string;
    width: number;
    height: number;
  }> = [
    {
      label: "pollinations-primary",
      model: primaryModel,
      width,
      height,
    },
  ];

  if (width !== 1024 || height !== 1024) {
    plan.push({
      label: "pollinations-square",
      model: primaryModel,
      width: 1024,
      height: 1024,
    });
  }

  for (const fallbackModel of POLLINATIONS_FALLBACK_MODELS) {
    if (fallbackModel !== primaryModel) {
      plan.push({
        label: `pollinations-${fallbackModel}`,
        model: fallbackModel,
        width: 1024,
        height: 1024,
      });
    }
  }

  return plan;
}

/**
 * Gera imagens com a API Pollinations (gen.pollinations.ai) usando
 * o modelo padrão black-forest-labs/flux.1-schnell, valida os pixels para
 * rejeitar imagens pretas/vazias e aplica fallback interno entre modelos ativos.
 */
export async function generatePollinationsImageDetailed(
  prompt: string,
  options?: {
    apiKey?: string;
    model?: string;
    baseUrl?: string;
    width?: number;
    height?: number;
  }
): Promise<NvidiaImageOutput> {
  const apiKey =
    options?.apiKey?.trim() || process.env.POLLINATIONS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "POLLINATIONS_API_KEY não configurada no servidor para gerar imagens."
    );
  }

  const baseUrl = (
    options?.baseUrl?.trim() || POLLINATIONS_IMAGE_BASE_URL
  ).replace(/\/+$/, "");
  const primaryModel = options?.model?.trim() || POLLINATIONS_IMAGE_MODEL;
  const primaryWidth = options?.width ?? POLLINATIONS_IMAGE_WIDTH;
  const primaryHeight = options?.height ?? POLLINATIONS_IMAGE_HEIGHT;
  const cleanPrompt = sanitizePollinationsPathPrompt(prompt);
  const attempts = buildPollinationsAttemptPlan(
    primaryModel,
    primaryWidth,
    primaryHeight
  );

  const deadlineAt = Date.now() + 42_000;
  let lastErrorReason =
    "Não foi possível gerar uma imagem válida pela API Pollinations.";

  for (const spec of attempts) {
    const remaining = deadlineAt - Date.now();
    if (remaining < 4_000) {
      break;
    }

    const seed = Math.floor(Math.random() * 2_147_483_646) + 1;
    const url = new URL(`${baseUrl}/${encodeURIComponent(cleanPrompt)}`);
    url.searchParams.set("model", spec.model);
    url.searchParams.set("width", String(spec.width));
    url.searchParams.set("height", String(spec.height));
    url.searchParams.set("seed", String(seed));
    url.searchParams.set("nologo", "true");

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "image/*,application/json",
        },
        signal: AbortSignal.timeout(Math.min(20_000, remaining)),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        lastErrorReason =
          "A API Pollinations demorou além do tempo limite para gerar a imagem.";
        console.warn(`[Pollinations][${spec.label}] timeout`);
        continue;
      }
      throw err;
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      lastErrorReason = `Falha na Pollinations (${response.status}): ${
        errBody.slice(0, 260) || "erro desconhecido"
      }`;
      console.warn(`[Pollinations][${spec.label}] ${lastErrorReason}`);
      if (response.status === 401 || response.status === 403) {
        break;
      }
      continue;
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.startsWith("image/")) {
      const buf = Buffer.from(await response.arrayBuffer());
      const blackCheck = isSolidBlackOrBlankImageBuffer(buf);
      if (blackCheck.blank) {
        lastErrorReason =
          blackCheck.reason ||
          "A API Pollinations devolveu uma imagem totalmente preta.";
        console.warn(`[Pollinations][${spec.label}] rejeitado: ${lastErrorReason}`);
        continue;
      }
      const cleanMime = contentType.split(";")[0].trim() || "image/png";
      return {
        url: `data:${cleanMime};base64,${buf.toString("base64")}`,
        modelo: spec.model,
        width: spec.width,
        height: spec.height,
      };
    }

    const rawText = await response.text();
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      if (isLikelyImagePayload(rawText)) {
        const uri = toImageDataUri(rawText);
        const check = inspectImageDataUri(uri);
        if (!check.valid) {
          lastErrorReason =
            check.reason ||
            "A API Pollinations devolveu uma imagem totalmente preta.";
          continue;
        }
        return {
          url: uri,
          modelo: spec.model,
          width: spec.width,
          height: spec.height,
        };
      }
    }

    if (parsedJson) {
      const extraction = extractNvidiaArtifactResult(parsedJson);
      if (extraction.image) {
        const uri = toImageDataUri(extraction.image);
        const check = inspectImageDataUri(uri);
        if (!check.valid) {
          lastErrorReason =
            check.reason ||
            "A API Pollinations devolveu uma imagem totalmente preta.";
          continue;
        }
        return {
          url: uri,
          modelo: spec.model,
          width: spec.width,
          height: spec.height,
        };
      }
    }

    lastErrorReason = `Resposta inesperada da Pollinations (${
      contentType || "sem content-type"
    }): ${rawText.slice(0, 180)}`;
    console.warn(`[Pollinations][${spec.label}] ${lastErrorReason}`);
  }

  throw new Error(lastErrorReason);
}

export async function generatePollinationsImage(
  prompt: string,
  options?: {
    apiKey?: string;
    model?: string;
    baseUrl?: string;
    width?: number;
    height?: number;
  }
): Promise<string> {
  const out = await generatePollinationsImageDetailed(prompt, options);
  return out.url;
}

function resolveGeminiImageAspectRatio(
  width?: number,
  height?: number
): "16:9" | "9:16" | "1:1" {
  const w = width ?? NVIDIA_IMAGE_WIDTH;
  const h = height ?? NVIDIA_IMAGE_HEIGHT;
  const ratio = w / Math.max(1, h);
  if (ratio > 1.35) return "16:9";
  if (ratio < 0.74) return "9:16";
  return "1:1";
}

export async function generateGeminiImageDetailed(
  prompt: string,
  options: {
    apiKey: string;
    model?: string;
    width?: number;
    height?: number;
  }
): Promise<NvidiaImageOutput> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) {
    throw new Error("Informe a sua chave Google Gemini para gerar imagens.");
  }

  const width = options.width ?? NVIDIA_IMAGE_WIDTH;
  const height = options.height ?? NVIDIA_IMAGE_HEIGHT;
  const aspectRatio = resolveGeminiImageAspectRatio(width, height);
  const requestedModel = options.model?.trim() || "gemini-3.1-flash-lite-image";

  const ai = createGeminiBetaClientWithKey(apiKey);

  try {
    const response = await ai.models.generateContent({
      model: requestedModel,
      contents: {
        parts: [{ text: prompt.slice(0, 3900) }],
      },
      config: {
        imageConfig: {
          aspectRatio,
        },
        abortSignal: AbortSignal.timeout(48_000),
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.thought) continue;
      if (part.inlineData?.data) {
        const mime = (part.inlineData.mimeType || "image/png").split(";")[0].trim();
        const uri = `data:${mime};base64,${normalizeBase64(part.inlineData.data)}`;
        const check = inspectImageDataUri(uri);
        if (!check.valid) {
          throw new Error(
            check.reason ||
              "O modelo Gemini devolveu uma imagem totalmente preta ou vazia."
          );
        }
        return {
          url: uri,
          modelo: requestedModel,
          width,
          height,
        };
      }
    }

    throw new Error(
      `O modelo Gemini (${requestedModel}) não retornou dados de imagem. Verifique se o modelo selecionado suporta geração de imagens (ex.: gemini-3.1-flash-lite-image ou gemini-nano-banana-3).`
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes("não retornou dados de imagem")) {
      throw err;
    }
    throw formatGeminiError(err, true);
  }
}

async function generateReplicateImageDetailed(
  prompt: string,
  options: { apiKey: string; model?: string; width?: number; height?: number }
): Promise<NvidiaImageOutput> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("Informe a sua chave Replicate para gerar imagens.");
  const model = options.model?.trim() || "black-forest-labs/flux-1.1-pro";
  const supportedModels = new Set([
    "black-forest-labs/flux-1.1-pro",
    "black-forest-labs/flux-schnell",
  ]);
  if (!supportedModels.has(model)) {
    throw new Error("Modelo Replicate não suportado. Use black-forest-labs/flux-1.1-pro ou black-forest-labs/flux-schnell.");
  }
  const width = options.width ?? NVIDIA_IMAGE_WIDTH;
  const height = options.height ?? NVIDIA_IMAGE_HEIGHT;
  const ratio = width / Math.max(1, height);
  const aspectRatio = ratio > 1.35 ? "16:9" : ratio < 0.74 ? "9:16" : "1:1";
  const isSchnell = model === "black-forest-labs/flux-schnell";
  const endpoint = `https://api.replicate.com/v1/models/${model}/predictions`;
  const input = isSchnell
    ? {
        prompt: prompt.slice(0, 4000),
        go_fast: true,
        megapixels: "1",
        num_outputs: 1,
        aspect_ratio: aspectRatio,
        output_format: "webp",
        output_quality: 80,
        num_inference_steps: 4,
      }
    : {
        prompt: prompt.slice(0, 4000),
        aspect_ratio: aspectRatio,
        output_format: "webp",
        output_quality: 80,
        safety_tolerance: 2,
        prompt_upsampling: true,
      };
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Prefer: "wait=40" },
    body: JSON.stringify({ input }),
    signal: AbortSignal.timeout(45_000),
  });
  const payload = (await response.json().catch(() => ({}))) as { status?: string; output?: string | string[]; error?: string; detail?: string; title?: string };
  if (!response.ok) {
    const providerMessage = payload.detail || payload.error || payload.title || "não foi possível criar a previsão.";
    throw new Error(`Replicate retornou HTTP ${response.status}: ${providerMessage}`);
  }
  if (payload.status !== "succeeded") throw new Error(`Geração Replicate terminou com estado "${payload.status || "desconhecido"}". ${payload.error || "Verifique a conta e tente novamente."}`);
  const outputUrl = Array.isArray(payload.output) ? payload.output[0] : payload.output;
  if (typeof outputUrl !== "string" || !/^https:\/\//i.test(outputUrl)) throw new Error("Replicate não devolveu um endereço de imagem válido.");
  const imageResponse = await fetch(outputUrl, { signal: AbortSignal.timeout(12_000) });
  if (!imageResponse.ok) throw new Error(`Falha ao descarregar imagem Replicate (HTTP ${imageResponse.status}).`);
  const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
  if (!imageBuffer.length || imageBuffer.length > 20 * 1024 * 1024) throw new Error("Imagem Replicate vazia ou superior a 20 MB.");
  const mime = (imageResponse.headers.get("content-type") || "image/webp").split(";")[0].trim();
  if (!mime.startsWith("image/")) throw new Error("Replicate devolveu um ficheiro que não é uma imagem.");
  const uri = `data:${mime};base64,${imageBuffer.toString("base64")}`;
  const check = inspectImageDataUri(uri);
  if (!check.valid) throw new Error(check.reason || "A imagem Replicate é inválida.");
  return { url: uri, modelo: model, width, height };
}

export async function generateImageWithProvider(
  prompt: string,
  userImageProvider?: ResolvedUserProviderCredential | null,
  options?: { width?: number; height?: number }
): Promise<{
  url: string;
  provedor: "pollinations" | "nvidia" | "openai" | "gemini" | "replicate";
  modelo: string;
  width: number;
  height: number;
  usedOwnKey: boolean;
}> {
  if (userImageProvider?.provider === "replicate") {
    // Seleção explícita: primeira e única tentativa, sem fallback para outro provedor.
    const out = await generateReplicateImageDetailed(prompt, { apiKey: userImageProvider.apiKey, model: userImageProvider.imageModel || userImageProvider.model, width: options?.width, height: options?.height });
    return { url: out.url, provedor: "replicate", modelo: out.modelo, width: out.width, height: out.height, usedOwnKey: true };
  }

  if (userImageProvider?.provider === "gemini") {
    const out = await generateGeminiImageDetailed(prompt, {
      apiKey: userImageProvider.apiKey,
      model: userImageProvider.imageModel || userImageProvider.model,
      width: options?.width,
      height: options?.height,
    });
    return {
      url: out.url,
      provedor: "gemini",
      modelo: out.modelo,
      width: out.width,
      height: out.height,
      usedOwnKey: true,
    };
  }

  if (userImageProvider?.provider === "openai") {
    const out = await generateOpenAiImage(prompt, {
      apiKey: userImageProvider.apiKey,
      model: userImageProvider.imageModel || userImageProvider.model,
      width: options?.width,
      height: options?.height,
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
      model: userImageProvider.imageModel || userImageProvider.model,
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

  // Provedor principal da plataforma: NVIDIA FLUX.3 Image Klein.
  // A chave é lida de NVIDIA_API_KEY no ambiente da Vercel; nunca é enviada ao browser.
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();
  if (!nvidiaKey) {
    throw new Error("NVIDIA_API_KEY não está configurada nas variáveis de ambiente da Vercel.");
  }
  const nvOut = await generateNvidiaImageDetailed(prompt, { apiKey: nvidiaKey });
  return {
    url: nvOut.url,
    provedor: "nvidia",
    modelo: nvOut.modelo,
    width: nvOut.width,
    height: nvOut.height,
    usedOwnKey: false,
  };
}
