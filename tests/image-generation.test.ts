import assert from "node:assert/strict";
import { describe, test } from "node:test";
import zlib from "node:zlib";
import {
  extractNvidiaArtifactResult,
  generateImageWithProvider,
  generateNvidiaImageDetailed,
  generatePollinationsImageDetailed,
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
  test("usa Replicate como primeira tentativa e não recorre a outro provedor", async () => {
    const realPng = makePng(128, 128, (x, y) => [20 + (x % 180), 80 + (y % 120), 190]);
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push(url);
      if (url.includes("api.replicate.com/v1/models/black-forest-labs/flux-1.1-pro/predictions")) {
        return new Response(JSON.stringify({ status: "succeeded", output: "https://replicate.delivery/test.webp" }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url === "https://replicate.delivery/test.webp") {
        const imageBytes = new Uint8Array(realPng.length);
        imageBytes.set(realPng);
        return new Response(imageBytes.buffer, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      throw new Error(`Provedor inesperado chamado: ${url}`);
    }) as typeof fetch;

    try {
      const out = await generateImageWithProvider("Cena cinematográfica", {
        provider: "replicate", apiKey: "r8_test_token",
        model: "black-forest-labs/flux-1.1-pro",
        imageModel: "black-forest-labs/flux-1.1-pro",
        baseUrl: "https://api.replicate.com/v1",
      });
      assert.equal(out.provedor, "replicate");
      assert.equal(out.usedOwnKey, true);
      assert.equal(out.modelo, "black-forest-labs/flux-1.1-pro");
      assert.equal(calls.length, 2);
      assert.match(calls[0], /api\.replicate\.com/);
      assert.match(calls[1], /replicate\.delivery/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("suporta FLUX Schnell como modelo Replicate selecionável", async () => {
    const realPng = makePng(128, 128, (x, y) => [30 + (x % 170), 70 + (y % 150), 160]);
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body?: string }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes("/models/black-forest-labs/flux-schnell/predictions")) {
        return new Response(JSON.stringify({ status: "succeeded", output: ["https://replicate.delivery/schnell.webp"] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url === "https://replicate.delivery/schnell.webp") {
        return new Response(new Uint8Array(realPng), { status: 200, headers: { "Content-Type": "image/png" } });
      }
      throw new Error(`Provedor inesperado chamado: ${url}`);
    }) as typeof fetch;

    try {
      const out = await generateImageWithProvider("Cena rápida", {
        provider: "replicate", apiKey: "r8_test_token",
        model: "black-forest-labs/flux-schnell",
        imageModel: "black-forest-labs/flux-schnell",
        baseUrl: "https://api.replicate.com/v1",
      }, { width: 1920, height: 1080 });
      assert.equal(out.modelo, "black-forest-labs/flux-schnell");
      assert.equal(calls.length, 2);
      const input = JSON.parse(calls[0].body || "{}").input;
      assert.equal(input.go_fast, true);
      assert.equal(input.num_inference_steps, 4);
      assert.equal(input.aspect_ratio, "16:9");
      assert.equal("safety_tolerance" in input, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("preserva o detalhe HTTP 402 de crédito insuficiente da Replicate", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
      title: "Insufficient credit",
      detail: "You have insufficient credit to run this model.",
      status: 402,
    }), { status: 402, headers: { "Content-Type": "application/json" } })) as typeof fetch;

    try {
      await assert.rejects(
        () => generateImageWithProvider("Cena", {
          provider: "replicate", apiKey: "r8_test_token",
          model: "black-forest-labs/flux-1.1-pro",
          imageModel: "black-forest-labs/flux-1.1-pro",
          baseUrl: "https://api.replicate.com/v1",
        }),
        /Replicate retornou HTTP 402: You have insufficient credit/
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("não faz fallback quando o provedor Replicate selecionado falha", async () => {
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push(url);
      return new Response(JSON.stringify({ detail: "invalid token" }), { status: 401, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;

    try {
      await assert.rejects(
        () => generateImageWithProvider("Cena", {
          provider: "replicate", apiKey: "r8_invalid_token",
          model: "black-forest-labs/flux-1.1-pro",
          imageModel: "black-forest-labs/flux-1.1-pro",
          baseUrl: "https://api.replicate.com/v1",
        }),
        /Replicate retornou HTTP 401/
      );
      assert.equal(calls.length, 1);
      assert.match(calls[0], /api\.replicate\.com/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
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

  test("nunca chama endpoints descontinuados (flux.1-schnell/dev) e salta para modelos ativos quando recebe 410 ou preto", async () => {
    const blackPngB64 = makePng(128, 128, () => [0, 0, 0]).toString("base64");
    const realPngB64 = makePng(128, 128, (x, y) => [
      50 + (x % 150),
      110 + (y % 110),
      210,
    ]).toString("base64");

    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url, body });

      // Simula: primary retorna 410 (para provar skip imediato da 2a tentativa na mesma URL),
      // flux.2-klein-4b retorna preto, sd3-medium retorna imagem válida
      if (url.includes("flux-3-image-klein")) {
        return new Response(
          JSON.stringify({
            type: "about:blank",
            title: "Gone",
            status: 410,
            detail: "This endpoint has reached its end of life",
          }),
          { status: 410, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("flux.2-klein-4b")) {
        return new Response(
          JSON.stringify({ artifacts: [{ base64: blackPngB64, finishReason: "SUCCESS" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ artifacts: [{ base64: realPngB64, finishReason: "SUCCESS" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const out = await generateNvidiaImageDetailed(
        "Cinematic editorial illustration of solar engineering",
        {
          apiKey: "nvapi-test-key",
          // Simula chave BYOK da NVIDIA com defaultModel de texto
          model: "meta/llama-3.3-70b-instruct",
        }
      );

      // Nunca deve tentar endpoints flux.1 aposentados
      assert.equal(
        calls.some((c) => c.url.includes("flux.1-")),
        false
      );

      // URL que devolveu 410 deve ser chamada apenas 1 vez (skip imediato da 2a tentativa)
      assert.equal(
        calls.filter((c) => c.url.includes("flux-3-image-klein")).length,
        1
      );

      // Tentou flux.2-klein-4b com schema próprio e depois stable-diffusion-3-medium com schema SD3
      const flux2Call = calls.find((c) => c.url.includes("flux.2-klein-4b"));
      assert.ok(flux2Call);
      assert.equal(flux2Call.body.mode, "Image Generation");
      assert.equal(flux2Call.body.steps, 4);

      const sd3Call = calls.find((c) => c.url.includes("stable-diffusion-3-medium"));
      assert.ok(sd3Call);
      assert.equal(sd3Call.body.aspect_ratio, "16:9");
      assert.equal(sd3Call.body.output_format, "jpeg");
      assert.equal(sd3Call.body.cfg_scale, 5);

      assert.equal(out.modelo, "stabilityai/stable-diffusion-3-medium");
      assert.equal(inspectImageDataUri(out.url).valid, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("usa fallback sdxl-turbo com text_prompts quando SD3 também falha", async () => {
    const realPngB64 = makePng(128, 128, (x, y) => [
      80 + (x % 120),
      40 + (y % 180),
      160,
    ]).toString("base64");

    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url, body });

      if (url.includes("sdxl-turbo")) {
        return new Response(
          JSON.stringify({ artifacts: [{ base64: realPngB64, finishReason: "SUCCESS" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ detail: "Gone" }), {
        status: 410,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const out = await generateNvidiaImageDetailed("Minimalist architectural sketch", {
        apiKey: "nvapi-test-key",
      });

      const sdxlCall = calls.find((c) => c.url.includes("sdxl-turbo"));
      assert.ok(sdxlCall);
      assert.ok(Array.isArray(sdxlCall.body.text_prompts));
      assert.equal(sdxlCall.body.sampler, "K_EULER_ANCESTRAL");
      assert.equal(sdxlCall.body.steps, 4);
      assert.equal(out.modelo, "stabilityai/sdxl-turbo");
      assert.equal(inspectImageDataUri(out.url).valid, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("usa Pollinations como provedor principal com Authorization Bearer e rejeita PNG preto devolvido", async () => {
    const blackPng = makePng(128, 128, () => [0, 0, 0]);
    const realPng = makePng(128, 128, (x, y) => [
      40 + (x % 150),
      90 + (y % 140),
      200,
    ]);

    const originalFetch = globalThis.fetch;
    const prevPollinationsKey = process.env.POLLINATIONS_API_KEY;
    const prevNvidiaKey = process.env.NVIDIA_API_KEY;
    process.env.POLLINATIONS_API_KEY = "sk_test_pollinations";
    process.env.NVIDIA_API_KEY = "nvapi-should-not-be-called";

    const calls: Array<{ url: string; auth: string | null }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get("Authorization") });

      // 1a tentativa (1344x768) devolve PNG preto; 2a tentativa (1024x1024) devolve PNG válido
      const bytes = calls.length === 1 ? blackPng : realPng;
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }) as typeof fetch;

    try {
      const direct = await generatePollinationsImageDetailed("A cat in space");
      assert.equal(calls.length, 2);
      assert.equal(calls[0].auth, "Bearer sk_test_pollinations");
      assert.ok(calls[0].url.startsWith("https://gen.pollinations.ai/image/"));
      assert.ok(calls[0].url.includes("model=black-forest-labs%2Fflux.1-schnell"));
      assert.ok(calls[0].url.includes("width=1344"));
      assert.ok(calls[0].url.includes("height=768"));
      assert.ok(calls[0].url.includes("nologo=true"));
      assert.equal(inspectImageDataUri(direct.url).valid, true);

      calls.length = 0;
      const out = await generateImageWithProvider("A minimalist editorial desk");
      assert.equal(out.provedor, "pollinations");
      assert.equal(out.modelo, "black-forest-labs/flux.1-schnell");
      assert.equal(out.usedOwnKey, false);
      assert.equal(calls.some((c) => c.url.includes("nvidia.com")), false);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevPollinationsKey !== undefined) {
        process.env.POLLINATIONS_API_KEY = prevPollinationsKey;
      } else {
        delete process.env.POLLINATIONS_API_KEY;
      }
      if (prevNvidiaKey !== undefined) {
        process.env.NVIDIA_API_KEY = prevNvidiaKey;
      } else {
        delete process.env.NVIDIA_API_KEY;
      }
    }
  });

  test("aciona NVIDIA apenas como callback/fallback quando Pollinations falha", async () => {
    const realPngB64 = makePng(128, 128, (x, y) => [
      70 + (x % 160),
      130 + (y % 90),
      220,
    ]).toString("base64");

    const originalFetch = globalThis.fetch;
    const prevPollinationsKey = process.env.POLLINATIONS_API_KEY;
    const prevNvidiaKey = process.env.NVIDIA_API_KEY;
    process.env.POLLINATIONS_API_KEY = "sk_test_pollinations";
    process.env.NVIDIA_API_KEY = "nvapi-callback-test";

    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push(url);

      if (url.includes("gen.pollinations.ai")) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(
        JSON.stringify({ artifacts: [{ base64: realPngB64, finishReason: "SUCCESS" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const out = await generateImageWithProvider("Editorial solar studio");
      assert.equal(calls[0].includes("gen.pollinations.ai"), true);
      assert.equal(calls.filter((u) => u.includes("gen.pollinations.ai")).length, 1);
      assert.equal(calls.some((u) => u.includes("ai.api.nvidia.com")), true);
      assert.equal(out.provedor, "nvidia");
      assert.equal(out.usedOwnKey, false);
      assert.equal(inspectImageDataUri(out.url).valid, true);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevPollinationsKey !== undefined) {
        process.env.POLLINATIONS_API_KEY = prevPollinationsKey;
      } else {
        delete process.env.POLLINATIONS_API_KEY;
      }
      if (prevNvidiaKey !== undefined) {
        process.env.NVIDIA_API_KEY = prevNvidiaKey;
      } else {
        delete process.env.NVIDIA_API_KEY;
      }
    }
  });
});

