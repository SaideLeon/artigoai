// Pure TypeScript Web Audio PCM synthesizer for Whiteboard soundtracks (1..10)
// Runs directly as static TypeScript without dynamic code evaluation under strict CSP.

export const WHITEBOARD_PREVIEW_SAMPLE_RATE = 24000;

type ChordQuality = "M" | "m" | "M7" | "m7" | "D7";
type PartialDef = readonly [ratio: number, amp: number, decay: number];

const IV: Record<ChordQuality, readonly number[]> = {
  M: [0, 4, 7],
  m: [0, 3, 7],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  D7: [0, 4, 7, 10],
};

function midiToFreq(m: number): number {
  return 440 * 2 ** ((m - 69) / 12);
}

export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addSample(o: Float32Array, i: number, v: number): void {
  if (i >= 0 && i < o.length) {
    o[i] += v;
  }
}

function ks(
  o: Float32Array,
  sr: number,
  s0: number,
  f: number,
  d: number,
  a: number,
  r: () => number,
  dec = 0.997
): void {
  const N = Math.max(2, Math.round(sr / f));
  const b = new Float32Array(N);
  for (let i = 0; i < N; i++) b[i] = r() * 2 - 1;
  const L = (d * sr) | 0;
  let p = 0;
  for (let i = 0; i < L; i++) {
    const q = b[p];
    const q2 = b[(p + 1) % N];
    addSample(o, s0 + i, q * a * (1 - i / L) ** 1.5);
    b[p] = 0.5 * (q + q2) * dec;
    p = (p + 1) % N;
  }
}

function tone(
  o: Float32Array,
  sr: number,
  s0: number,
  f: number,
  d: number,
  a: number,
  ps: readonly PartialDef[],
  dc: number
): void {
  const L = (d * sr) | 0;
  const m = ps.length;
  const S = new Float64Array(m);
  const C = new Float64Array(m).fill(1);
  const E = new Float64Array(m);
  const cs = new Float64Array(m);
  const sn = new Float64Array(m);
  const dk = new Float64Array(m);

  for (let k = 0; k < m; k++) {
    const w = (6.2832 * f * ps[k][0]) / sr;
    cs[k] = Math.cos(w);
    sn[k] = Math.sin(w);
    E[k] = ps[k][1];
    dk[k] = Math.exp((-dc * ps[k][2]) / sr);
  }

  for (let i = 0; i < L; i++) {
    let v = 0;
    for (let k = 0; k < m; k++) {
      v += S[k] * E[k];
      const s2 = S[k] * cs[k] + C[k] * sn[k];
      C[k] = C[k] * cs[k] - S[k] * sn[k];
      S[k] = s2;
      E[k] *= dk[k];
    }
    const atk = Math.min(1, i / (0.004 * sr));
    const rel = Math.min(1, (L - i) / (0.02 * sr));
    addSample(o, s0 + i, v * a * atk * rel);
  }
}

function pad(
  o: Float32Array,
  sr: number,
  s0: number,
  d: number,
  ns: readonly number[],
  a: number
): void {
  const L = (d * sr) | 0;
  const fm: readonly [number, number][] = [
    [1, 1],
    [1.004, 0.6],
    [2, 0.2],
  ];
  for (const m of ns) {
    const f = midiToFreq(m);
    const S = [0, 0, 0];
    const C = [1, 1, 1];
    const cs = fm.map((q) => Math.cos((6.2832 * f * q[0]) / sr));
    const sn = fm.map((q) => Math.sin((6.2832 * f * q[0]) / sr));
    for (let i = 0; i < L; i++) {
      const t = i / sr;
      const e = Math.min(1, t / 1.2, (L - i) / (1.2 * sr));
      let v = 0;
      for (let k = 0; k < 3; k++) {
        v += S[k] * fm[k][1];
        const s2 = S[k] * cs[k] + C[k] * sn[k];
        C[k] = C[k] * cs[k] - S[k] * sn[k];
        S[k] = s2;
      }
      addSample(o, s0 + i, a * e * v);
    }
  }
}

function kick(o: Float32Array, sr: number, s0: number, a: number): void {
  let ph = 0;
  const len = 0.18 * sr;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    ph += (6.2832 * (45 + 90 * Math.exp(-t * 30))) / sr;
    addSample(o, s0 + i, Math.sin(ph) * a * Math.exp(-t * 14));
  }
}

function hat(
  o: Float32Array,
  sr: number,
  s0: number,
  a: number,
  r: () => number
): void {
  let lp = 0;
  const len = 0.05 * sr;
  for (let i = 0; i < len; i++) {
    const x = r() * 2 - 1;
    lp += (x - lp) * 0.6;
    addSample(o, s0 + i, (x - lp) * a * Math.exp((-i / sr) * 70));
  }
}

function clap(
  o: Float32Array,
  sr: number,
  s0: number,
  a: number,
  r: () => number
): void {
  const len = 0.06 * sr;
  const step = Math.round((300 * sr) / 24000);
  for (let q = 0; q < 3; q++) {
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = r() * 2 - 1;
      lp += (x - lp) * 0.35;
      addSample(o, s0 + q * step + i, lp * a * Math.exp((-i / sr) * 45));
    }
  }
}

function snare(
  o: Float32Array,
  sr: number,
  s0: number,
  a: number,
  r: () => number
): void {
  let lp = 0;
  const len = 0.15 * sr;
  for (let i = 0; i < len; i++) {
    const x = r() * 2 - 1;
    lp += (x - lp) * 0.3;
    addSample(
      o,
      s0 + i,
      lp * a * Math.exp((-i / sr) * 20) +
        Math.sin((6.2832 * 190 * i) / sr) * a * 0.4 * Math.exp((-i / sr) * 30)
    );
  }
}

function rain(
  o: Float32Array,
  sr: number,
  r: () => number,
  a: number
): void {
  let lp = 0;
  for (let i = 0; i < o.length; i++) {
    lp += (r() * 2 - 1 - lp) * 0.2;
    o[i] += lp * a;
  }
  for (let j = 0; j < 70; j++) {
    tone(
      o,
      sr,
      (r() * Math.max(0.1, o.length / sr - 1) * sr) | 0,
      1500 + r() * 1500,
      0.06,
      0.035,
      [[1, 1, 1]],
      50
    );
  }
}

function echo(
  o: Float32Array,
  sr: number,
  tp: readonly (readonly [number, number])[]
): void {
  for (let i = o.length - 1; i >= 0; i--) {
    let v = 0;
    for (const q of tp) {
      const j = i - Math.floor(q[0] * sr);
      if (j >= 0) v += o[j] * q[1];
    }
    o[i] += v;
  }
}

const MAR: readonly PartialDef[] = [
  [1, 1, 1],
  [4, 0.35, 3],
];
const PNO: readonly PartialDef[] = [
  [1, 1, 1],
  [2, 0.5, 1.3],
  [3, 0.3, 1.8],
  [4, 0.18, 2.4],
  [5, 0.1, 3],
];
const EP: readonly PartialDef[] = [
  [1, 1, 1],
  [2, 0.4, 1.4],
  [4, 0.1, 2],
];
const BELL: readonly PartialDef[] = [
  [1, 1, 1],
  [2.76, 0.5, 1.5],
  [5.4, 0.3, 2.5],
];
const BASS: readonly PartialDef[] = [
  [1, 1, 1],
  [2, 0.2, 1.5],
];
const P8 = [0, 2, 3, 2, 1, 2, 3, 2] as const;

type TrackRecipe = {
  n: number;
  bpm: number;
  ch: readonly (readonly [number, ChordQuality])[];
  eco?: readonly (readonly [number, number])[];
  crk?: boolean;
  rain?: boolean;
  gen: (
    o: Float32Array,
    sr: number,
    s: (beat: number) => number,
    nn: readonly number[],
    iv: readonly number[],
    rt: number,
    r: () => number,
    B: number
  ) => void;
};

const TRACK_RECIPES: readonly TrackRecipe[] = [
  {
    n: 1,
    bpm: 118,
    ch: [
      [48, "M"],
      [43, "M"],
      [45, "m"],
      [41, "M"],
    ],
    gen: (o, sr, s, nn, iv, rt, r) => {
      const strumStep = Math.round((300 * sr) / 24000);
      for (let k = 0; k < 4; k++) {
        [0, iv[1], iv[2]].forEach((x, j) =>
          ks(o, sr, s(k) + j * strumStep, midiToFreq(rt + 12 + x), 0.55, 0.5, r, 0.994)
        );
        if (k % 2) clap(o, sr, s(k), 0.3, r);
        else kick(o, sr, s(k), 0.7);
        hat(o, sr, s(k + 0.5), 0.1, r);
      }
      for (let e = 0; e < 8; e++) {
        if (r() < 0.6) {
          tone(o, sr, s(e / 2), midiToFreq(nn[1 + ((r() * 4) | 0)] + 12), 0.5, 0.3, MAR, 5);
        }
      }
    },
  },
  {
    n: 2,
    bpm: 108,
    ch: [
      [43, "M"],
      [38, "M"],
      [40, "m"],
      [36, "M"],
    ],
    gen: (o, sr, s, nn, _iv, rt, r) => {
      for (let e = 0; e < 8; e++) {
        ks(o, sr, s(e / 2), midiToFreq(nn[P8[e]] + 12), 1.3, 0.45, r);
        hat(o, sr, s(e / 2), 0.05, r);
      }
      ks(o, sr, s(0), midiToFreq(rt), 1.6, 0.5, r);
      tone(o, sr, s(0), midiToFreq(nn[4] + 12), 1.5, 0.22, BELL, 1.8);
      tone(o, sr, s(2.5), midiToFreq(nn[3] + 24), 1.2, 0.16, BELL, 1.8);
      kick(o, sr, s(0), 0.45);
      kick(o, sr, s(2), 0.35);
    },
  },
  {
    n: 3,
    bpm: 95,
    ch: [
      [48, "M"],
      [43, "M"],
      [45, "m"],
      [41, "M"],
    ],
    gen: (o, sr, s, nn, _iv, rt, r) => {
      for (let e = 0; e < 8; e++) {
        ks(o, sr, s(e / 2), midiToFreq(nn[P8[e]]), 1.1, 0.5, r);
        if (e % 2) hat(o, sr, s(e / 2), 0.07, r);
      }
      ks(o, sr, s(0), midiToFreq(rt - 12), 1.6, 0.45, r);
    },
  },
  {
    n: 4,
    bpm: 100,
    ch: [
      [41, "M"],
      [36, "M"],
      [38, "m"],
      [34, "M"],
    ],
    gen: (o, sr, s, nn, _iv, rt, r) => {
      const p = [0, 2, 3, 4, 3, 2, 3, 1];
      for (let e = 0; e < 8; e++) {
        tone(o, sr, s(e / 2), midiToFreq(nn[p[e]] + 12), 0.6, 0.35, MAR, 5);
        hat(o, sr, s(e / 2 + 0.25), 0.06, r);
      }
      tone(o, sr, s(0), midiToFreq(rt + 12), 0.5, 0.55, BASS, 2.5);
      tone(o, sr, s(2), midiToFreq(rt + 12), 0.5, 0.5, BASS, 2.5);
      tone(o, sr, s(3.5), midiToFreq(rt + 19), 0.4, 0.4, BASS, 2.5);
      clap(o, sr, s(1), 0.22, r);
      clap(o, sr, s(3), 0.22, r);
    },
  },
  {
    n: 5,
    bpm: 90,
    ch: [
      [50, "M"],
      [45, "M"],
      [47, "m"],
      [43, "M"],
    ],
    eco: [[0.33, 0.25]],
    gen: (o, sr, s, nn, iv, rt, _r, B) => {
      for (let e = 0; e < 8; e++) {
        tone(o, sr, s(e / 2), midiToFreq(nn[P8[e]]), 1.6, 0.3, PNO, 1.4);
      }
      tone(o, sr, s(0), midiToFreq(rt - 12), 2, 0.4, PNO, 1.2);
      pad(o, sr, s(0), 4 * B + 1.2, [rt + 12, rt + 12 + iv[1], rt + 12 + iv[2]], 0.05);
    },
  },
  {
    n: 6,
    bpm: 80,
    ch: [
      [48, "M7"],
      [45, "m7"],
      [50, "m7"],
      [43, "D7"],
    ],
    crk: true,
    gen: (o, sr, s, _nn, iv, rt, r) => {
      const ch = iv.map((x) => rt + 12 + x);
      const strum = Math.round((200 * sr) / 24000);
      [0, 1.67, 2.5].forEach((x) =>
        ch.forEach((m, j) =>
          tone(o, sr, s(x) + j * strum, midiToFreq(m), 1.1, 0.16, EP, 2.2)
        )
      );
      tone(o, sr, s(0), midiToFreq(rt - 12), 0.6, 0.5, BASS, 2.5);
      tone(o, sr, s(2.5), midiToFreq(rt - 12), 0.5, 0.4, BASS, 2.5);
      kick(o, sr, s(0), 0.5);
      kick(o, sr, s(2.5), 0.35);
      snare(o, sr, s(1), 0.18, r);
      snare(o, sr, s(3), 0.18, r);
      for (let e = 0; e < 8; e++) {
        hat(o, sr, s(e / 2 + (e % 2 ? 0.17 : 0)), 0.06, r);
      }
    },
  },
  {
    n: 7,
    bpm: 72,
    ch: [
      [45, "M"],
      [40, "M"],
      [42, "m"],
      [38, "M"],
    ],
    eco: [
      [0.5, 0.3],
      [1, 0.2],
    ],
    gen: (o, sr, s, nn, iv, rt, r, B) => {
      pad(o, sr, s(0), 4 * B + 1.2, [rt, rt + iv[1], rt + iv[2], rt + 12], 0.08);
      for (let k = 0; k < 4; k++) {
        if (k % 2 === 0 || r() < 0.5) {
          tone(o, sr, s(k), midiToFreq(nn[1 + ((r() * 4) | 0)] + 12), 2.4, 0.2, BELL, 1.4);
        }
      }
    },
  },
  {
    n: 8,
    bpm: 66,
    ch: [
      [45, "m"],
      [41, "M"],
      [48, "M"],
      [43, "M"],
    ],
    eco: [[0.4, 0.2]],
    gen: (o, sr, s, nn, iv, rt, r, B) => {
      const p = [0, 2, 3, 4, 3, 2, 1, 2];
      for (let e = 0; e < 8; e++) {
        ks(o, sr, s(e / 2), midiToFreq(nn[p[e]]), 1.5, 0.4, r);
      }
      ks(o, sr, s(0), midiToFreq(rt - 12), 2, 0.45, r);
      pad(o, sr, s(0), 4 * B + 1.2, [rt, rt + iv[1], rt + iv[2]], 0.06);
    },
  },
  {
    n: 9,
    bpm: 60,
    ch: [
      [50, "m"],
      [46, "M"],
      [53, "M"],
      [48, "M"],
    ],
    eco: [
      [0.4, 0.35],
      [0.8, 0.22],
    ],
    gen: (o, sr, s, nn, iv, rt, r, B) => {
      tone(o, sr, s(0), midiToFreq(rt - 12), 3, 0.4, PNO, 1.1);
      [1, 2, 3].forEach((k) =>
        tone(o, sr, s(k), midiToFreq(nn[k + 1]), 2.4, 0.3, PNO, 1.1)
      );
      if (r() < 0.6) {
        tone(o, sr, s(1.5), midiToFreq(nn[4] + 12), 2.6, 0.22, PNO, 1.2);
      }
      pad(o, sr, s(0), 4 * B + 1.2, [rt - 12, rt, rt + iv[2]], 0.05);
    },
  },
  {
    n: 10,
    bpm: 54,
    ch: [
      [52, "m"],
      [48, "M7"],
      [45, "m"],
      [47, "D7"],
    ],
    eco: [
      [0.45, 0.4],
      [0.9, 0.28],
      [1.4, 0.18],
    ],
    rain: true,
    gen: (o, sr, s, nn, _iv, rt, r, B) => {
      tone(o, sr, s(0), midiToFreq(rt), 4, 0.4, PNO, 0.9);
      tone(o, sr, s(2), midiToFreq(nn[3]), 3, 0.3, PNO, 1);
      if (r() < 0.55) {
        tone(o, sr, s(3.2), midiToFreq(nn[4] + 12), 3, 0.2, PNO, 1.1);
      }
      pad(o, sr, s(0), 4 * B + 1.2, [rt - 12, rt - 5], 0.06);
    },
  },
];

export function synthesizeWhiteboardTrack(
  trackNumber: number,
  durationSeconds = 18,
  sampleRate = WHITEBOARD_PREVIEW_SAMPLE_RATE
): Float32Array {
  const safeDur = Math.max(1, Math.min(180, durationSeconds));
  const targetLen = Math.ceil(safeDur * sampleRate);
  if (!trackNumber || trackNumber < 1 || trackNumber > TRACK_RECIPES.length) {
    return new Float32Array(targetLen);
  }

  const recipe = TRACK_RECIPES[trackNumber - 1];
  const B = 60 / recipe.bpm;
  const nb = Math.ceil(safeDur / (4 * B));
  const n = Math.floor((nb * 4 * B + 3) * sampleRate);
  const o = new Float32Array(n);
  const r = createSeededRng(recipe.n * 31 + 5);

  for (let b = 0; b < nb; b++) {
    const c = recipe.ch[b % 4];
    const rt = c[0];
    const iv = IV[c[1]];
    const s = (x: number) => Math.floor((b * 4 + x) * B * sampleRate);
    const nn = [rt, rt + iv[2], rt + 12, rt + 12 + iv[1], rt + 12 + iv[2]];
    recipe.gen(o, sampleRate, s, nn, iv, rt, r, B);
  }

  if (recipe.rain) rain(o, sampleRate, r, 0.02);
  if (recipe.crk) {
    for (let i = 0; i < n; i++) {
      if (r() < 0.0007) o[i] += (r() - 0.5) * 0.25;
    }
  }
  if (recipe.eco) echo(o, sampleRate, recipe.eco);

  let pk = 0;
  for (let i = 0; i < n; i++) {
    const abs = Math.abs(o[i]);
    if (abs > pk) pk = abs;
  }

  if (pk > 0) {
    const g = 0.7 / pk;
    const tt = n / sampleRate;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.4, (tt - t) / 2.5);
      const val = o[i] * g * env;
      o[i] = Number.isFinite(val) ? val : 0;
    }
  }

  return o;
}

/**
 * Encodes mono [-1, 1] Float32Array PCM samples into a RIFF PCM 16-bit WAV file.
 * Used both as an HTMLAudioElement fallback for restricted browsers and to downsample
 * large uploaded WAVs before speech transcription.
 */
export function encodeMonoWavBytes(
  samples: Float32Array,
  sampleRate = WHITEBOARD_PREVIEW_SAMPLE_RATE
): Uint8Array {
  const numSamples = samples.length;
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
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(
      offset,
      clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767),
      true
    );
    offset += 2;
  }

  return new Uint8Array(buf);
}

/**
 * Resamples an arbitrary AudioBuffer into mono 16 kHz PCM WAV (~32 KB/s)
 * so huge uncompressed WAV files can be transcribed rapidly without 504 timeouts.
 */
export type WhiteboardTranscriptionChunk = {
  bytes: Uint8Array;
  startSeconds: number;
  endSeconds: number;
  keepFromSeconds: number;
  keepUntilSeconds: number;
};

/**
 * Divide um AudioBuffer em WAVs mono de 16 kHz pequenos para upload.
 * Usa 1 s de sobreposição entre partes e limites de propriedade no meio
 * dessa sobreposição para evitar palavras duplicadas ou lacunas temporais.
 */
export function splitAudioBufferForTranscription(
  audioBuffer: AudioBuffer,
  options: { maxChunkSeconds?: number; overlapSeconds?: number; targetSampleRate?: number } = {}
): WhiteboardTranscriptionChunk[] {
  const targetSampleRate = options.targetSampleRate ?? 16000;
  const maxChunkSeconds = options.maxChunkSeconds ?? 90;
  const overlapSeconds = options.overlapSeconds ?? 1;
  if (
    !Number.isFinite(targetSampleRate) || targetSampleRate < 8000 ||
    !Number.isFinite(maxChunkSeconds) || maxChunkSeconds <= 0 ||
    !Number.isFinite(overlapSeconds) || overlapSeconds < 0 ||
    overlapSeconds >= maxChunkSeconds
  ) {
    throw new Error("Configuração inválida para dividir o áudio em partes.");
  }

  const sourceRate = audioBuffer.sampleRate || 44100;
  const sourceLength = audioBuffer.length;
  const channels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const totalOutputSamples = Math.floor(sourceLength * targetSampleRate / sourceRate);
  const chunkSamples = Math.max(1, Math.floor(maxChunkSeconds * targetSampleRate));
  const overlapSamples = Math.floor(overlapSeconds * targetSampleRate);
  const stepSamples = Math.max(1, chunkSamples - overlapSamples);
  const channelData = Array.from({ length: channels }, (_, channel) => audioBuffer.getChannelData(channel));
  const totalDuration = audioBuffer.duration;
  const chunks: WhiteboardTranscriptionChunk[] = [];

  for (let start = 0; start < totalOutputSamples; start += stepSamples) {
    const end = Math.min(totalOutputSamples, start + chunkSamples);
    const samples = new Float32Array(end - start);
    for (let i = start; i < end; i++) {
      const sourcePosition = i * sourceRate / targetSampleRate;
      const index0 = Math.min(sourceLength - 1, Math.floor(sourcePosition));
      const index1 = Math.min(sourceLength - 1, index0 + 1);
      const fraction = sourcePosition - index0;
      let mixed = 0;
      for (let channel = 0; channel < channels; channel++) {
        const data = channelData[channel];
        mixed += (data[index0] ?? 0) * (1 - fraction) + (data[index1] ?? 0) * fraction;
      }
      samples[i - start] = mixed / channels;
    }

    const startSeconds = start / targetSampleRate;
    const endSeconds = end / targetSampleRate;
    chunks.push({
      bytes: encodeMonoWavBytes(samples, targetSampleRate),
      startSeconds,
      endSeconds,
      keepFromSeconds: start === 0 ? 0 : startSeconds + overlapSeconds / 2,
      keepUntilSeconds: end === totalOutputSamples
        ? totalDuration
        : endSeconds - overlapSeconds / 2,
    });
    if (end === totalOutputSamples) break;
  }
  return chunks;
}

export function audioBufferToCompactWavBytes(
  audioBuffer: AudioBuffer,
  targetSampleRate = 16000
): Uint8Array {
  const srcRate = audioBuffer.sampleRate || 44100;
  const srcLen = audioBuffer.length;
  const channels = audioBuffer.numberOfChannels || 1;
  const ratio = srcRate / targetSampleRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const out = new Float32Array(outLen);

  const chData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    chData.push(audioBuffer.getChannelData(c));
  }

  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(srcLen - 1, idx0 + 1);
    const frac = srcPos - idx0;

    let sample = 0;
    for (let c = 0; c < channels; c++) {
      const ch = chData[c];
      sample += ch[idx0] * (1 - frac) + ch[idx1] * frac;
    }
    out[i] = sample / channels;
  }

  return encodeMonoWavBytes(out, targetSampleRate);
}
