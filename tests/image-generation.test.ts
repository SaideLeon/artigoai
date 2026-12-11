import assert from "node:assert/strict";
import { describe, test } from "node:test";
import zlib from "node:zlib";
import {
  extractNvidiaArtifactResult,
  generateNvidiaImageDetailed,
  inspectImageDataUri,
  isSolidBlackOrBlankImageBuffer,
} from "@/lib/image-generation";

function makePng(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number]
): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    return Buffer.concat([len, typeBuf, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((1 + stride) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + stride);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y);
      const px = rowOff + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Geração e Validação de Imagens — Prevenção de Imagens Pretas", () => {
  test("detecta PNG totalmente preto (#000000) e rejeita payload", () => {
    const blackPng = makePng(128, 128, () => [0, 0, 0]);
    const check = isSolidBlackOrBlankImageBuffer(blackPng);
    assert.equal(check.blank, true);
    assert.match(check.reason || "", /preta/i);

    const uriCheck = inspectImageDataUri(
      `data:image/png;base64,${blackPng.toString("base64")}`
    );
    assert.equal(uriCheck.valid, false);
  });

  test("detecta PNG de cor sólida uniforme sem conteúdo visual", () => {
    const uniformGray = makePng(128, 128, () => [32, 32, 32]);
    const check = isSolidBlackOrBlankImageBuffer(uniformGray);
    assert.equal(check.blank, true);
  });

  test("aceita PNG escuro com cena editorial real e variação cromática", () => {
    const nightScene = makePng(128, 128, (x, y) => [
      (x * 2) % 90,
      (y * 2) % 140,
      40 + ((x + y) % 180),
    ]);
    const check = isSolidBlackOrBlankImageBuffer(nightScene);
    assert.equal(check.blank, false);
  });

  test("rejeita artefato da NVIDIA com finishReason CONTENT_FILTERED mesmo havendo base64", () => {
    const blackPng = makePng(128, 128, () => [0, 0, 0]).toString("base64");
    const parsed = extractNvidiaArtifactResult({
      artifacts: [
        {
          base64: blackPng,
          finishReason: "CONTENT_FILTERED",
        },
      ],
    });
    assert.equal(parsed.filtered, true);
    assert.equal(parsed.image, null);
    assert.equal(parsed.finishReason, "CONTENT_FILTERED");
  });

  test("envia steps=16 e cfg_scale=1 para FLUX.3 Klein e aplica fallback quando retorna imagem preta", async () => {
    const blackPngB64 = makePng(128, 128, () => [0, 0, 0]).toString("base64");
    const realPngB64 = makePng(128, 128, (x, y) => [
      20 + (x % 180),
      80 + (y % 120),
      190,
    ]).toString("base64");

    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url, body });

      // Primeira tentativa (1344x768) simula imagem preta; segunda tentativa retorna imagem válida
      const payload =
        calls.length === 1
          ? { artifacts: [{ base64: blackPngB64, finishReason: "SUCCESS" }] }
          : { artifacts: [{ base64: realPngB64, finishReason: "SUCCESS" }] };

      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const out = await generateNvidiaImageDetailed(
        "A serene editorial botanical studio with warm sunlight",
        { apiKey: "nvapi-test-key" }
      );

      assert.equal(calls.length, 2);
      assert.equal(calls[0].body.steps, 16);
      assert.equal(calls[0].body.cfg_scale, 1);
      assert.ok(typeof calls[0].body.seed === "number");
      assert.equal(calls[1].body.width, 1024);
      assert.equal(calls[1].body.height, 1024);
      assert.ok(out.url.startsWith("data:image/png;base64,"));
      assert.equal(inspectImageDataUri(out.url).valid, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
