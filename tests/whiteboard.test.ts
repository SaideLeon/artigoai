import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import vm from "node:vm";
import { strToU8, zipSync } from "fflate";
import {
  DEFAULT_WHITEBOARD_TRACK,
  TRILHAS_CATALOG,
  WHITEBOARD_ICON_CATALOG,
  resolveWhiteboardIconName,
  sanitizeCharacterWho,
} from "@/lib/whiteboard/catalog";
import {
  buildWhiteboardPlayerHtml,
  bytesToBase64,
} from "@/lib/whiteboard/engine";
import {
  compileWhiteboardScenesToJs,
  normalizeAndValidateScenePlan,
} from "@/lib/whiteboard/scenes";
import {
  estimateWordTimestampsFromText,
  extractAudioAndSrtFromZip,
  findSpeechPauses,
  getWavDurationSeconds,
  parseSrtTimeToSeconds,
  parseSrtToWords,
  secondsToSrtTime,
  wordsToSrt,
} from "@/lib/whiteboard/srt";
import {
  encodeMonoWavBytes,
  synthesizeWhiteboardTrack,
  WHITEBOARD_PREVIEW_SAMPLE_RATE,
} from "@/lib/whiteboard/trilhas-synth";

function createMinimalWav(durationSeconds = 2, sampleRate = 8000): Uint8Array {
  const numSamples = Math.round(durationSeconds * sampleRate);
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buf);
}

describe("Whiteboard Catalog & Helpers", () => {
  test("contains 68 visual icons and 11 soundtrack options (0..10)", () => {
    assert.equal(WHITEBOARD_ICON_CATALOG.length, 68);
    assert.equal(TRILHAS_CATALOG.length, 11);
    assert.equal(TRILHAS_CATALOG[0].id, 0);
    assert.equal(TRILHAS_CATALOG[10].id, 10);
    assert.equal(DEFAULT_WHITEBOARD_TRACK, 3);
  });

  test("maps aliases and unknown icon names safely", () => {
    assert.equal(resolveWhiteboardIconName("dinheiro"), "nota");
    assert.equal(resolveWhiteboardIconName("Coração"), "heart");
    assert.equal(resolveWhiteboardIconName("robo-desconhecido-xyz"), "bulb");
  });

  test("sanitizes character descriptor tokens cleanly", () => {
    assert.equal(
      sanitizeCharacterWho("Idosa.Escura.Óculos"),
      "idosa.escura.oculos"
    );
    assert.equal(sanitizeCharacterWho("medico <script> hack"), "medico");
    assert.equal(sanitizeCharacterWho("invalidtoken"), undefined);
  });
});

describe("Whiteboard SRT & ZIP Utilities", () => {
  test("parses SRT timestamps and splits multi-word blocks proportionally", () => {
    assert.equal(parseSrtTimeToSeconds("00:01:02,345"), 62.345);
    assert.equal(secondsToSrtTime(62.345), "00:01:02,345");

    const srt = `\uFEFF1\r\n00:00:00,000 --> 00:00:01,000\r\nOi pessoal\r\n\r\n2\r\n00:00:01,500 --> 00:00:02,500\r\nTudo bem?\r\n`;
    const words = parseSrtToWords(srt);

    assert.equal(words.length, 4);
    assert.equal(words[0].w, "Oi");
    assert.equal(words[0].ini, 0);
    assert.ok(Math.abs(words[0].fim - 0.222) < 0.02);
    assert.equal(words[1].w, "pessoal");
    assert.ok(Math.abs(words[1].fim - 1.0) < 0.02);

    const pauses = findSpeechPauses(words, 0.28);
    assert.equal(pauses.length, 1);
    assert.ok(Math.abs(pauses[0].gap - 0.5) < 0.02);
    assert.ok(Math.abs(pauses[0].midpoint - 1.25) < 0.02);

    const roundTrip = wordsToSrt(words);
    assert.ok(roundTrip.includes("00:00:00,000 -->"));
    assert.ok(roundTrip.includes("Tudo"));
  });

  test("estimates word timestamps cleanly from plain text and duration", () => {
    const words = estimateWordTimestampsFromText(
      "Ganhe tempo hoje. Crie vídeos melhores!",
      8
    );
    assert.equal(words.length, 6);
    assert.ok(words[0].ini >= 0);
    assert.ok(words[words.length - 1].fim <= 8);
  });

  test("reads exact WAV duration and extracts audio + SRT from ZIP safely", () => {
    const wav = createMinimalWav(3.5, 8000);
    const wavDur = getWavDurationSeconds(wav);
    assert.ok(wavDur !== null && Math.abs(wavDur - 3.5) < 0.02);

    const zipBytes = zipSync({
      "__MACOSX/._voice.wav": strToU8("ignored"),
      "pacote/locucao.wav": wav,
      "pacote/legendas.srt": strToU8(
        "1\n00:00:00,100 --> 00:00:01,200\nTeste rápido\n"
      ),
    });

    const extracted = extractAudioAndSrtFromZip(zipBytes);
    assert.equal(extracted.audioFilename, "locucao.wav");
    assert.equal(extracted.audioMime, "audio/wav");
    assert.equal(extracted.srtFilename, "legendas.srt");
    assert.ok(extracted.srtText?.includes("Teste rápido"));

    const zipWithoutAudio = zipSync({
      "only.srt": strToU8("1\n00:00:00,000 --> 00:00:01,000\nOi\n"),
    });
    assert.throws(() => extractAudioAndSrtFromZip(zipWithoutAudio));
  });
});

describe("Whiteboard Scene Normalization, Compilation & Player HTML", () => {
  test("clamps coordinates, caps characters, compiles valid JS, and renders full player script without errors", () => {
    const rawPlan = {
      scenes: [
        {
          label: "Gancho",
          startTime: 0,
          elements: [
            { kind: "coinDrop", t: 0.1, x: 540, y: 600, size: 150 },
            {
              kind: "text",
              t: 0.3,
              d: 0.6,
              text: "Ganhe tempo real!",
              x: 9999,
              y: 1900,
              size: 100,
              color: "G",
              highlightWord: "tempo",
            },
            {
              kind: "character",
              mood: "fw",
              t: 0.8,
              x: 120,
              y: 600,
              size: 220,
              who: "adulta",
            },
            {
              kind: "character",
              mood: "fi",
              t: 1.0,
              x: 600,
              y: 600,
              size: 220,
              who: "medico",
            },
            {
              kind: "character",
              mood: "ft",
              t: 1.2,
              x: 800,
              y: 600,
              size: 220,
              who: "idosa",
            },
          ],
        },
        {
          label: "Fecho </script>",
          startTime: 4.5,
          elements: [
            {
              kind: "icon",
              name: "inexistente",
              t: 4.8,
              d: 0.5,
              x: 400,
              y: 500,
              size: 240,
              color: "BL",
            },
            {
              kind: "box",
              t: 5.2,
              d: 0.4,
              x: 200,
              y: 800,
              w: 680,
              h: 160,
              pulse: true,
            },
            {
              kind: "cursor",
              t0: 5.5,
              t1: 6.8,
              x0: 820,
              y0: 1200,
              x1: 540,
              y1: 880,
            },
          ],
        },
      ],
      transitions: ["z"],
      keywords: ["tempo", "vídeo", "tempo"],
      post: {
        titulo: "Como ganhar tempo gravando vídeos whiteboard em 1 minuto",
        descricao: "Veja na prática como funciona.\nSalve para testar depois.",
        hashtags: ["#Whiteboard", "Dicas Rápidas", "vídeo", "shorts"],
      },
    };

    const plan = normalizeAndValidateScenePlan(rawPlan, 9.5);
    assert.equal(plan.scenes.length, 2);
    assert.equal(plan.scenes[0].startTime, 0);

    const charElements = plan.scenes[0].elements.filter(
      (e) => e.kind === "character"
    );
    assert.equal(charElements.length, 2);

    const textEl = plan.scenes[0].elements.find((e) => e.kind === "text");
    assert.ok(textEl && textEl.kind === "text");
    assert.ok(textEl.x <= 990);
    assert.ok(textEl.y <= 1480);

    const iconEl = plan.scenes[1].elements.find((e) => e.kind === "icon");
    assert.ok(iconEl && iconEl.kind === "icon");
    assert.equal(iconEl.name, "bulb");

    assert.ok(plan.post.hashtags.includes("#whiteboard"));
    assert.ok(plan.post.hashtags.includes("#dicasrapidas"));
    assert.ok(plan.post.hashtags.includes("#video"));

    const scenesCode = compileWhiteboardScenesToJs(plan);
    assert.ok(scenesCode.includes("const CUT=[0,4.5,DUR];"));
    assert.ok(scenesCode.includes("const SCN=[s0,s1];"));
    assert.ok(!scenesCode.includes("</script>"));

    const wav = createMinimalWav(2);
    const words = parseSrtToWords(
      "1\n00:00:00,000 --> 00:00:02,000\nOi mundo\n",
      9.5
    );
    const html = buildWhiteboardPlayerHtml({
      title: "Meu Vídeo <Teste>",
      slug: "meu-video-teste",
      durationSeconds: 9.5,
      words,
      audioBase64: bytesToBase64(wav),
      scenesCode,
      trackNumber: 5,
      theme: "dark",
    });

    assert.ok(html.includes('<html lang="pt-BR" data-theme="dark">'));
    assert.ok(html.includes("<title>Meu Vídeo &lt;Teste&gt;</title>"));
    assert.ok(html.includes("TRK=5;"));
    assert.ok(html.includes('"meu-video-teste-legendas.srt"'));
    assert.ok(!html.includes("window.claude"));
    assert.ok(!html.includes("blog_lucrativo."));
    assert.ok(!html.includes("__DUR__"));
    assert.ok(!html.includes("__TRACK__"));
    assert.ok(html.includes("classList.toggle('on',capOn)"));

    // Simulate full HTML <script> execution via harness sandbox (syntax + render loop + bed audio)
    const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1]);
    const noop: unknown = new Proxy(function () {}, {
      get: (_t, p) => (p === Symbol.toPrimitive ? () => 0 : noop),
      apply: () => noop,
      construct: () => noop as object,
      set: () => true,
    });
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) =>
          p === "measureText"
            ? (s: string) => ({ width: String(s).length * 28 })
            : p === "createLinearGradient"
            ? () => ({ addColorStop() {} })
            : noop,
        set: () => true,
      }
    );
    const el = new Proxy(
      {},
      {
        get: (_t, p) =>
          p === "getContext" ? () => ctx : p === "value" ? 0 : noop,
        set: () => true,
      }
    );
    class FakeAC {
      constructor() {
        return new Proxy(
          {},
          {
            get: (_t, p) =>
              p === "createBuffer"
                ? () => ({ copyToChannel() {} })
                : p === "currentTime"
                ? 0
                : p === "decodeAudioData"
                ? () => new Promise(() => {})
                : noop,
            set: () => true,
          }
        );
      }
    }
    const sandboxWindow: Record<string, unknown> = { AudioContext: FakeAC };
    sandboxWindow.window = sandboxWindow;
    const sandbox = {
      document: {
        createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }),
        getElementById: () => el,
      },
      window: sandboxWindow,
      atob,
      Uint8Array,
      Float32Array,
      Float64Array,
      Math,
      JSON,
      requestAnimationFrame: () => {},
      console,
      Array,
      Number,
      String,
      RegExp,
      Promise,
      Blob: function () {},
      URL: {},
    };
    vm.runInNewContext(
      `${scriptMatch[1]}\n;for(let t=0;t<=DUR;t+=0.5){render(t);}const bed=mkBed();if(!bed)throw new Error('bed fail');`,
      sandbox
    );
  });

  test("guarantees instant t=0 opening, anti-gap spoken-word illustrations, expanded styles, and dynamic pen colors", () => {
    const spokenWords = estimateWordTimestampsFromText(
      "Ganhe mais tempo criando artigos com inteligência artificial e aumentando seu lucro rápido hoje mesmo",
      10
    );

    const sparsePlan = {
      scenes: [
        {
          label: "Introdução",
          startTime: 0,
          elements: [
            // Intentionally late start (1.4s) & text-only so normalizer must pull forward,
            // inject illustration at t=0, and fill the long gap across 10s of speech!
            {
              kind: "text",
              t: 1.4,
              d: 0.5,
              text: "Ganhe tempo real",
              x: 540,
              y: 400,
              size: 86,
              color: "PR",
              highlightWord: "tempo",
            },
            {
              kind: "ellipse",
              t: 2.0,
              d: 0.5,
              cx: 540,
              cy: 800,
              rx: 200,
              ry: 120,
              color: "OR",
              fill: "rgba(255,237,213,0.65)",
            },
            {
              kind: "path",
              t: 2.6,
              d: 0.5,
              strokes: [
                [
                  [300, 1200],
                  [540, 1140],
                  [780, 1200],
                ],
              ],
              color: "TL",
            },
          ],
        },
      ],
      transitions: [],
      keywords: ["tempo", "lucro"],
      post: {
        titulo: "Teste dinâmico",
        descricao: "Descrição teste",
        hashtags: ["teste"],
      },
    };

    const plan = normalizeAndValidateScenePlan(sparsePlan, 10, spokenWords);
    const els = plan.scenes[0].elements;

    // 1. Must start drawing immediately near t = 0
    const earliestT = Math.min(
      ...els.map((e) => (e.kind === "cursor" ? e.t0 : e.t))
    );
    assert.ok(earliestT <= 0.18, `Expected t=0 hook, got earliestT=${earliestT}`);

    // 2. Anti-gap enrichment must inject semantic illustrations synced across the 10s speech
    const timestamps = els
      .map((e) => (e.kind === "cursor" ? e.t0 : e.t))
      .sort((a, b) => a - b);
    for (let i = 0; i < timestamps.length - 1; i++) {
      assert.ok(
        timestamps[i + 1] - timestamps[i] <= 2.3,
        `Detected visual gap > 2.3s between ${timestamps[i]} and ${timestamps[i + 1]}`
      );
    }
    assert.ok(els.some((e) => e.kind === "icon"));
    assert.ok(els.some((e) => e.kind === "ellipse"));
    assert.ok(els.some((e) => e.kind === "path"));

    const scenesCode = compileWhiteboardScenesToJs(plan);
    const html = buildWhiteboardPlayerHtml({
      title: "Dynamic Pen Test",
      durationSeconds: 10,
      words: spokenWords,
      audioBase64: bytesToBase64(createMinimalWav(2)),
      scenesCode,
      trackNumber: 2,
    });

    const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1]);
    const noop: unknown = new Proxy(function () {}, {
      get: (_t, p) => (p === Symbol.toPrimitive ? () => 0 : noop),
      apply: () => noop,
      construct: () => noop as object,
      set: () => true,
    });
    const ctx = new Proxy(
      {},
      {
        get: (_t, p) =>
          p === "measureText"
            ? (s: string) => ({ width: String(s).length * 28 })
            : p === "createLinearGradient"
            ? () => ({ addColorStop() {} })
            : noop,
        set: () => true,
      }
    );
    const el = new Proxy(
      {},
      {
        get: (_t, p) =>
          p === "getContext" ? () => ctx : p === "value" ? 0 : noop,
        set: () => true,
      }
    );
    class FakeAC {
      constructor() {
        return new Proxy(
          {},
          {
            get: (_t, p) =>
              p === "createBuffer"
                ? () => ({ copyToChannel() {} })
                : p === "currentTime"
                ? 0
                : p === "decodeAudioData"
                ? () => new Promise(() => {})
                : noop,
            set: () => true,
          }
        );
      }
    }
    const sandboxWindow: Record<string, unknown> = { AudioContext: FakeAC };
    sandboxWindow.window = sandboxWindow;
    const sandbox = {
      document: {
        createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }),
        getElementById: () => el,
      },
      window: sandboxWindow,
      atob,
      Uint8Array,
      Float32Array,
      Float64Array,
      Math,
      JSON,
      requestAnimationFrame: () => {},
      console,
      Array,
      Number,
      String,
      RegExp,
      Promise,
      Set,
      Blob: function () {},
      URL: {},
      seenPenColors: [] as string[],
    };

    vm.runInNewContext(
      `${scriptMatch[1]}\n;const cols=new Set();for(let t=0;t<=DUR;t+=0.08){render(t);if(pen&&penCol)cols.add(penCol);}seenPenColors=Array.from(cols);`,
      sandbox
    );

    assert.ok(
      sandbox.seenPenColors.length >= 3,
      `Expected pen to dynamically switch >= 3 distinct colors, got: ${JSON.stringify(
        sandbox.seenPenColors
      )}`
    );
  });
});

describe("Studio Integration & API Wiring", () => {
  test("registers Ohóna vídeo (hybrid) as sole video tab in NavTab, Sidebar, and ArticleStudioApp", () => {
    const typesSrc = fs.readFileSync(
      path.join(process.cwd(), "lib/types.ts"),
      "utf8"
    );
    const sidebarSrc = fs.readFileSync(
      path.join(process.cwd(), "components/Sidebar.tsx"),
      "utf8"
    );
    const studioSrc = fs.readFileSync(
      path.join(process.cwd(), "components/ArticleStudioApp.tsx"),
      "utf8"
    );
    const ohonaSrc = fs.readFileSync(
      path.join(process.cwd(), "components/HybridVideoWorkspace.tsx"),
      "utf8"
    );

    assert.ok(typesSrc.includes('"hybrid"'));
    assert.ok(!typesSrc.includes('"video"'));
    assert.ok(!typesSrc.includes('"kinetic"'));
    assert.ok(sidebarSrc.includes('id: "hybrid"'));
    assert.ok(sidebarSrc.includes("Ohóna vídeo"));
    assert.ok(!sidebarSrc.includes("Vídeo Whiteboard"));
    assert.ok(!sidebarSrc.includes("Kinetic Typography"));
    assert.ok(studioSrc.includes('activeTab === "hybrid"'));
    assert.ok(studioSrc.includes("<HybridVideoWorkspace"));
    assert.ok(!studioSrc.includes("<WhiteboardVideoWorkspace"));
    assert.ok(!studioSrc.includes("<KineticTypographyWorkspace"));
    assert.ok(ohonaSrc.includes("Ohóna vídeo"));
    assert.ok(ohonaSrc.includes("pendingExternalPackage"));
    assert.ok(ohonaSrc.includes("/api/whiteboard/transcribe"));
  });

  test("includes BYOK & quota checks on whiteboard generate route", () => {
    const genRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/whiteboard/generate/route.ts"),
      "utf8"
    );
    assert.ok(genRoute.includes("resolveUserRuntimeKeysForRequest"));
    assert.ok(genRoute.includes("enforceGenerationQuota"));
    assert.ok(genRoute.includes("normalizeAndValidateScenePlan"));
    assert.ok(genRoute.includes("compileWhiteboardScenesToJs"));
    assert.ok(genRoute.includes("timeoutMs"));
    assert.ok(genRoute.includes("isProviderTimeoutError"));

    const transcribeRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/whiteboard/transcribe/route.ts"),
      "utf8"
    );
    assert.ok(transcribeRoute.includes("timeout: 26_000"));
    assert.ok(transcribeRoute.includes("AbortSignal.timeout"));
    assert.ok(transcribeRoute.includes("isProviderTimeoutError"));
  });

  test("soundtrack preview uses pure TypeScript synthesis with zero eval or new Function (CSP-safe)", () => {
    const previewSrc = fs.readFileSync(
      path.join(process.cwd(), "lib/whiteboard/audio-preview.ts"),
      "utf8"
    );
    const synthSrc = fs.readFileSync(
      path.join(process.cwd(), "lib/whiteboard/trilhas-synth.ts"),
      "utf8"
    );

    assert.ok(!/\bnew\s+Function\s*\(/.test(previewSrc));
    assert.ok(!/\beval\s*\(/.test(previewSrc));
    assert.ok(!/\bnew\s+Function\s*\(/.test(synthSrc));
    assert.ok(!/\beval\s*\(/.test(synthSrc));

    const silent = synthesizeWhiteboardTrack(0, 2, WHITEBOARD_PREVIEW_SAMPLE_RATE);
    assert.equal(silent.length, WHITEBOARD_PREVIEW_SAMPLE_RATE * 2);
    assert.equal(silent.some((v) => v !== 0), false);

    for (let trackId = 1; trackId <= 10; trackId++) {
      const pcm = synthesizeWhiteboardTrack(trackId, 2.5, WHITEBOARD_PREVIEW_SAMPLE_RATE);
      assert.ok(pcm.length >= WHITEBOARD_PREVIEW_SAMPLE_RATE * 2.5);
      let maxAbs = 0;
      for (let i = 0; i < pcm.length; i++) {
        assert.ok(Number.isFinite(pcm[i]), `Track ${trackId} produced non-finite sample`);
        const a = Math.abs(pcm[i]);
        if (a > maxAbs) maxAbs = a;
      }
      assert.ok(maxAbs > 0.05 && maxAbs <= 0.85, `Track ${trackId} peak out of range: ${maxAbs}`);
    }

    const samplePcm = synthesizeWhiteboardTrack(3, 2, WHITEBOARD_PREVIEW_SAMPLE_RATE);
    const wavBytes = encodeMonoWavBytes(samplePcm, WHITEBOARD_PREVIEW_SAMPLE_RATE);
    const parsedDur = getWavDurationSeconds(wavBytes);
    assert.ok(parsedDur !== null && parsedDur >= 2);
  });
});
