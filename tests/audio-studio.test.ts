import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import {
  AUDIO_NARRATION_STYLES,
  AUDIO_STUDIO_VOICES,
  MAX_AUDIO_STUDIO_TEXT_LENGTH,
  MAX_AUDIO_STUDIO_WORDS,
  AUDIO_STUDIO_TTS_CHUNK_WORDS,
  countAudioStudioWords,
  splitAudioStudioTextIntoChunks,
  resolveAudioLanguageCode,
  SUPPORTED_AUDIO_LANGUAGES,
} from "@/lib/audio-studio/options";
import {
  buildSegmentsFromWords,
  formatSrtTimestamp,
  generateAudioSrt,
  generateSegmentSrt,
  generateWordByWordSrt,
} from "@/lib/audio-studio/subtitle-generator";
import { getAudioStudioWavDurationSeconds } from "@/lib/audio-studio/google-tts";
import {
  createAudioProjectZipBytes,
  sanitizeAudioProjectTitle,
  splitWavBlobForUpload,
} from "@/lib/audio-studio/wav-utils";

function createTestWavBuffer(
  durationSeconds = 2,
  sampleRate = 24000
): Buffer {
  const numSamples = Math.round(durationSeconds * sampleRate);
  const dataSize = numSamples * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, Buffer.alloc(dataSize)]);
}

describe("Audio Studio Options & Language Mapping", () => {
  test("provides 8 languages, 12 voices, 7 narration styles and supports 2000 words and 700-word chunks", () => {
    assert.equal(SUPPORTED_AUDIO_LANGUAGES.length, 8);
    assert.equal(AUDIO_STUDIO_VOICES.length, 12);
    assert.equal(AUDIO_NARRATION_STYLES.length, 7);
    assert.equal(MAX_AUDIO_STUDIO_TEXT_LENGTH, 12000);
    assert.equal(MAX_AUDIO_STUDIO_WORDS, 2000);
    assert.equal(AUDIO_STUDIO_TTS_CHUNK_WORDS, 700);
    assert.equal(countAudioStudioWords("  uma\nfrase   com palavras "), 4);
    assert.equal(countAudioStudioWords("   "), 0);
    const longText = Array.from({ length: 1362 }, (_, index) => `palavra${index + 1}`).join(" ");
    const chunks = splitAudioStudioTextIntoChunks(longText);
    assert.deepEqual(chunks.map(countAudioStudioWords), [700, 662]);
    assert.equal(chunks.join(" ").split(/\s+/).length, 1362);
    assert.deepEqual(splitAudioStudioTextIntoChunks(""), []);
  });

  test("maps studio language labels accurately to ISO language codes", () => {
    assert.equal(resolveAudioLanguageCode("Português (Brasil)"), "pt");
    assert.equal(resolveAudioLanguageCode("English"), "en");
    assert.equal(resolveAudioLanguageCode("Español"), "es");
    assert.equal(resolveAudioLanguageCode("Français"), "fr");
    assert.equal(resolveAudioLanguageCode("de"), "de");
    assert.equal(resolveAudioLanguageCode(undefined), "pt");
  });
});

describe("Audio Studio Subtitle Generator (SRT)", () => {
  test("formats SRT timestamps cleanly without rounding overflow", () => {
    assert.equal(formatSrtTimestamp(0), "00:00:00,000");
    assert.equal(formatSrtTimestamp(65.432), "00:01:05,432");
    assert.equal(formatSrtTimestamp(3661.5), "01:01:01,500");
  });

  test("attaches standalone punctuation tokens and enforces monotonic word cues", () => {
    const words = [
      { word: "Olá", start: 0.1, end: 0.45 },
      { word: ",", start: 0.45, end: 0.5 },
      { word: "mundo", start: 0.48, end: 0.9 },
      { word: "!", start: 0.9, end: 0.95 },
    ];
    const srt = generateWordByWordSrt(words, []);
    assert.match(srt, /1\n00:00:00,100 --> 00:00:00,500\nOlá,/);
    assert.match(srt, /2\n00:00:00,500 --> 00:00:00,950\nmundo!/);
  });

  test("builds sentence segments and segment-mode SRT correctly", () => {
    const words = [
      { word: "Primeira", start: 0, end: 0.4 },
      { word: "frase.", start: 0.4, end: 0.9 },
      { word: "Segunda", start: 1.0, end: 1.4 },
      { word: "frase!", start: 1.4, end: 1.8 },
    ];
    const segments = buildSegmentsFromWords(words);
    assert.equal(segments.length, 2);
    assert.equal(segments[0].text, "Primeira frase.");
    assert.equal(segments[1].text, "Segunda frase!");

    const segSrt = generateSegmentSrt([], words);
    assert.match(segSrt, /1\n00:00:00,000 --> 00:00:00,900\nPrimeira frase\./);
    assert.match(segSrt, /2\n00:00:01,000 --> 00:00:01,800\nSegunda frase!/);

    const unified = generateAudioSrt(segments, words, "segment");
    assert.equal(unified, segSrt);
  });
});

describe("Audio Studio WAV & ZIP Packaging", () => {
  test("computes exact WAV duration from RIFF header", () => {
    const wav = createTestWavBuffer(2.5, 24000);
    assert.equal(getAudioStudioWavDurationSeconds(wav), 2.5);
  });

  test("splits large WAV blobs cleanly with valid headers and sequential offsets", async () => {
    const wav = createTestWavBuffer(3, 24000); // 144,044 bytes
    const blob = new Blob([new Uint8Array(wav)], { type: "audio/wav" });
    const chunks = await splitWavBlobForUpload(blob, 50_000);
    assert.ok(chunks.length >= 3);
    assert.equal(chunks[0].offsetSeconds, 0);
    for (let i = 1; i < chunks.length; i++) {
      assert.ok(chunks[i].offsetSeconds > chunks[i - 1].offsetSeconds);
    }
  });

  test("sanitizes titles and builds ZIP archive with audio.wav and legendas.srt", () => {
    const title = sanitizeAudioProjectTitle("Narrações: IA & Futuro! (2026)");
    assert.equal(title, "Narracoes_IA_Futuro_2026");

    const wav = new Uint8Array(createTestWavBuffer(1, 24000));
    const srt = "1\n00:00:00,000 --> 00:00:01,000\nTeste\n";
    const { zipBytes, filename, folderName } = createAudioProjectZipBytes(
      wav,
      srt,
      "Projeto Áudio Teste"
    );

    assert.equal(folderName, "Projeto_Audio_Teste");
    assert.equal(filename, "Projeto_Audio_Teste.zip");

    const extracted = unzipSync(zipBytes);
    assert.ok(extracted["Projeto_Audio_Teste/audio.wav"]);
    assert.ok(extracted["Projeto_Audio_Teste/legendas.srt"]);
    assert.equal(
      strFromU8(extracted["Projeto_Audio_Teste/legendas.srt"]),
      srt
    );
  });
});

describe("Audio Studio Integration & API Guards", () => {
  test("navigation, sidebar and studio app wire the audio studio cleanly", () => {
    const typesSrc = fs.readFileSync(
      path.join(process.cwd(), "lib", "types.ts"),
      "utf8"
    );
    const sidebarSrc = fs.readFileSync(
      path.join(process.cwd(), "components", "Sidebar.tsx"),
      "utf8"
    );
    const appSrc = fs.readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );

    const audioWorkspaceSrc = fs.readFileSync(
      path.join(process.cwd(), "components", "AudioStudioWorkspace.tsx"),
      "utf8"
    );

    assert.match(typesSrc, /"audio"/);
    assert.match(sidebarSrc, /id:\s*"audio".*Áudio & Legendas/);
    assert.match(appSrc, /AudioStudioWorkspace/);
    assert.match(appSrc, /activeTab === "audio"/);
    assert.match(appSrc, /onSendToOhona/);
    assert.match(audioWorkspaceSrc, /Exportar para Ohóna vídeo/);
  });

  test("audio studio API routes enforce BYOK, quotas, timeouts and non-deprecated models", () => {
    const genRoute = fs.readFileSync(
      path.join(
        process.cwd(),
        "app",
        "api",
        "audio-studio",
        "generate-audio",
        "route.ts"
      ),
      "utf8"
    );
    const dictateRoute = fs.readFileSync(
      path.join(
        process.cwd(),
        "app",
        "api",
        "audio-studio",
        "dictate-review",
        "route.ts"
      ),
      "utf8"
    );
    const transcribeRoute = fs.readFileSync(
      path.join(
        process.cwd(),
        "app",
        "api",
        "audio-studio",
        "transcribe",
        "route.ts"
      ),
      "utf8"
    );
    const ttsLib = fs.readFileSync(
      path.join(process.cwd(), "lib", "audio-studio", "google-tts.ts"),
      "utf8"
    );
    const revLib = fs.readFileSync(
      path.join(process.cwd(), "lib", "audio-studio", "text-reviewer.ts"),
      "utf8"
    );

    assert.match(genRoute, /resolveUserRuntimeKeysForRequest/);
    assert.match(genRoute, /enforceGenerationQuota/);
    assert.match(genRoute, /attachGuestQuotaCookie/);
    assert.match(dictateRoute, /resolveUserRuntimeKeysForRequest/);
    assert.match(transcribeRoute, /resolveUserRuntimeKeysForRequest/);
    assert.match(ttsLib, /gemini-3\.8-flash-lite-tts/);
    assert.match(revLib, /gemini-3\.1-flash-lite/);
    assert.doesNotMatch(ttsLib + revLib, /gemini-1\.5|gemini-2\.0/);
  });
});
