"use client";

import { WHITEBOARD_TRILHAS_LIB_JS } from "@/lib/whiteboard/assets";
import type { WhiteboardWord } from "@/lib/whiteboard/srt";

const SR = 44100;

type RenderedTrackPreview = {
  samples: Float32Array;
};

let compiledBuilder:
  | ((
      trackNumber: number,
      durationSec: number
    ) => RenderedTrackPreview)
  | null = null;

function getTrackSynthesizer() {
  if (compiledBuilder) return compiledBuilder;

  const runner = new Function(
    "SR",
    "mulberry32",
    `${WHITEBOARD_TRILHAS_LIB_JS}
     return function renderTrack(trackNumber, durationSec) {
       if (!trackNumber || trackNumber < 1 || trackNumber > TRILHAS.length) {
         return { samples: new Float32Array(Math.ceil(durationSec * SR)) };
       }
       return { samples: mk(TRILHAS[trackNumber - 1], durationSec) };
     };`
  );

  const mulberry32 = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  compiledBuilder = runner(SR, mulberry32);
  return compiledBuilder!;
}

export type SoundtrackPreviewController = {
  stop: () => void;
};

export async function startSoundtrackPreview(params: {
  trackNumber: number;
  withVoiceover: boolean;
  voiceAudioBuffer?: AudioBuffer | null;
  words?: WhiteboardWord[];
  durationSeconds?: number;
  onEnded?: () => void;
}): Promise<SoundtrackPreviewController> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  await ctx.resume();

  const previewDur = Math.max(
    6,
    Math.min(28, params.durationSeconds ?? 18)
  );
  const { samples: rawMusic } = getTrackSynthesizer()(
    params.trackNumber,
    previewDur
  );

  const words = params.words ?? [];
  const totalSamples = Math.ceil(previewDur * SR);
  const mixedMusic = new Float32Array(totalSamples);

  if (params.withVoiceover && params.voiceAudioBuffer) {
    let env = 1;
    let wi = 0;
    for (let i = 0; i < totalSamples; i++) {
      const tt = i / SR;
      while (wi < words.length && words[wi].fim < tt) wi++;
      const speaking = wi < words.length && words[wi].ini <= tt + 0.05;
      env += ((speaking ? 0.35 : 1) - env) * 0.0008;
      mixedMusic[i] = (rawMusic[i] ?? 0) * 0.32 * env;
    }
  } else {
    for (let i = 0; i < totalSamples; i++) {
      mixedMusic[i] = (rawMusic[i] ?? 0) * 0.55;
    }
  }

  const musicBuf = ctx.createBuffer(1, totalSamples, SR);
  musicBuf.copyToChannel(mixedMusic, 0);

  const sources: AudioBufferSourceNode[] = [];
  const musicSrc = ctx.createBufferSource();
  musicSrc.buffer = musicBuf;
  musicSrc.connect(ctx.destination);
  sources.push(musicSrc);

  if (params.withVoiceover && params.voiceAudioBuffer) {
    const voxSrc = ctx.createBufferSource();
    voxSrc.buffer = params.voiceAudioBuffer;
    voxSrc.connect(ctx.destination);
    voxSrc.start(0, 0, previewDur);
    sources.push(voxSrc);
  }

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const s of sources) {
      try {
        s.stop();
      } catch {
        // Ignore already stopped
      }
    }
    void ctx.close().catch(() => {});
  };

  musicSrc.onended = () => {
    if (!stopped) {
      stop();
      params.onEnded?.();
    }
  };
  musicSrc.start(0, 0, previewDur);

  return { stop };
}
