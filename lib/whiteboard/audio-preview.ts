"use client";

import type { WhiteboardWord } from "@/lib/whiteboard/srt";
import {
  encodeMonoWavBytes,
  synthesizeWhiteboardTrack,
  WHITEBOARD_PREVIEW_SAMPLE_RATE,
} from "@/lib/whiteboard/trilhas-synth";

export type SoundtrackPreviewController = {
  stop: () => void;
};

function mixSoundtrackWithVoiceDucking(params: {
  rawMusic: Float32Array;
  totalSamples: number;
  withVoiceover: boolean;
  hasVoice: boolean;
  words: WhiteboardWord[];
}): Float32Array {
  const { rawMusic, totalSamples, withVoiceover, hasVoice, words } = params;
  const mixed = new Float32Array(totalSamples);

  if (withVoiceover && hasVoice) {
    let env = 1;
    let wi = 0;
    for (let i = 0; i < totalSamples; i++) {
      const tt = i / WHITEBOARD_PREVIEW_SAMPLE_RATE;
      while (wi < words.length && words[wi].fim < tt) wi++;
      const speaking = wi < words.length && words[wi].ini <= tt + 0.05;
      env += ((speaking ? 0.35 : 1) - env) * 0.0014;
      mixed[i] = (rawMusic[i] ?? 0) * 0.32 * env;
    }
  } else {
    for (let i = 0; i < totalSamples; i++) {
      mixed[i] = (rawMusic[i] ?? 0) * 0.55;
    }
  }
  return mixed;
}

function mixVoiceBufferIntoMono(
  target: Float32Array,
  voiceBuffer: AudioBuffer,
  sampleRate: number
): void {
  const srcRate = voiceBuffer.sampleRate || 44100;
  const channels = voiceBuffer.numberOfChannels || 1;
  const ratio = srcRate / sampleRate;
  const chData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    chData.push(voiceBuffer.getChannelData(c));
  }

  for (let i = 0; i < target.length; i++) {
    const srcIdx = Math.floor(i * ratio);
    if (srcIdx >= voiceBuffer.length) break;
    let v = 0;
    for (let c = 0; c < channels; c++) {
      v += chData[c][srcIdx] ?? 0;
    }
    target[i] = Math.max(-1, Math.min(1, target[i] + v / channels));
  }
}

async function playViaHtmlAudioFallback(params: {
  mixedMusic: Float32Array;
  withVoiceover: boolean;
  voiceAudioBuffer?: AudioBuffer | null;
  onEnded?: () => void;
}): Promise<SoundtrackPreviewController> {
  const samples = new Float32Array(params.mixedMusic);
  if (params.withVoiceover && params.voiceAudioBuffer) {
    mixVoiceBufferIntoMono(
      samples,
      params.voiceAudioBuffer,
      WHITEBOARD_PREVIEW_SAMPLE_RATE
    );
  }

  const wavBytes = encodeMonoWavBytes(samples, WHITEBOARD_PREVIEW_SAMPLE_RATE);
  const blobUrl = URL.createObjectURL(
    new Blob([new Uint8Array(wavBytes)], { type: "audio/wav" })
  );

  const audio = new Audio(blobUrl);
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    URL.revokeObjectURL(blobUrl);
  };

  audio.onended = () => {
    if (!stopped) {
      stop();
      params.onEnded?.();
    }
  };

  audio.onerror = () => {
    if (!stopped) {
      stop();
      params.onEnded?.();
    }
  };

  await audio.play();
  return { stop };
}

export async function startSoundtrackPreview(params: {
  trackNumber: number;
  withVoiceover: boolean;
  voiceAudioBuffer?: AudioBuffer | null;
  words?: WhiteboardWord[];
  durationSeconds?: number;
  onEnded?: () => void;
}): Promise<SoundtrackPreviewController> {
  const previewDur = Math.max(6, Math.min(24, params.durationSeconds ?? 16));
  const totalSamples = Math.ceil(previewDur * WHITEBOARD_PREVIEW_SAMPLE_RATE);

  const AudioCtx =
    typeof window !== "undefined"
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      : undefined;

  // Create and start resuming AudioContext synchronously on click gesture before synthesis
  let ctx: AudioContext | null = null;
  let resumePromise: Promise<void> | null = null;
  if (AudioCtx) {
    try {
      ctx = new AudioCtx();
      resumePromise = ctx.resume();
    } catch {
      ctx = null;
      resumePromise = null;
    }
  }

  const rawMusic = synthesizeWhiteboardTrack(
    params.trackNumber,
    previewDur,
    WHITEBOARD_PREVIEW_SAMPLE_RATE
  );

  const mixedMusic = mixSoundtrackWithVoiceDucking({
    rawMusic,
    totalSamples,
    withVoiceover: params.withVoiceover,
    hasVoice: Boolean(params.voiceAudioBuffer),
    words: params.words ?? [],
  });

  if (ctx) {
    try {
      if (resumePromise) {
        await resumePromise;
      }
      if (ctx.state === "running") {
        const musicBuf = ctx.createBuffer(
          1,
          totalSamples,
          WHITEBOARD_PREVIEW_SAMPLE_RATE
        );
        musicBuf.copyToChannel(new Float32Array(mixedMusic), 0);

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
        const activeCtx = ctx;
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
          void activeCtx.close().catch(() => {});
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
    } catch {
      void ctx.close().catch(() => {});
    }
  }

  // Fallback: standard HTML5 <audio> with in-memory WAV Blob (works even when Web Audio rate or sandbox blocks AudioContext)
  return playViaHtmlAudioFallback({
    mixedMusic,
    withVoiceover: params.withVoiceover,
    voiceAudioBuffer: params.voiceAudioBuffer,
    onEnded: params.onEnded,
  });
}
