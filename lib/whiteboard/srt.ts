import { unzipSync } from "fflate";

export type WhiteboardWord = {
  w: string;
  ini: number;
  fim: number;
};

export type WhiteboardPause = {
  start: number;
  end: number;
  gap: number;
  midpoint: number;
  isSentenceEnd: boolean;
  afterWord: string;
};

export const WHITEBOARD_AUDIO_EXTENSIONS = new Set([
  "wav",
  "mp3",
  "m4a",
  "ogg",
  "opus",
  "aac",
  "flac",
  "webm",
]);

export const MAX_ZIP_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_ZIP_ENTRIES = 250;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // 80 MB zip-bomb cap

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function parseSrtTimeToSeconds(raw: string): number {
  const cleaned = raw.trim();
  const match = cleaned.match(
    /^(\d{1,3}):(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?$/
  );
  if (!match) {
    throw new Error(`Timestamp SRT inválido: "${raw}"`);
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  const msStr = (match[4] ?? "0").padEnd(3, "0").slice(0, 3);
  const ms = Number(msStr);
  return round3(h * 3600 + m * 60 + s + ms / 1000);
}

export function secondsToSrtTime(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(safeMs / 3600000);
  const m = Math.floor(safeMs / 60000) % 60;
  const s = Math.floor(safeMs / 1000) % 60;
  const ms = safeMs % 1000;
  return (
    String(h).padStart(2, "0") +
    ":" +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0") +
    "," +
    String(ms).padStart(3, "0")
  );
}

export function parseSrtToWords(
  srtText: string,
  maxDurationSeconds?: number
): WhiteboardWord[] {
  const clean = srtText.replace(/^\uFEFF/, "").replace(/\r/g, "").trim();
  if (!clean) return [];

  const blocks = clean.split(/\n\s*\n/);
  const wordsOut: WhiteboardWord[] = [];

  for (const blk of blocks) {
    const lines = blk
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx === -1) continue;

    const arrowLine = lines[arrowIdx];
    const parts = arrowLine.split("-->");
    if (parts.length < 2) continue;

    let ini: number;
    let fim: number;
    try {
      ini = parseSrtTimeToSeconds(parts[0].trim().split(/\s+/)[0]);
      fim = parseSrtTimeToSeconds(parts[1].trim().split(/\s+/)[0]);
    } catch {
      continue;
    }

    if (fim < ini) {
      const tmp = ini;
      ini = fim;
      fim = tmp;
    }

    const textTokens = lines
      .slice(arrowIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (textTokens.length === 0) continue;

    if (textTokens.length === 1) {
      wordsOut.push({
        w: textTokens[0],
        ini: round3(ini),
        fim: round3(Math.max(ini + 0.04, fim)),
      });
    } else {
      const totalChars = textTokens.reduce((acc, w) => acc + Math.max(1, w.length), 0);
      const span = Math.max(0.08 * textTokens.length, fim - ini);
      let cursor = ini;
      for (const word of textTokens) {
        const share = (span * Math.max(1, word.length)) / totalChars;
        const nextCursor = cursor + share;
        wordsOut.push({
          w: word,
          ini: round3(cursor),
          fim: round3(nextCursor),
        });
        cursor = nextCursor;
      }
    }
  }

  return clampWordsToDuration(wordsOut, maxDurationSeconds);
}

export function clampWordsToDuration(
  words: WhiteboardWord[],
  maxDurationSeconds?: number
): WhiteboardWord[] {
  const sorted = [...words]
    .filter((item) => item && typeof item.w === "string" && item.w.trim().length > 0)
    .map((item) => ({
      w: item.w.trim(),
      ini: Math.max(0, round3(Number(item.ini) || 0)),
      fim: Math.max(0, round3(Number(item.fim) || 0)),
    }))
    .sort((a, b) => a.ini - b.ini);

  if (typeof maxDurationSeconds !== "number" || !Number.isFinite(maxDurationSeconds)) {
    return sorted.map((w) => ({
      ...w,
      fim: Math.max(w.ini + 0.04, w.fim),
    }));
  }

  const dur = Math.max(0.5, round3(maxDurationSeconds));
  return sorted
    .filter((w) => w.ini < dur)
    .map((w) => ({
      w: w.w,
      ini: round3(Math.min(w.ini, dur)),
      fim: round3(Math.min(Math.max(w.ini + 0.04, w.fim), dur)),
    }));
}

export function wordsToSrt(words: WhiteboardWord[]): string {
  return words
    .map(
      (p, i) =>
        `${i + 1}\n${secondsToSrtTime(p.ini)} --> ${secondsToSrtTime(p.fim)}\n${p.w}\n`
    )
    .join("\n");
}

export function findSpeechPauses(
  words: WhiteboardWord[],
  minGapSeconds = 0.28
): WhiteboardPause[] {
  const pauses: WhiteboardPause[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    const a = words[i];
    const b = words[i + 1];
    const gap = round3(b.ini - a.fim);
    if (gap >= minGapSeconds) {
      pauses.push({
        start: round3(a.fim),
        end: round3(b.ini),
        gap,
        midpoint: round3((a.fim + b.ini) / 2),
        isSentenceEnd: /[.?!…]$/.test(a.w),
        afterWord: a.w,
      });
    }
  }
  return pauses;
}

export function segmentsToWordTimestamps(
  segments: Array<{ text?: string; start?: number; end?: number }>,
  maxDurationSeconds?: number
): WhiteboardWord[] {
  const out: WhiteboardWord[] = [];
  for (const seg of segments) {
    const text = (seg.text ?? "").trim();
    if (!text) continue;
    const ini = Math.max(0, Number(seg.start ?? 0));
    const fim = Math.max(ini + 0.2, Number(seg.end ?? ini + 0.8));
    const tokens = text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    if (tokens.length === 1) {
      out.push({ w: tokens[0], ini: round3(ini), fim: round3(fim) });
      continue;
    }
    const totalChars = tokens.reduce((acc, w) => acc + Math.max(1, w.length), 0);
    const span = Math.max(0.08 * tokens.length, fim - ini);
    let cursor = ini;
    for (const token of tokens) {
      const share = (span * Math.max(1, token.length)) / totalChars;
      const next = cursor + share;
      out.push({ w: token, ini: round3(cursor), fim: round3(next) });
      cursor = next;
    }
  }
  return clampWordsToDuration(out, maxDurationSeconds);
}

export function estimateWordTimestampsFromText(
  text: string,
  durationSeconds: number
): WhiteboardWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalDur = Math.max(1, durationSeconds);
  // Leave small 0.15s breathing margin at start and end when audio >= 2s
  const startOffset = totalDur >= 2 ? 0.15 : 0;
  const endOffset = totalDur >= 2 ? totalDur - 0.15 : totalDur;
  const usableSpan = Math.max(0.5, endOffset - startOffset);

  const weights = tokens.map((w) => {
    const base = Math.max(2, w.replace(/[.,?!:;…]/g, "").length);
    const punctPause = /[.?!]$/.test(w) ? 4.5 : /[,;:]$/.test(w) ? 2 : 0;
    return { wordLen: base, pauseWeight: punctPause };
  });

  const totalWeight = weights.reduce(
    (acc, item) => acc + item.wordLen + item.pauseWeight,
    0
  );

  const out: WhiteboardWord[] = [];
  let cursor = startOffset;
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    const item = weights[i];
    const wordDur = (usableSpan * item.wordLen) / totalWeight;
    const pauseDur = (usableSpan * item.pauseWeight) / totalWeight;
    out.push({
      w,
      ini: round3(cursor),
      fim: round3(cursor + wordDur),
    });
    cursor += wordDur + pauseDur;
  }

  return clampWordsToDuration(out, totalDur);
}

export function inferAudioMimeType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "wav":
      return "audio/wav";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "ogg":
    case "opus":
      return "audio/ogg";
    case "aac":
      return "audio/aac";
    case "flac":
      return "audio/flac";
    case "webm":
      return "audio/webm";
    default:
      return "audio/mpeg";
  }
}

export function getWavDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== "RIFF" || wave !== "WAVE") return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === "fmt " && chunkSize >= 16 && payloadStart + 16 <= bytes.length) {
      byteRate = view.getUint32(payloadStart + 8, true);
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, bytes.length - payloadStart);
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (byteRate > 0 && dataSize > 0) {
    return round3(dataSize / byteRate);
  }
  return null;
}

export type ExtractedZipMedia = {
  audioBytes: Uint8Array;
  audioFilename: string;
  audioMime: string;
  srtText: string | null;
  srtFilename: string | null;
};

export function extractAudioAndSrtFromZip(zipBytes: Uint8Array): ExtractedZipMedia {
  if (zipBytes.length === 0) {
    throw new Error("O arquivo ZIP está vazio.");
  }
  if (zipBytes.length > MAX_ZIP_BYTES) {
    throw new Error("O arquivo ZIP excede o limite de 25 MB.");
  }

  let entryCount = 0;
  let totalUncompressed = 0;

  const files = unzipSync(zipBytes, {
    filter(file) {
      entryCount += 1;
      if (entryCount > MAX_ZIP_ENTRIES) {
        throw new Error("O ZIP contém demasiados ficheiros internos.");
      }
      totalUncompressed += file.originalSize || 0;
      if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error("O conteúdo extraído do ZIP excede o limite de 80 MB.");
      }
      const lower = file.name.toLowerCase();
      if (
        !file.name ||
        file.name.endsWith("/") ||
        lower.startsWith("__macosx/") ||
        lower.includes("/__macosx/") ||
        file.name.includes("..")
      ) {
        return false;
      }
      const ext = lower.split(".").pop() ?? "";
      return WHITEBOARD_AUDIO_EXTENSIONS.has(ext) || ext === "srt";
    },
  });

  const sortedNames = Object.keys(files).sort((a, b) => a.localeCompare(b));
  const audioName = sortedNames.find((name) => {
    const ext = name.toLowerCase().split(".").pop() ?? "";
    return WHITEBOARD_AUDIO_EXTENSIONS.has(ext);
  });

  if (!audioName) {
    throw new Error(
      "Nenhum áudio suportado (.wav, .mp3, .m4a, .ogg, .opus, .aac, .flac, .webm) foi encontrado no ZIP."
    );
  }

  const srtName =
    sortedNames.find((name) => name.toLowerCase().endsWith(".srt")) ?? null;

  const audioBytes = files[audioName];
  if (!audioBytes || audioBytes.length === 0) {
    throw new Error("O arquivo de áudio dentro do ZIP está vazio.");
  }

  let srtText: string | null = null;
  if (srtName && files[srtName]) {
    srtText = new TextDecoder("utf-8").decode(files[srtName]);
  }

  const baseAudioName = audioName.split("/").pop() || "locucao.mp3";
  const baseSrtName = srtName ? srtName.split("/").pop() || "legendas.srt" : null;

  return {
    audioBytes,
    audioFilename: baseAudioName,
    audioMime: inferAudioMimeType(baseAudioName),
    srtText,
    srtFilename: baseSrtName,
  };
}
