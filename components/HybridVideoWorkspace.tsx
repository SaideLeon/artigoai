"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle, Captions, Check, CheckCircle2, ChevronDown, Clipboard, Clock3, Copy, Download, FileArchive, FileAudio,
  Film, Image as ImageIcon, Loader2, Maximize2, Minimize2, Mic, Monitor, Music, Palette, Pause, Pencil, Play,
  RefreshCw, RotateCcw, Settings, SlidersHorizontal, Trash2, Smartphone, Sparkles, Square, Type, Upload,
  Video, Volume2, VolumeX, X, Tv,
} from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
import { readHybridVideoCache, writeHybridVideoCache, invalidateAllHybridVideoCache } from "@/lib/hybrid/local-cache";
import {
  CINEMATIC_HTML_MOTION_SPEED,
  CINEMATIC_TRANSITION_SECONDS,
  drawCinematicSlide,
  drawCinematicTransition,
  getCinematicSlideStyle,
  getGlobalCinemaFadeAlpha,
  getHtmlSlideProgress,
  getHtmlTransitionForSceneIndex,
  type CinematicImageComposition,
  type CinematicSlideTransition,
} from "@/lib/hybrid/cinematic-slides";
import { HybridProcessingRoadmap, type HybridProcessingStage } from "@/components/HybridProcessingRoadmap";
import { createClient as createSupabaseBrowserClient } from "@/utils/supabase/client";
import ConfirmActionModal from "@/components/ConfirmActionModal";
import HybridVisualPackageTools from "@/components/HybridVisualPackageTools";
import { IDIOMAS, type PlanoGeracao } from "@/lib/types";
import {
  startSoundtrackPreview,
  type SoundtrackPreviewController,
} from "@/lib/whiteboard/audio-preview";
import { TRILHAS_CATALOG } from "@/lib/whiteboard/catalog";
import {
  extractAudioAndSrtFromZip, inferAudioMimeType, parseSrtToWords,
  WHITEBOARD_AUDIO_EXTENSIONS, type WhiteboardWord,
} from "@/lib/whiteboard/srt";
import {
  encodeMonoWavBytes,
  synthesizeWhiteboardTrack,
  splitAudioBufferForTranscription,
  WHITEBOARD_PREVIEW_SAMPLE_RATE,
} from "@/lib/whiteboard/trilhas-synth";

function createUniqueVideoId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `video-${Date.now()}`;
}

function getDirectorRunId(): number {
  return Date.now();
}

function appendCacheBust(url: string): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${Date.now()}`;
}

function getImageFormatPromptDescription(format: VideoFormat, quality: ExportQuality = "1080p"): string {
  const dims = getVideoDimensions(format, quality);
  if (format === "horizontal") {
    return `Formato da imagem: horizontal widescreen ${dims.aspectLabel} (orientação paisagem), dimensões recomendadas ${dims.imgW}×${dims.imgH} px ou ${dims.W}×${dims.H} px.`;
  }
  if (format === "square") {
    return `Formato da imagem: quadrado ${dims.aspectLabel}, dimensões recomendadas ${dims.imgW}×${dims.imgH} px ou ${dims.W}×${dims.H} px.`;
  }
  return `Formato da imagem: vertical ${dims.aspectLabel} (orientação retrato), dimensões recomendadas ${dims.imgW}×${dims.imgH} px ou ${dims.W}×${dims.H} px.`;
}

function formatSceneImagePrompt(
  scene: Scene,
  format: VideoFormat,
  imageStyle: ImageStyleId,
  notes: string
): string {
  const activeDims = getVideoDimensions(format);
  return `${scene.imagePrompt || scene.visualGoal}. Estilo visual: ${getImageStyle(imageStyle).description}. ${activeDims.promptDesc}, composição clara, sem texto, sem letras, sem logótipos. ${notes}`;
}

function formatCopyableSceneImagePrompt(
  scene: Scene,
  format: VideoFormat,
  quality: ExportQuality,
  imageStyle: ImageStyleId,
  notes: string
): string {
  const basePrompt = (scene.imagePrompt || scene.visualGoal || "").trim().replace(/\.+$/, "");
  const styleDesc = getImageStyle(imageStyle).description;
  const formatDesc = getImageFormatPromptDescription(format, quality);
  const cleanNotes = notes.trim();
  return [
    basePrompt ? `${basePrompt}.` : "",
    `Estilo visual: ${styleDesc}.`,
    formatDesc,
    "Composição clara e nítida, sem texto, sem letras, sem legendas, sem marcas d'água e sem logótipos.",
    cleanNotes,
  ]
    .filter(Boolean)
    .join(" ");
}

function getCameraMotionLabel(motion?: Scene["cameraMotion"] | "auto"): string {
  switch (motion) {
    case "tilt": return "Tilt";
    case "tracking": return "Tracking";
    case "diagonal": return "Diagonal";
    case "parallax": return "Parallax";
    case "light-sweep": return "Passagem de luz";
    case "slide-zoom": return "Entrada lateral + zoom";
    case "zoom": return "Zoom";
    default: return "Zoom";
  }
}

function getEnvironmentEffectLabel(effect?: Scene["environmentEffect"] | "auto"): string | null {
  switch (effect) {
    case "rain": return "Chuva";
    case "snow": return "Neve";
    case "smoke": return "Fumo";
    default: return null;
  }
}

function getCompositionLabel(composition?: Scene["imageCompositionOverride"]): string {
  switch (composition) {
    case "cinema": return "Cinema";
    case "moldura": return "Moldura";
    case "papel": return "Papel";
    default: return "Auto";
  }
}

function getTransitionLabel(transition?: Scene["slideTransitionOverride"]): string {
  switch (transition) {
    case "none": return "Corte";
    case "feixe": return "Feixe";
    case "dourado": return "Dourado";
    case "empurrar": return "Empurrar";
    case "circulo": return "Círculo";
    default: return "Auto";
  }
}

async function copyTextWithFallback(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback abaixo para iframes ou WebViews com permissão restrita.
    }
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "true");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(helper);
  if (!ok) {
    throw new Error("Não foi possível copiar automaticamente.");
  }
}

type Scene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "image";
  narration: string;
  visualGoal: string;
  kineticText: string;
  imagePrompt: string;
  imageComposition?: CinematicImageComposition;
  slideTransition?: CinematicSlideTransition;
  imageCompositionOverride?: CinematicImageComposition | "auto";
  slideTransitionOverride?: CinematicSlideTransition | "auto";
  slideTitle?: string;
  slideSubtitle?: string;
  cameraMotion?: "zoom" | "tilt" | "tracking" | "diagonal" | "parallax" | "light-sweep" | "slide-zoom";
  cameraDirection?: "left" | "right" | "up" | "down" | "diagonal";
  cameraIntensity?: number;
  environmentEffect?: "none" | "rain" | "snow" | "smoke";
  environmentIntensity?: number;
  cameraMotionOverride?: "zoom" | "tilt" | "tracking" | "diagonal" | "parallax" | "light-sweep" | "slide-zoom" | "auto";
  cameraIntensityOverride?: number;
  environmentEffectOverride?: "none" | "rain" | "snow" | "smoke" | "auto";
  environmentIntensityOverride?: number;
  imageUrl?: string;
  imageStatus?: "queued" | "generating" | "ready" | "error";
  imagePauseReason?: "insufficient_credit";
  transition: "cut" | "fade" | "wipe";
  reason: string;
};
type Transcription = { words?: WhiteboardWord[]; duration?: number; srtText?: string; provider?: string };
type PlanResponse = { scenes?: Scene[]; durationSeconds?: number; provider?: string; model?: string; diagnostics?: Record<string, unknown> };
type ImageResponse = { url?: string; erro?: string; code?: string; provider?: string; provedor?: string; modelo?: string };

const IMAGE_CREDIT_PAUSE_MESSAGE =
  "A geração de imagens foi pausada porque a Replicate informou que não há crédito suficiente na conta para continuar com o modelo selecionado. O projeto e as imagens já concluídas foram guardados. Adicione crédito à conta Replicate ou aguarde a renovação da quota, se aplicável, e depois escolha “Continuar pendentes” para retomar.";

class InsufficientImageCreditError extends Error {
  constructor() {
    super(IMAGE_CREDIT_PAUSE_MESSAGE);
    this.name = "InsufficientImageCreditError";
  }
}
type DirectedScenePart = { id: string; startTime: number; endTime: number; description: string; imagePrompt?: string; imageComposition?: CinematicImageComposition; slideTransition?: CinematicSlideTransition; cameraMotion?: Scene["cameraMotion"]; cameraDirection?: Scene["cameraDirection"]; cameraIntensity?: number; environmentEffect?: Scene["environmentEffect"]; environmentIntensity?: number; reason?: string };
type YouTubeMetadata = { title: string; description: string; tags: string[]; provider?: string; model?: string };
type SavedHybridImagesResponse = { images?: Array<{ scene_id: string; url: string; prompt: string; start_time: number | null; end_time: number | null }> };
export type ExternalOhonaPackage = {
  id: string;
  bytes: Uint8Array;
  filename: string;
  mime: string;
  durationSeconds: number;
  words: Array<{ word: string; start: number; end: number }>;
  srtContent: string;
  srtName: string;
  topicHint?: string;
};
type HybridVideoWorkspaceProps = {
  idiomaPadrao?: string;
  planoGeracao?: PlanoGeracao;
  pendingExternalPackage?: ExternalOhonaPackage | null;
  onConsumeExternalPackage?: (id: string) => void;
};

type VideoFormat = "vertical" | "horizontal" | "square";
type ExportQuality = "1080p" | "720p" | "480p";
type ExportContainer = "auto" | "mp4" | "webm";
type VisualPresetId = "dossier" | "noir";
type ImageStyleId = "biblical_classical" | "cinematic" | "photorealistic" | "documentary";
const VISUAL_PRESETS: Array<{id: VisualPresetId; label: string; description: string; hint: string}> = [
  { id: "dossier", label: "Dossiê de Mesa", hint: "Arquivo editorial, papel e fotografias", description: "Dossiê de Mesa: identidade editorial de arquivo, fundo azul-marinho profundo, folhas de papel marfim com grelha subtil, fotografias documentais em cartões com moldura clara e sombra discreta, etiquetas de arquivo, carimbos, linhas de ligação e números serifados dourados. Movimento de câmera lento e deliberado; composição limpa, sem ilustrações ou desenhos." },
  { id: "noir", label: "Documentário Noir", hint: "Carvão, contraste e destaques âmbar", description: "Documentário Noir: fundo carvão quase preto, textura/grão e grelha muito discretos, tipografia editorial e datilografada, destaques âmbar, verde-água e coral usados com moderação, tarjas documentais, números em foco, círculos e linhas de marcação. Movimento lento, cortes e fusões discretas; sem ilustrações ou desenhos." },
];
function getVisualPreset(id: VisualPresetId) { return VISUAL_PRESETS.find(item => item.id === id) ?? VISUAL_PRESETS[0]; }
const IMAGE_STYLES: Array<{ id: ImageStyleId; label: string; description: string; hint: string }> = [
{ id: "biblical_classical", label: "Pintura bíblica clássica envelhecida", description: "pintura a óleo bíblica e histórica de aparência antiga, como uma obra clássica preservada durante séculos; textura de tela envelhecida claramente visível, pinceladas tradicionais, pigmentos irregulares e desbotados, pátina, manchas sutis, grãos, craquelado e pequenas rachaduras no verniz, desgaste natural, aspecto de reprodução de uma pintura antiga, paleta terrosa e cores históricas, composição narrativa teatral e simbólica, figuras humanas e vestimentas próprias da época representada. NÃO parecer fotografia, NÃO usar fotorrealismo, pele hiper-realista, renderização 3D ou acabamento digital moderno.", hint: "Tela antiga, pátina, craquelado e pinceladas clássicas" },
{ id: "cinematic", label: "Cinematográfico", description: "fotografia cinematográfica realista, iluminação dramática natural, profundidade de campo, composição de filme e cores sofisticadas", hint: "Realista, dramático e envolvente" },
{ id: "photorealistic", label: "Fotorrealista", description: "fotorrealismo de alta definição, aparência de fotografia profissional, detalhes naturais, texturas autênticas e luz fisicamente plausível", hint: "Aparência de fotografia real" },
{ id: "documentary", label: "Documental", description: "fotografia documental espontânea, realismo observacional, luz ambiente, enquadramentos naturais e sensação de reportagem autêntica", hint: "Natural, jornalístico e sóbrio" },
];
function getImageStyle(id: ImageStyleId) { return IMAGE_STYLES.find(style => style.id === id) ?? IMAGE_STYLES[0]; }

function getVideoDimensions(format: VideoFormat, quality: ExportQuality = "1080p") {
  const scale = quality === "480p" ? 480 / 1080 : quality === "720p" ? 720 / 1080 : 1;
  if (format === "horizontal") {
    return {
      W: Math.round(1920 * scale),
      H: Math.round(1080 * scale),
      imgW: 1344,
      imgH: 768,
      aspectLabel: "16:9",
      aspectClass: "aspect-video",
      promptDesc: "Pintura bíblica clássica envelhecida, composição horizontal 16:9",
    };
  }
  if (format === "square") {
    return {
      W: Math.round(1080 * scale),
      H: Math.round(1080 * scale),
      imgW: 1024,
      imgH: 1024,
      aspectLabel: "1:1",
      aspectClass: "aspect-square",
      promptDesc: "Pintura bíblica clássica envelhecida, composição quadrada 1:1",
    };
  }
  return {
    W: Math.round(1080 * scale),
    H: Math.round(1920 * scale),
    imgW: 768,
    imgH: 1344,
    aspectLabel: "9:16",
    aspectClass: "aspect-[9/16]",
    promptDesc: "Pintura bíblica clássica envelhecida, composição vertical 9:16",
  };
}

const ENABLE_CAMERA_FX = true;
const TEXT_GLOW_INTENSITY = 0.3;
// Reduz o custo por frame dos efeitos ambientais para evitar quedas de frames
// durante o movimento contínuo da câmara, sobretudo em dispositivos móveis.
const AMBIENT_PARTICLE_COUNT = 48;
const MIN_AMBIENT_PARTICLES = 24;
const ZOOM_MAX_SCALE = 1.12;

type PreparedSceneImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

type AmbientParticle = {
  x0: number;
  y0: number;
  radius: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  alpha: number;
  foreground: boolean;
};

type MistFxAssets = { shade: CanvasGradient };

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSceneAmbientParticles(sceneId: string, width: number, height: number): AmbientParticle[] {
  const count = Math.max(MIN_AMBIENT_PARTICLES, AMBIENT_PARTICLE_COUNT);
  const rng = createSeededRng(hashSeed(sceneId));
  const particles: AmbientParticle[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const foreground = i >= Math.floor(count * 0.6);
    const tier = rng();
    const radius = foreground
      ? tier < 0.55
        ? 3.4 + rng() * 1.6
        : 5.2 + rng() * 2.4
      : tier < 0.6
      ? 1.3 + rng() * 0.9
      : 2.2 + rng() * 1.0;
    particles[i] = {
      x0: rng() * width,
      y0: rng() * height,
      radius,
      speedY: foreground ? 34 + rng() * 30 : 14 + rng() * 16,
      swayAmp: foreground ? 14 + rng() * 20 : 6 + rng() * 12,
      swayFreq: foreground ? 0.8 + rng() * 0.9 : 0.45 + rng() * 0.75,
      swayPhase: rng() * Math.PI * 2,
      alpha: foreground ? 0.36 + rng() * 0.29 : 0.2 + rng() * 0.2,
      foreground,
    };
  }
  return particles;
}

async function prepareOptimizedSceneImage(
  img: HTMLImageElement,
  canvasW = 1080,
  canvasH = 1920
): Promise<PreparedSceneImage> {
  try {
    if (typeof img.decode === "function") {
      await img.decode();
    }
  } catch {
    // Segue com a imagem já carregada
  }
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) return img;

  const coverScale = Math.max(canvasW / nw, canvasH / nh);
  const coverW = nw * coverScale;
  const coverH = nh * coverScale;

  // Se a imagem for muito maior que 1.45x do tamanho cover, reduz uma vez para ~1.35x num canvas offscreen
  if (nw > coverW * 1.45 || nh > coverH * 1.45) {
    try {
      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.round(coverW * 1.35));
      off.height = Math.max(1, Math.round(coverH * 1.35));
      const octx = off.getContext("2d");
      if (octx) {
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = "high";
        octx.drawImage(img, 0, 0, off.width, off.height);
        return off;
      }
    } catch {
      return img;
    }
  }

  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(img);
    } catch {
      return img;
    }
  }

  return img;
}

const stamp = (value: number) => {
  const m = Math.floor(value / 60);
  return `${m}:${(value % 60).toFixed(1).padStart(4, "0")}`;
};
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function cameraZoom(progress: number, maxScale: number): number {
  // Mantém a aproximação com a curva já aprovada e prolonga ligeiramente
  // o afastamento para que a saída não pareça acelerada.
  const p = clamp(progress, 0, 1);
  const zoomInEnd = 0.48;
  if (p <= zoomInEnd) {
    const t = p / zoomInEnd;
    const easedIn = t * t * (3 - 2 * t);
    return 1 + (maxScale - 1) * easedIn;
  }
  const t = (p - zoomInEnd) / (1 - zoomInEnd);
  const easedOut = t * t * (3 - 2 * t);
  return maxScale - (maxScale - 1) * easedOut;
}

type ImageSubtitleChunk = {
  startTime: number;
  endTime: number;
  words: WhiteboardWord[];
};

function buildImageSubtitleChunks(words: WhiteboardWord[]): ImageSubtitleChunk[] {
  if (!words.length) return [];
  const chunks: ImageSubtitleChunk[] = [];
  let currentWords: WhiteboardWord[] = [];
  let charCount = 0;

  const flush = () => {
    if (!currentWords.length) return;
    chunks.push({
      startTime: currentWords[0].ini,
      endTime: currentWords[currentWords.length - 1].fim,
      words: currentWords,
    });
    currentWords = [];
    charCount = 0;
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const token = String(word.w ?? "").trim();
    if (!token) continue;
    const prev = currentWords[currentWords.length - 1];
    const pauseGap = prev ? word.ini - prev.fim : 0;
    const nextChars = charCount + (currentWords.length ? 1 : 0) + token.length;

    if (
      currentWords.length > 0 &&
      (pauseGap > 0.55 || currentWords.length >= 4 || nextChars > 28)
    ) {
      flush();
    }

    currentWords.push({ ...word, w: token });
    charCount += (currentWords.length > 1 ? 1 : 0) + token.length;

    if (/[.!?;:…]$/.test(token)) {
      flush();
    }
  }
  flush();
  return chunks;
}

function drawRoundedBoxPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function isRenderedImageSolidBlack(img: HTMLImageElement): boolean {
  try {
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = 24;
    sampleCanvas.height = 24;
    const sampleCtx = sampleCanvas.getContext("2d");
    if (!sampleCtx) return false;
    sampleCtx.drawImage(img, 0, 0, 24, 24);
    const { data } = sampleCtx.getImageData(0, 0, 24, 24);
    let opaque = 0;
    let maxChannel = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] <= 5) continue;
      opaque++;
      const m = Math.max(data[i], data[i + 1], data[i + 2]);
      if (m > maxChannel) maxChannel = m;
    }
    return opaque === 0 || maxChannel <= 8;
  } catch {
    // Se CORS impedir leitura dos pixels, não bloqueia o carregamento válido
    return false;
  }
}

async function mixNarrationAndSoundtrackToWavUrl(params: {
  voiceBytes: Uint8Array;
  durationSeconds: number;
  selectedTrack: number;
  customSoundtrackBytes: Uint8Array | null;
  soundtrackVolume: number;
  duckOnVoice: boolean;
  words: WhiteboardWord[];
}): Promise<string> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error("AudioContext indisponível");
  const ctx = new AudioCtx();
  try {
    const voiceBuffer = await ctx.decodeAudioData(params.voiceBytes.slice().buffer);
    const sampleRate = voiceBuffer.sampleRate || 44100;
    const totalDuration = Math.max(params.durationSeconds, voiceBuffer.duration, 0.5);
    const totalSamples = Math.max(1, Math.ceil(totalDuration * sampleRate));
    const mixed = new Float32Array(totalSamples);

    const vChannels = voiceBuffer.numberOfChannels || 1;
    const vData: Float32Array[] = [];
    for (let c = 0; c < vChannels; c++) vData.push(voiceBuffer.getChannelData(c));
    const voiceLen = Math.min(totalSamples, voiceBuffer.length);
    for (let i = 0; i < voiceLen; i++) {
      let sum = 0;
      for (let c = 0; c < vChannels; c++) sum += vData[c][i] ?? 0;
      mixed[i] = sum / vChannels;
    }

    let musicMono: Float32Array | null = null;
    if (params.selectedTrack > 0) {
      musicMono = synthesizeWhiteboardTrack(
        params.selectedTrack,
        Math.max(1, Math.ceil(totalDuration)),
        sampleRate
      );
    } else if (params.selectedTrack === -1 && params.customSoundtrackBytes) {
      const bgmBuffer = await ctx.decodeAudioData(params.customSoundtrackBytes.slice().buffer);
      const mChannels = bgmBuffer.numberOfChannels || 1;
      const mRate = bgmBuffer.sampleRate || sampleRate;
      const mLen = bgmBuffer.length;
      if (mLen > 0) {
        const mData: Float32Array[] = [];
        for (let c = 0; c < mChannels; c++) mData.push(bgmBuffer.getChannelData(c));
        musicMono = new Float32Array(totalSamples);
        const ratio = mRate / sampleRate;
        for (let i = 0; i < totalSamples; i++) {
          const srcPos = (i * ratio) % mLen;
          const idx0 = Math.floor(srcPos);
          const idx1 = (idx0 + 1) % mLen;
          const frac = srcPos - idx0;
          let sample = 0;
          for (let c = 0; c < mChannels; c++) {
            const ch = mData[c];
            sample += (ch[idx0] ?? 0) * (1 - frac) + (ch[idx1] ?? 0) * frac;
          }
          musicMono[i] = sample / mChannels;
        }
      }
    }

    if (musicMono && musicMono.length > 0) {
      const vol = clamp(params.soundtrackVolume, 0, 1);
      const words = params.words;
      let wi = 0;
      let env = 1;
      const fadeInSamples = Math.min(totalSamples, Math.round(0.4 * sampleRate));
      const fadeOutSamples = Math.min(totalSamples, Math.round(1.2 * sampleRate));

      for (let i = 0; i < totalSamples; i++) {
        const tt = i / sampleRate;
        if (params.duckOnVoice && words.length > 0) {
          while (wi < words.length && words[wi].fim < tt) wi++;
          const speaking = wi < words.length && words[wi].ini <= tt + 0.05;
          env += ((speaking ? 0.36 : 1) - env) * 0.0014;
        } else {
          env = 1;
        }
        let edgeFade = 1;
        if (fadeInSamples > 0 && i < fadeInSamples) edgeFade = i / fadeInSamples;
        if (fadeOutSamples > 0 && totalSamples - i < fadeOutSamples) {
          edgeFade = Math.min(edgeFade, (totalSamples - i) / fadeOutSamples);
        }
        const musicSample = (musicMono[i % musicMono.length] ?? 0) * vol * env * edgeFade;
        mixed[i] = Math.max(-0.98, Math.min(0.98, mixed[i] + musicSample));
      }
    }

    const wavBytes = encodeMonoWavBytes(mixed, sampleRate);
    return URL.createObjectURL(new Blob([new Uint8Array(wavBytes)], { type: "audio/wav" }));
  } finally {
    void ctx.close().catch(() => {});
  }
}

export default function HybridVideoWorkspace({
  idiomaPadrao = "Português (Brasil)",
  planoGeracao = "free",
  pendingExternalPackage = null,
  onConsumeExternalPackage,
}: HybridVideoWorkspaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transitionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const bgmRef = useRef<HTMLAudioElement>(null);
  const exportAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewCtrlRef = useRef<SoundtrackPreviewController | null>(null);
  const voiceAudioBufferRef = useRef<AudioBuffer | null>(null);
  const customBgmUrlRef = useRef("");
  const synthBgmUrlRef = useRef("");
  const duckEnvRef = useRef(1);
  const soundtrackVolumeRef = useRef(0.28);
  const duckOnVoiceRef = useRef(true);
  const imageRefs = useRef<Record<string, HTMLImageElement>>({});
  const preparedImageRefs = useRef<Record<string, PreparedSceneImage>>({});
  const videoIdRef = useRef("");
  const projectCreationPromiseRef = useRef<Promise<void> | null>(null);
  const restoringProjectRef = useRef(false);
  const projectSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animationRef = useRef<number | null>(null);
  const scenesRef = useRef<Scene[]>([]);
  const wordsRef = useRef<WhiteboardWord[]>([]);
  const subtitleChunksRef = useRef<ImageSubtitleChunk[]>([]);
  const durationRef = useRef(0);
  const playingRef = useRef(false);
  const mistAssetsRef = useRef<MistFxAssets | null>(null);
  const ambientParticlesBySceneRef = useRef<Record<string, AmbientParticle[]>>({});
  const ambientParticleCountRef = useRef<number>(Math.max(MIN_AMBIENT_PARTICLES, AMBIENT_PARTICLE_COUNT));

  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [projectTitle, setProjectTitle] = useState("Meu Projeto de Vídeo");
  const [projectSaveState, setProjectSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [projectListOpen, setProjectListOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<Array<{id:string;title:string;format:string;audio_duration_seconds:number;updated_at:string}>>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [restoringProjectId, setRestoringProjectId] = useState<string | null>(null);
  const [restoreProgress, setRestoreProgress] = useState({ stage: 0, detail: "", audioPercent: 0, imagesDone: 0, imagesTotal: 0 });
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [projectPendingDeletion, setProjectPendingDeletion] = useState<{id:string;title:string;format:string;audio_duration_seconds:number;updated_at:string} | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [idioma, setIdioma] = useState(idiomaPadrao);
  const [videoFormat, setVideoFormat] = useState<VideoFormat>("horizontal");
  const [exportQuality, setExportQuality] = useState<ExportQuality>("1080p");
  const [exportContainer, setExportContainer] = useState<ExportContainer>("mp4");
  const [showWatermark, setShowWatermark] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoYoutubePack, setAutoYoutubePack] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [imageStyle, setImageStyle] = useState<ImageStyleId>("biblical_classical");
  const [visualPreset, setVisualPreset] = useState<VisualPresetId>("noir");
  const visualPresetRef = useRef<VisualPresetId>("noir");
  const videoFormatRef = useRef<VideoFormat>("horizontal");
  const exportQualityRef = useRef<ExportQuality>("1080p");
  const showWatermarkRef = useRef(false);
  const showCaptionsRef = useRef(true);
  const autoYoutubePackRef = useRef(true);
  const canvasDims = getVideoDimensions(videoFormat, exportQuality);
  const [audio, setAudio] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [words, setWords] = useState<WhiteboardWord[]>([]);
  const [duration, setDuration] = useState(0);
  const [notes, setNotes] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [imageProgress, setImageProgress] = useState({ done: 0, total: 0 });
  const [imageQueueBusy, setImageQueueBusy] = useState(false);
  const [imageGenerationPaused, setImageGenerationPaused] = useState(false);
  const [copiedImagePromptSceneId, setCopiedImagePromptSceneId] = useState<string | null>(null);
  const [uploadingImageSceneId, setUploadingImageSceneId] = useState<string | null>(null);
  const [expandedSceneSettings, setExpandedSceneSettings] = useState<Record<string, boolean>>({});
  const [deletingSavedImages, setDeletingSavedImages] = useState(false);
  const [confirmDeleteImagesOpen, setConfirmDeleteImagesOpen] = useState(false);
  const [voicePromptSceneId, setVoicePromptSceneId] = useState<string | null>(null);
  const [directorSceneId, setDirectorSceneId] = useState<string | null>(null);
  const [directorCount, setDirectorCount] = useState(2);
  const [directorCommand, setDirectorCommand] = useState("");
  const [directorParts, setDirectorParts] = useState<DirectedScenePart[]>([]);
  const [directorBusy, setDirectorBusy] = useState(false);
  const [directorPrepared, setDirectorPrepared] = useState(false);
  const [visualTab, setVisualTab] = useState<"preview" | "library">("preview");
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [editorTab, setEditorTab] = useState<"video" | "audio" | "captions" | "kinetic" | "images" | "themes">("video");
  const [busy, setBusy] = useState(false);
  const [processingStage, setProcessingStage] = useState<HybridProcessingStage>("idle");
  const [chunkProgress, setChunkProgress] = useState({ completed: 0, total: 0, current: 0 });
  const [exporting, setExporting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(""), 6500);
    return () => window.clearTimeout(timeout);
  }, [status]);

  useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => setError(""), 30000);
    return () => window.clearTimeout(timeout);
  }, [error]);
  const [provider, setProvider] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoMime, setVideoMime] = useState("");
  const [youtubeMetadata, setYoutubeMetadata] = useState<YouTubeMetadata | null>(null);
  const [youtubeThumbnail, setYoutubeThumbnail] = useState("");
  const [youtubeAssetsBusy, setYoutubeAssetsBusy] = useState(false);
  const [youtubeCopied, setYoutubeCopied] = useState("");

  const [selectedTrack, setSelectedTrack] = useState<number>(5);
  const [customSoundtrack, setCustomSoundtrack] = useState<{
    name: string;
    url: string;
    bytes: Uint8Array;
  } | null>(null);
  const [synthesizedBgmUrl, setSynthesizedBgmUrl] = useState("");
  const [soundtrackVolume, setSoundtrackVolume] = useState(0.35);
  const [duckOnVoice, setDuckOnVoice] = useState(true);
  const [previewWithVoice, setPreviewWithVoice] = useState(true);
  const [previewTrackId, setPreviewTrackId] = useState<number | null>(null);
  const [hasVoiceBuffer, setHasVoiceBuffer] = useState(false);
  const [timelineWaveform, setTimelineWaveform] = useState<number[]>(() =>
    Array.from({ length: 72 }, (_, i) => 22 + ((i * 19) % 72)),
  );

  const activeBgmUrl =
    selectedTrack === -1
      ? customSoundtrack?.url || ""
      : selectedTrack > 0
      ? synthesizedBgmUrl
      : "";

  useEffect(() => { scenesRef.current = scenes; }, [scenes]);
  useEffect(() => { visualPresetRef.current = visualPreset; }, [visualPreset]);
  useEffect(() => {
    wordsRef.current = words;
    subtitleChunksRef.current = buildImageSubtitleChunks(words);
  }, [words]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  useEffect(() => { showWatermarkRef.current = showWatermark; }, [showWatermark]);
  useEffect(() => { showCaptionsRef.current = showCaptions; }, [showCaptions]);
  useEffect(() => { autoYoutubePackRef.current = autoYoutubePack; }, [autoYoutubePack]);
  useEffect(() => { exportQualityRef.current = exportQuality; }, [exportQuality]);
  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = isMuted;
    if (bgmRef.current) bgmRef.current.muted = isMuted;
  }, [isMuted]);
  useEffect(() => {
    soundtrackVolumeRef.current = soundtrackVolume;
    if (bgmRef.current && !playingRef.current) {
      bgmRef.current.volume = clamp(soundtrackVolume, 0, 1);
    }
  }, [soundtrackVolume]);
  useEffect(() => {
    duckOnVoiceRef.current = duckOnVoice;
  }, [duckOnVoice]);

  useEffect(() => {
    if (selectedTrack <= 0) {
      setSynthesizedBgmUrl(old => {
        if (old) URL.revokeObjectURL(old);
        synthBgmUrlRef.current = "";
        return "";
      });
      return;
    }
    const trackDur = Math.max(24, Math.min(180, Math.ceil(duration || 24)));
    const samples = synthesizeWhiteboardTrack(
      selectedTrack,
      trackDur,
      WHITEBOARD_PREVIEW_SAMPLE_RATE
    );
    const wavBytes = encodeMonoWavBytes(samples, WHITEBOARD_PREVIEW_SAMPLE_RATE);
    const nextUrl = URL.createObjectURL(
      new Blob([new Uint8Array(wavBytes)], { type: "audio/wav" })
    );
    setSynthesizedBgmUrl(old => {
      if (old) URL.revokeObjectURL(old);
      synthBgmUrlRef.current = nextUrl;
      return nextUrl;
    });
  }, [selectedTrack, duration]);

  useEffect(() => () => {
    previewCtrlRef.current?.stop();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
  }, [audioUrl, videoUrl]);

  useEffect(() => () => {
    if (synthBgmUrlRef.current) URL.revokeObjectURL(synthBgmUrlRef.current);
    if (customBgmUrlRef.current) URL.revokeObjectURL(customBgmUrlRef.current);
  }, []);

  const activeSceneAt = useCallback((time: number) => {
    const list = scenesRef.current;
    const index = list.findIndex((scene, i) =>
      time >= scene.startTime && (time < scene.endTime || i === list.length - 1 && time <= scene.endTime)
    );
    return Math.max(0, index);
  }, []);

  // Camada única de tipografia sincronizada. É desenhada por cima de ambos os motores,
  // para que a escolha Whiteboard nunca esconda nem congele a palavra principal.
  const drawKineticWord = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    const W = ctx.canvas.width || getVideoDimensions(videoFormatRef.current).W;
    const H = ctx.canvas.height || getVideoDimensions(videoFormatRef.current).H;
    const list = wordsRef.current;
    if (!list.length) return;

    // Preferir a palavra cujo intervalo contém o instante. Em pequenas lacunas
    // entre timestamps, manter a palavra anterior até começar a seguinte.
    let activeIndex = list.findIndex(word => time >= word.ini && time < word.fim);
    if (activeIndex < 0) {
      activeIndex = list.findIndex(word => time < word.ini);
      activeIndex = activeIndex <= 0 ? 0 : activeIndex - 1;
    }
    const active = list[activeIndex];
    if (!active) return;

    const word = String(active.w ?? "").trim().toLocaleUpperCase();
    if (!word) return;

    const elapsed = clamp((time - active.ini) / Math.max(.08, active.fim - active.ini), 0, 1);
    const fadeIn =
      activeIndex === 0 && time <= active.ini + 0.14
        ? 1
        : clamp(0.28 + elapsed / 0.14, 0, 1);
    const scale =
      activeIndex === 0 && time <= active.ini
        ? 1
        : 0.86 + 0.14 * (1 - Math.pow(1 - elapsed, 3));
    const maxWidth = W - (W > H ? 240 : 120);
    let size = Math.min(300, Math.round(H * 0.24));
    const preset = visualPresetRef.current;
    ctx.save();
    ctx.font = preset === "dossier" ? `700 ${size}px Georgia, "Times New Roman", serif` : `800 ${size}px "Courier New", monospace`;
    while (ctx.measureText(word).width > maxWidth && size > 64) {
      size -= 8;
      ctx.font = preset === "dossier" ? `700 ${size}px Georgia, "Times New Roman", serif` : `800 ${size}px "Courier New", monospace`;
    }
    const palette = preset === "dossier" ? ["#C49A45", "#E8D9B8", "#A7B7C8"] : ["#D7A64A", "#62C7B8", "#E58B78"];
    const color = palette[activeIndex % palette.length];
    ctx.globalAlpha = fadeIn;
    ctx.translate(W / 2, H * .5);
    ctx.scale(scale, scale);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = preset === "dossier" ? `700 ${size}px Georgia, "Times New Roman", serif` : `800 ${size}px "Courier New", monospace`;
    ctx.lineJoin = "round";
    ctx.lineWidth = preset === "dossier" ? 5 : 8;
    ctx.strokeStyle = preset === "dossier" ? "rgba(12,25,43,.82)" : "rgba(0,0,0,.82)";
    ctx.strokeText(word, 0, 0, maxWidth);
    const glowIntensity = clamp(TEXT_GLOW_INTENSITY, 0, 1);
    if (glowIntensity > 0) {
      ctx.globalAlpha = fadeIn * glowIntensity;
      ctx.shadowColor = color;
      ctx.shadowBlur = 7;
      ctx.fillStyle = color;
      ctx.fillText(word, 0, 0, maxWidth);
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
    ctx.globalAlpha = fadeIn;
    ctx.fillStyle = color;
    ctx.fillText(word, 0, 0, maxWidth);
    ctx.restore();
  }, []);

  const drawKinetic = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    const dims = getVideoDimensions(videoFormatRef.current, exportQualityRef.current);
    const W = ctx.canvas.width || dims.W;
    const H = ctx.canvas.height || dims.H;
    const preset = visualPresetRef.current;
    if (preset === "dossier") {
      ctx.fillStyle = "#101D31";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(225,211,181,.10)";
      ctx.lineWidth = 1;
      const grid = Math.max(28, Math.round(W / 42));
      for (let x = 0; x < W; x += grid) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += grid) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      const margin = W * .075;
      ctx.fillStyle = "#EDE5D3";
      ctx.fillRect(margin, H * .19, W - margin * 2, H * .62);
      ctx.strokeStyle = "rgba(130,105,65,.28)";
      ctx.strokeRect(margin + 12, H * .19 + 12, W - margin * 2 - 24, H * .62 - 24);
      ctx.fillStyle = "#9B793E";
      ctx.fillRect(margin, H * .19, W - margin * 2, Math.max(8, H * .008));
      ctx.fillStyle = "#8B754E";
      ctx.font = `600 ${Math.max(18, Math.round(H * .018))}px Georgia, serif`;
      ctx.textAlign = "left"; ctx.textBaseline = "top";
    } else {
      ctx.fillStyle = "#111315";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(210,220,218,.07)"; ctx.lineWidth = 1;
      const grid = Math.max(36, Math.round(W / 34));
      for (let x = 0; x < W; x += grid) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += grid) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "rgba(215,166,74,.10)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#D7A64A"; ctx.fillRect(W * .09, H * .22, W * .055, Math.max(5, H * .006));
      ctx.fillStyle = "rgba(245,245,240,.56)";
      ctx.font = `600 ${Math.max(18, Math.round(H * .018))}px "Courier New", monospace`;
      ctx.textAlign = "left"; ctx.textBaseline = "top";
    }
    drawKineticWord(ctx, time);
  }, [drawKineticWord]);

  const drawImageSubtitle = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    const chunks = subtitleChunksRef.current;
    if (!chunks.length) return;

    let chunkIndex = -1;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const nextStart = i + 1 < chunks.length ? chunks[i + 1].startTime : chunk.endTime + 0.35;
      const holdUntil = Math.min(chunk.endTime + 0.3, nextStart);
      if (time >= chunk.startTime && time <= holdUntil) {
        chunkIndex = i;
        break;
      }
    }
    if (chunkIndex < 0) return;

    const chunk = chunks[chunkIndex];
    let activeWordIdx = chunk.words.findIndex(w => time >= w.ini && time < w.fim);
    if (activeWordIdx < 0) {
      for (let i = chunk.words.length - 1; i >= 0; i--) {
        if (time >= chunk.words[i].ini) {
          activeWordIdx = i;
          break;
        }
      }
    }

    const dims = getVideoDimensions(videoFormatRef.current, exportQualityRef.current);
    const W = ctx.canvas.width || dims.W;
    const H = ctx.canvas.height || dims.H;
    const isHorizontal = W > H;
    const scaleFactor = Math.max(0.42, Math.min(W, H) / 1080);
    const maxTextWidth = isHorizontal ? Math.min(W * 0.72, W - Math.round(240 * scaleFactor)) : W - Math.round(140 * scaleFactor);
    let fontSize = Math.round((isHorizontal ? 48 : 52) * scaleFactor);

    ctx.save();
    const layoutLines = (size: number) => {
      ctx.font = `700 ${size}px "Inter", "Segoe UI", Arial, sans-serif`;
      const spaceW = ctx.measureText(" ").width;
      const measured = chunk.words.map((word, idx) => ({
        word,
        idx,
        width: ctx.measureText(word.w).width,
      }));
      const totalSingle =
        measured.reduce((sum, item) => sum + item.width, 0) +
        Math.max(0, measured.length - 1) * spaceW;

      if (totalSingle <= maxTextWidth || measured.length <= 1) {
        return {
          spaceW,
          lines: [{ items: measured, width: totalSingle }],
        };
      }

      const splitAt = Math.ceil(measured.length / 2);
      const first = measured.slice(0, splitAt);
      const second = measured.slice(splitAt);
      const widthA =
        first.reduce((sum, item) => sum + item.width, 0) +
        Math.max(0, first.length - 1) * spaceW;
      const widthB =
        second.reduce((sum, item) => sum + item.width, 0) +
        Math.max(0, second.length - 1) * spaceW;
      return {
        spaceW,
        lines: [
          { items: first, width: widthA },
          { items: second, width: widthB },
        ],
      };
    };

    let layout = layoutLines(fontSize);
    const minSubFont = Math.max(18, Math.round(38 * scaleFactor));
    while (
      fontSize > minSubFont &&
      layout.lines.some(line => line.width > maxTextWidth)
    ) {
      fontSize -= 2;
      layout = layoutLines(fontSize);
    }

    const lineHeight = Math.round(fontSize * 1.28);
    const maxLineWidth = Math.max(...layout.lines.map(line => line.width));
    const padX = Math.round(32 * scaleFactor);
    const padY = Math.round(18 * scaleFactor);
    const boxW = Math.min(W - Math.round(88 * scaleFactor), maxLineWidth + padX * 2);
    const boxH = layout.lines.length * lineHeight + padY * 2;
    const fadeIn = clamp((time - chunk.startTime) / 0.12, 0, 1);
    const offsetY = (1 - fadeIn) * 6;
    const centerY = (isHorizontal ? H * 0.86 : H * 0.83) + offsetY;
    const boxX = (W - boxW) / 2;
    const boxY = centerY - boxH / 2;

    ctx.globalAlpha = fadeIn;
    drawRoundedBoxPath(ctx, boxX, boxY, boxW, boxH, 22);
    ctx.fillStyle = "rgba(8, 10, 16, 0.58)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";

    for (let li = 0; li < layout.lines.length; li++) {
      const line = layout.lines[li];
      const lineY = boxY + padY + lineHeight * (li + 0.5);
      let cursorX = (W - line.width) / 2;
      for (const item of line.items) {
        const isActive = item.idx === activeWordIdx;
        ctx.strokeText(item.word.w, cursorX, lineY);
        ctx.fillStyle = isActive ? "#FDE047" : "#F8FAFC";
        ctx.fillText(item.word.w, cursorX, lineY);
        cursorX += item.width + layout.spaceW;
      }
    }

    ctx.restore();
  }, []);

  const renderSingleScene = useCallback((
    ctx: CanvasRenderingContext2D,
    list: Scene[],
    targetIndex: number,
    t: number
  ) => {
    const scene = list[targetIndex];
    if (!scene) return;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const priorImageScenes = list.slice(0, targetIndex).filter(item => item.engine === "image").length;
    if (scene.engine === "kinetic") {
      drawKinetic(ctx, t);
      return;
    }

    const source = preparedImageRefs.current[scene.id] || imageRefs.current[scene.id];
    const srcW = source
      ? source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width
      : 0;
    const srcH = source
      ? source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height
      : 0;
    const sourceReady = Boolean(
      source &&
        srcW > 0 &&
        srcH > 0 &&
        (!(source instanceof HTMLImageElement) || source.complete)
    );

    if (!source || !sourceReady) {
      ctx.fillStyle = "#08080B";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#A78BFA";
      ctx.font = "bold 42px Arial";
      ctx.textAlign = "center";
      ctx.fillText(scene.imageStatus === "error" ? "Imagem indisponível" : "A preparar imagem…", W / 2, H / 2);
      return;
    }

    const localSceneTime = Math.max(0, t - scene.startTime);
    const sceneDuration = Math.max(0.25, scene.endTime - scene.startTime);
    const slideProgress = getHtmlSlideProgress(localSceneTime, sceneDuration);
    const cycleStyle = getCinematicSlideStyle(priorImageScenes, {
      composition: scene.imageCompositionOverride,
    });
    const manualMotion = scene.cameraMotionOverride && scene.cameraMotionOverride !== "auto"
      ? scene.cameraMotionOverride
      : undefined;
    const motion = manualMotion || scene.cameraMotion || "zoom";
    const direction = scene.cameraDirection || cycleStyle.direction;
    const intensity = clamp(scene.cameraIntensityOverride ?? scene.cameraIntensity ?? 0.3, 0.15, 0.65);
    const motionSpeed = scene.cameraIntensityOverride !== undefined
      ? 1 + ((scene.cameraIntensityOverride - 0.15) / 0.5) * 3
      : CINEMATIC_HTML_MOTION_SPEED;

    drawCinematicSlide(ctx, source, srcW, srcH, {
      composition: cycleStyle.composition,
      motion: ENABLE_CAMERA_FX ? motion : "zoom",
      direction,
      intensity,
      speed: motionSpeed,
      progress: slideProgress,
      presentationMode: "html",
      sceneIndex: priorImageScenes,
      slideTime: localSceneTime,
      particleTime: localSceneTime,
      title: scene.slideTitle,
      subtitle: scene.slideSubtitle,
    });

    const requestedEffect = scene.environmentEffectOverride && scene.environmentEffectOverride !== "auto"
      ? scene.environmentEffectOverride
      : scene.environmentEffect || "none";
    const effect = (requestedEffect as string) === "dust" || (requestedEffect as string) === "fog" ? "none" : requestedEffect;
    const strength = clamp(scene.environmentIntensityOverride ?? scene.environmentIntensity ?? 0, 0, 0.5);
    if (effect !== "none" && strength > 0.01) {
      try {
        let particles = ambientParticlesBySceneRef.current[scene.id];
        if (!particles) {
          particles = buildSceneAmbientParticles(scene.id, W, H);
          ambientParticlesBySceneRef.current[scene.id] = particles;
        }
        const count = Math.min(particles.length, Math.max(8, Math.round(particles.length * strength / 0.3)));
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        for (let i = 0; i < count; i++) {
          const particle = particles[i];
          const phase = ((t * (effect === "rain" ? 0.85 : effect === "snow" ? 0.12 : 0.045) + particle.y0 / H) % 1 + 1) % 1;
          const px = (particle.x0 + Math.sin(t * particle.swayFreq + particle.swayPhase) * particle.swayAmp + W) % W;
          const py = effect === "smoke"
            ? H - phase * H * 0.72 - Math.sin(t * 0.7 + particle.swayPhase) * 24
            : (particle.y0 + phase * H) % H;
          ctx.globalAlpha = Math.min(0.88, particle.alpha * strength * (effect === "smoke" ? 5.5 : 3.2));
          if (effect === "rain") {
            ctx.strokeStyle = "rgba(205,225,255,.85)";
            ctx.lineWidth = Math.max(1, particle.radius * 0.18);
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 5, py + 24); ctx.stroke();
          } else if (effect === "snow") {
            ctx.fillStyle = "rgba(255,255,255,.92)";
            ctx.beginPath(); ctx.arc(px, py, Math.max(1.2, particle.radius * 0.45), 0, Math.PI * 2); ctx.fill();
          } else if (effect === "smoke") {
            ctx.fillStyle = "rgba(205,205,205,.62)";
            ctx.beginPath(); ctx.arc(px, py, particle.radius * (4 + phase * 4), 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
      } catch {
        // Um efeito ambiental nunca pode interromper a composição do vídeo.
      }
    }
  }, [drawKinetic]);

  const renderFrame = useCallback((time: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const list = scenesRef.current;
    if (!list.length) return;
    const totalDur = Math.max(0, durationRef.current);
    const t = clamp(time, 0, totalDur);
    const index = activeSceneAt(t);
    const scene = list[index];
    if (!scene) return;

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const sceneDur = Math.max(0.25, scene.endTime - scene.startTime);
    const trDuration = Math.min(CINEMATIC_TRANSITION_SECONDS, Math.max(0.18, sceneDur * 0.45));
    const local = t - scene.startTime;

    const resolvedTransition: CinematicSlideTransition =
      index <= 0
        ? "none"
        : scene.slideTransitionOverride && scene.slideTransitionOverride !== "auto"
        ? scene.slideTransitionOverride
        : scene.slideTransition && scene.slideTransition !== "none"
        ? scene.slideTransition
        : getHtmlTransitionForSceneIndex(index);

    if (index > 0 && resolvedTransition !== "none" && local >= 0 && local < trDuration) {
      renderSingleScene(ctx, list, index - 1, t);

      let offCanvas = transitionCanvasRef.current;
      if (!offCanvas) {
        offCanvas = document.createElement("canvas");
        transitionCanvasRef.current = offCanvas;
      }
      if (offCanvas.width !== canvas.width || offCanvas.height !== canvas.height) {
        offCanvas.width = canvas.width;
        offCanvas.height = canvas.height;
      }
      const offCtx = offCanvas.getContext("2d");
      if (offCtx) {
        offCtx.clearRect(0, 0, offCanvas.width, offCanvas.height);
        renderSingleScene(offCtx, list, index, t);
        drawCinematicTransition(ctx, offCanvas, resolvedTransition, local / trDuration);
      } else {
        renderSingleScene(ctx, list, index, t);
      }
    } else {
      renderSingleScene(ctx, list, index, t);
    }

    if (scene.engine !== "kinetic" && showCaptionsRef.current) {
      drawImageSubtitle(ctx, t);
    }

    if (showWatermarkRef.current) {
      const W = canvas.width;
      const H = canvas.height;
      const wmScale = Math.max(0.45, Math.min(W, H) / 1080);
      ctx.save();
      ctx.globalAlpha = 0.72;
      const pad = Math.round(32 * wmScale);
      const pillH = Math.round(44 * wmScale);
      const fontSz = Math.round(22 * wmScale);
      ctx.font = `800 ${fontSz}px "Plus Jakarta Sans", "Inter", Arial, sans-serif`;
      const textW = ctx.measureText("Ohóna Vídeo").width;
      const pillW = Math.round(textW + 56 * wmScale);
      drawRoundedBoxPath(ctx, pad, pad, pillW, pillH, 12 * wmScale);
      ctx.fillStyle = "rgba(15, 23, 42, 0.52)";
      ctx.fill();
      ctx.fillStyle = "#5B4AF4";
      ctx.beginPath();
      const ix = pad + 16 * wmScale;
      const iy = pad + pillH / 2;
      const ir = 8 * wmScale;
      ctx.moveTo(ix, iy - ir);
      ctx.lineTo(ix + ir * 1.5, iy);
      ctx.lineTo(ix, iy + ir);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("Ohóna Vídeo", pad + 38 * wmScale, iy);
      ctx.restore();
    }

    if (totalDur > 0.8) {
      const globalFade = getGlobalCinemaFadeAlpha(t, totalDur);
      if (globalFade > 0) {
        ctx.fillStyle = `rgba(0,0,0,${globalFade})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [activeSceneAt, drawImageSubtitle, renderSingleScene]);


  async function createPersistentProject(file: File, projectWords: WhiteboardWord[], projectDuration: number, titleOverride?: string) {
    if (restoringProjectRef.current) return;
    if (videoIdRef.current) return;
    if (projectCreationPromiseRef.current) {
      await projectCreationPromiseRef.current;
      return;
    }

    const creation = (async () => {
      if (file.size > 50 * 1024 * 1024) throw new Error("O áudio excede o limite de 50 MB.");
      setProjectSaveState("saving");
      setStatus("A guardar o projeto e o áudio original no armazenamento seguro…");
      const audioMime = file.type || inferAudioMimeType(file.name);
      const response = await fetch("/api/hybrid/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: audioMime,
          fileSize: file.size,
          title: titleOverride?.trim() || projectTitle,
          format: videoFormatRef.current,
          duration: projectDuration,
          words: projectWords,
          notes,
        }),
      });
      const parsed = await parseApiJsonResponse<{project?:{id:string};upload?:{path:string;token:string}}>(response);
      if (!parsed.ok || !parsed.data?.project?.id || !parsed.data.upload?.path || !parsed.data.upload.token) {
        throw new Error(parsed.errorMessage || "Não foi possível preparar o armazenamento do projeto.");
      }

      const projectId = parsed.data.project.id;
      try {
        const supabase = createSupabaseBrowserClient();
        try {
          const { error: uploadError } = await supabase.storage
            .from("hybrid-video-assets")
            .uploadToSignedUrl(parsed.data.upload.path, parsed.data.upload.token, file, { contentType: audioMime });
          if (uploadError) {
            const storageError = new Error(uploadError.message);
            storageError.name = "StorageUploadError";
            throw storageError;
          }
        } catch (uploadFailure) {
          const failure = uploadFailure instanceof Error
            ? uploadFailure
            : new Error(String(uploadFailure || "Erro desconhecido"));
          const diagnosticId = crypto.randomUUID();
          const networkFailure =
            failure instanceof TypeError ||
            /failed to fetch|networkerror|load failed|fetch failed/i.test(failure.message);
          const diagnostic = {
            diagnosticId,
            stage: "audio_storage_upload",
            projectId,
            origin: window.location.origin,
            online: navigator.onLine,
            fileSizeBytes: file.size,
            fileSizeMB: Number((file.size / (1024 * 1024)).toFixed(2)),
            mimeType: audioMime,
            fileExtension: file.name.split(".").pop()?.toLowerCase() || "unknown",
            errorName: failure.name,
            errorMessage: failure.message,
            likelyNetworkOrCorsFailure: networkFailure,
            timestamp: new Date().toISOString(),
          };
          console.error("[Ohóna Vídeo] Falha no upload do áudio original", diagnostic, uploadFailure);
          const explanation = "Não foi possível enviar o áudio para a tua biblioteca. Verifica a ligação à internet e tenta novamente. Se o problema persistir, informa o suporte do código de diagnóstico abaixo.";
          const diagnosticDetails = [
            `ID=${diagnosticId}`,
            `ficheiro=${diagnostic.fileSizeMB}MB`,
            `MIME=${diagnostic.mimeType}`,
          ].join(" | ");
          throw new Error(
            `Falha ao enviar o áudio original para o armazenamento. ${explanation} ${diagnosticDetails}`
          );
        }
        videoIdRef.current = projectId;
        try { localStorage.setItem("hybrid-video:last-id", projectId); } catch {}
        setProjectSaveState("saved");
        setStatus("Projeto e áudio original guardados. Pronto para gerar o vídeo.");
      } catch (error) {
        await fetch("/api/hybrid/projects/" + encodeURIComponent(projectId), { method: "DELETE" }).catch(() => {});
        throw error;
      }
    })();

    projectCreationPromiseRef.current = creation;
    try {
      await creation;
    } catch (error) {
      setProjectSaveState("error");
      throw error;
    } finally {
      if (projectCreationPromiseRef.current === creation) projectCreationPromiseRef.current = null;
    }
  }

  async function refreshSavedProjects() {
    setProjectsLoading(true);
    try {
      const response = await fetch("/api/hybrid/projects", { cache: "no-store" });
      const parsed = await parseApiJsonResponse<{projects?:typeof savedProjects}>(response);
      if (!parsed.ok) throw new Error(parsed.errorMessage || "Falha ao listar projetos.");
      setSavedProjects(parsed.data?.projects || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível listar os projetos."); }
    finally { setProjectsLoading(false); }
  }

  async function deletePersistentProject(project: typeof savedProjects[number]) {
    if (deletingProjectId) return;
    setDeletingProjectId(project.id);
    setError("");
    setStatus(`A eliminar o projeto "${project.title}" do armazenamento…`);
    try {
      const response = await fetch("/api/hybrid/projects/" + encodeURIComponent(project.id), {
        method: "DELETE",
        cache: "no-store",
      });
      const parsed = await parseApiJsonResponse<{ deleted?: boolean; erro?: string }>(response);
      if (!parsed.ok || !parsed.data?.deleted) {
        throw new Error(parsed.errorMessage || parsed.data?.erro || "Não foi possível eliminar o projeto.");
      }

      invalidateAllHybridVideoCache(project.id);
      setSavedProjects(current => current.filter(item => item.id !== project.id));
      if (videoIdRef.current === project.id) {
        videoIdRef.current = "";
        try {
          if (localStorage.getItem("hybrid-video:last-id") === project.id) {
            localStorage.removeItem("hybrid-video:last-id");
          }
        } catch {}
        setProjectSaveState("idle");
      }
      setStatus("Projeto, áudio e imagens associados eliminados com sucesso.");
      setProjectPendingDeletion(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Falha ao eliminar o projeto.");
      setStatus("");
    } finally {
      setDeletingProjectId(null);
      setProjectPendingDeletion(null);
    }
  }

  async function restorePersistentProject(projectId: string) {
    if (restoringProjectId) return;
    setRestoringProjectId(projectId);
    setRestoreProgress({ stage: 0, detail: "A preparar a recuperação…", audioPercent: 0, imagesDone: 0, imagesTotal: 0 });
    setError("");
    setStatus("A recuperar o projeto completo…");
    try {
      setRestoreProgress({ stage: 1, detail: "A consultar os dados e os ficheiros guardados…", audioPercent: 0, imagesDone: 0, imagesTotal: 0 });
      const response = await fetch("/api/hybrid/projects/" + encodeURIComponent(projectId), { cache: "no-store" });
      const parsed = await parseApiJsonResponse<{project?:Record<string,unknown>;images?:Array<{scene_id:string;url:string}>}>(response);
      if (!parsed.ok || !parsed.data?.project) throw new Error(parsed.errorMessage || "Projeto não encontrado.");
      const project = parsed.data.project;
      if (typeof project.audioUrl !== "string" || !project.audioUrl) throw new Error("O áudio original deste projeto não está disponível.");

      setRestoreProgress({ stage: 2, detail: "A descarregar o áudio original…", audioPercent: 0, imagesDone: 0, imagesTotal: 0 });
      const audioResponse = await fetch(project.audioUrl);
      if (!audioResponse.ok) throw new Error("Não foi possível descarregar o áudio guardado.");
      const contentLength = Number(audioResponse.headers.get("content-length") || 0);
      let audioBlob: Blob;
      if (audioResponse.body) {
        const reader = audioResponse.body.getReader();
        const chunks: ArrayBuffer[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            const safeChunk = new ArrayBuffer(value.byteLength);
            new Uint8Array(safeChunk).set(value);
            chunks.push(safeChunk);
            received += value.byteLength;
            const percent = contentLength > 0 ? Math.min(99, Math.round(received / contentLength * 100)) : 0;
            setRestoreProgress(current => ({ ...current, audioPercent: percent, detail: contentLength > 0 ? "A descarregar o áudio… " + percent + "%" : "A receber o áudio… " + (received / 1024 / 1024).toFixed(1) + " MB" }));
          }
        }
        audioBlob = new Blob(chunks, { type: audioResponse.headers.get("content-type") || String(project.audio_mime_type || "audio/mpeg") });
      } else {
        audioBlob = await audioResponse.blob();
        setRestoreProgress(current => ({ ...current, audioPercent: 100 }));
      }
      setRestoreProgress(current => ({ ...current, audioPercent: 100, detail: "Áudio descarregado. A preparar a sincronização…" }));
      const audioFile = new File([audioBlob], String(project.audio_file_name || "narracao-audio"), { type: String(project.audio_mime_type || audioBlob.type || "audio/mpeg") });
      const savedWords = Array.isArray(project.words) ? project.words as WhiteboardWord[] : [];
      const imageMap = new Map((parsed.data.images || []).map(item => [item.scene_id, item.url]));

      restoringProjectRef.current = true;
      videoIdRef.current = projectId;
      try { localStorage.setItem("hybrid-video:last-id", projectId); } catch {}
      setProjectTitle(String(project.title || "Meu Projeto de Vídeo"));
      setVideoFormat(project.format === "vertical" || project.format === "square" ? project.format : "horizontal");
      setNotes(String(project.notes || ""));
      const settings = project.export_settings && typeof project.export_settings === "object" ? project.export_settings as Record<string,unknown> : {};
      if (settings.quality === "480p" || settings.quality === "720p" || settings.quality === "1080p") setExportQuality(settings.quality);
      if (settings.container === "auto" || settings.container === "mp4" || settings.container === "webm") setExportContainer(settings.container);
      if (typeof settings.showCaptions === "boolean") setShowCaptions(settings.showCaptions);
      if (typeof settings.showWatermark === "boolean") setShowWatermark(settings.showWatermark);
      if (typeof settings.selectedTrack === "number") setSelectedTrack(settings.selectedTrack);
      if (typeof settings.soundtrackVolume === "number") setSoundtrackVolume(settings.soundtrackVolume);
      if (typeof settings.duckOnVoice === "boolean") setDuckOnVoice(settings.duckOnVoice);
      if (typeof settings.imageStyle === "string" && IMAGE_STYLES.some(item => item.id === settings.imageStyle)) setImageStyle(settings.imageStyle === "cinematic" || settings.imageStyle === "photorealistic" || settings.imageStyle === "documentary" ? "biblical_classical" : settings.imageStyle as ImageStyleId);
      if (typeof settings.autoYoutubePack === "boolean") setAutoYoutubePack(settings.autoYoutubePack);

      setRestoreProgress(current => ({ ...current, stage: 3, detail: "A restaurar áudio, palavras e sincronização…" }));
      await loadAudio(audioFile, undefined, { durationSeconds: Number(project.audio_duration_seconds || 0), words: savedWords.map(word => ({ word: word.w, start: word.ini, end: word.fim })) });

      const savedScenes = Array.isArray(project.scenes) ? project.scenes as Scene[] : [];
      const restoredPause = savedScenes.some(scene =>
        scene.imagePauseReason === "insufficient_credit" && !imageMap.has(scene.id)
      );
      setImageGenerationPaused(restoredPause);
      const restoredScenes = savedScenes.map(scene => ({
        ...scene,
        imageUrl: scene.engine === "image" ? imageMap.get(scene.id) : undefined,
        imageStatus: scene.engine === "image" ? (imageMap.has(scene.id) ? "ready" as const : "queued" as const) : scene.imageStatus,
        imagePauseReason: imageMap.has(scene.id) ? undefined : scene.imagePauseReason,
      }));
      imageRefs.current = {};
      preparedImageRefs.current = {};
      scenesRef.current = restoredScenes;
      setScenes(restoredScenes);
      const imageScenes = restoredScenes.filter(scene => scene.engine === "image" && scene.imageUrl);
      setRestoreProgress({ stage: 4, detail: "A carregar imagens e a preparar o editor…", audioPercent: 100, imagesDone: 0, imagesTotal: imageScenes.length });
      let imagesDone = 0;
      await Promise.all(imageScenes.map(async scene => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = scene.imageUrl!;
        try {
          await img.decode();
          imageRefs.current[scene.id] = img;
          const dims = getVideoDimensions(project.format === "vertical" || project.format === "square" ? project.format : "horizontal", settings.quality === "480p" || settings.quality === "720p" || settings.quality === "1080p" ? settings.quality : "1080p");
          preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, dims.W, dims.H);
        } catch {
          setScenes(list => list.map(item => item.id === scene.id ? { ...item, imageStatus: "error" } : item));
        } finally {
          imagesDone++;
          setRestoreProgress(current => ({ ...current, imagesDone, detail: "A preparar imagens… " + imagesDone + "/" + imageScenes.length }));
        }
      }));
      setImageProgress({ done: restoredScenes.filter(scene => scene.imageStatus === "ready").length, total: restoredScenes.filter(scene => scene.engine === "image").length });
      setRestoreProgress({ stage: 5, detail: "A finalizar a abertura do projeto…", audioPercent: 100, imagesDone: imageScenes.length, imagesTotal: imageScenes.length });
      setProjectSaveState("saved");
      setStatus(restoredPause
        ? IMAGE_CREDIT_PAUSE_MESSAGE
        : "Projeto recuperado: áudio, sincronização, cenas, imagens e configurações restaurados.");
      if (restoredPause) {
        setVisualTab("library");
        setEditorTab("images");
      }
      requestAnimationFrame(() => renderFrame(0));
      setProjectListOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao recuperar projeto.");
      setStatus("");
    } finally {
      restoringProjectRef.current = false;
      setRestoringProjectId(null);
      setRestoreProgress({ stage: 0, detail: "", audioPercent: 0, imagesDone: 0, imagesTotal: 0 });
    }
  }

  const loadAudio = useCallback(async (
    file: File,
    suppliedSrt?: string,
    suppliedTiming?: {
      durationSeconds?: number;
      words?: Array<{ word: string; start: number; end: number }>;
    },
    titleOverride?: string
  ) => {
    setError("");
    if (file.size > 50 * 1024 * 1024) throw new Error("O áudio excede o limite de 50 MB.");
    if (!restoringProjectRef.current) { videoIdRef.current = ""; try { localStorage.removeItem("hybrid-video:last-id"); } catch {} }
    setStatus("A preparar o áudio e as legendas…");
    setScenes([]);
    setProcessingStage("idle");
    setChunkProgress({ completed: 0, total: 0, current: 0 });
    imageRefs.current = {};
    preparedImageRefs.current = {};
    setImageProgress({ done: 0, total: 0 });
    setVideoUrl(old => { if (old) URL.revokeObjectURL(old); return ""; });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || inferAudioMimeType(file.name);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setAudioUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
    setAudio(file);
    setAudioBytes(bytes);
    voiceAudioBufferRef.current = null;
    setHasVoiceBuffer(false);
    setTimelineWaveform(Array.from({ length: 72 }, (_, i) => 22 + ((i * 19) % 72)));

    let decodedBuffer: AudioBuffer | null = null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
          decodedBuffer = await ctx.decodeAudioData(bytes.slice().buffer);
          voiceAudioBufferRef.current = decodedBuffer;
          setHasVoiceBuffer(true);
          if (decodedBuffer && decodedBuffer.length > 0) {
            const data = decodedBuffer.getChannelData(0);
            const step = Math.max(1, Math.floor(data.length / 72));
            setTimelineWaveform(
              Array.from({ length: 72 }, (_, i) => {
                let peak = 0;
                for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j++) {
                  peak = Math.max(peak, Math.abs(data[j]));
                }
                return Math.max(12, Math.round(peak * 100));
              }),
            );
          }
        } finally {
          void ctx.close().catch(() => {});
        }
      }
    } catch {
      decodedBuffer = null;
      voiceAudioBufferRef.current = null;
      setHasVoiceBuffer(false);
      setTimelineWaveform(Array.from({ length: 72 }, (_, i) => 22 + ((i * 19) % 72)));
    }

    if (suppliedSrt?.trim() || suppliedTiming?.words?.length) {
      const structuredWords = (suppliedTiming?.words ?? [])
        .filter((word) =>
          typeof word.word === "string" &&
          word.word.trim() &&
          Number.isFinite(word.start) &&
          Number.isFinite(word.end) &&
          word.start >= 0 &&
          word.end > word.start
        )
        .map((word) => ({
          w: word.word.trim(),
          ini: Number(word.start),
          fim: Number(word.end),
        }));
      const parsed = structuredWords.length
        ? structuredWords.sort((left, right) => left.ini - right.ini)
        : parseSrtToWords(suppliedSrt || "");
      if (!parsed.length) throw new Error("A transferência não contém timestamps de palavras válidos.");
      setWords(parsed);
      const realDuration = decodedBuffer?.duration || suppliedTiming?.durationSeconds || 0;
      const lastWordEnd = parsed[parsed.length - 1].fim;
      setDuration(Math.max(realDuration, suppliedTiming?.durationSeconds || 0, lastWordEnd));
      const finalDuration = Math.max(realDuration, suppliedTiming?.durationSeconds || 0, lastWordEnd);
      setStatus(`Áudio e sincronização recebidos: ${parsed.length} palavras. Duração integral: ${finalDuration.toFixed(2)}s. SRT original preservado.`);
      await createPersistentProject(file, parsed, finalDuration, titleOverride);
      return;
    }

    if (!decodedBuffer) {
      throw new Error("Não foi possível descodificar este áudio no navegador para o dividir com segurança. Converta-o para MP3, M4A ou WAV e tente novamente.");
    }

    const chunks = splitAudioBufferForTranscription(decodedBuffer, {
      maxChunkSeconds: 90,
      overlapSeconds: 1,
      targetSampleRate: 16000,
    });
    if (!chunks.length) throw new Error("Não foi possível preparar partes de áudio para transcrição.");

    const combinedWords: WhiteboardWord[] = [];
    let providerName = "";
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      setStatus(`A transcrever parte ${index + 1} de ${chunks.length}…`);
      const form = new FormData();
      form.append(
        "file",
        new File([new Uint8Array(chunk.bytes)], `narration_part_${index + 1}.wav`, { type: "audio/wav" })
      );
      form.append("idioma", idioma);
      form.append("durationSeconds", String(chunk.endSeconds - chunk.startSeconds));

      const response = await fetch("/api/whiteboard/transcribe", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(55_000),
      });
      const parsed = await parseApiJsonResponse<Transcription>(response);
      if (!parsed.ok || !parsed.data?.words?.length) {
        throw new Error(
          parsed.errorMessage ||
          `Não foi possível transcrever a parte ${index + 1} de ${chunks.length}.`
        );
      }
      providerName = parsed.data.provider || providerName;

      for (const word of parsed.data.words) {
        const midpoint = (word.ini + word.fim) / 2;
        if (midpoint < chunk.keepFromSeconds || midpoint >= chunk.keepUntilSeconds) continue;
        const ini = Math.max(0, Math.min(decodedBuffer.duration - 0.04, word.ini + chunk.startSeconds));
        const fim = Math.min(decodedBuffer.duration, Math.max(ini + 0.04, word.fim + chunk.startSeconds));
        if (fim <= ini) continue;
        combinedWords.push({ ...word, ini, fim });
      }
    }

    combinedWords.sort((a, b) => a.ini - b.ini);
    const deduplicatedWords = combinedWords.filter((word, index, list) => {
      if (index === 0) return true;
      const previous = list[index - 1];
      return !(word.w.toLowerCase() === previous.w.toLowerCase() && Math.abs(word.ini - previous.ini) < 0.18);
    });
    if (!deduplicatedWords.length) {
      throw new Error("A transcrição terminou, mas não foram encontrados timestamps de palavras.");
    }

    setWords(deduplicatedWords);
    setDuration(decodedBuffer.duration);
    setProvider(providerName);
    setStatus(`Transcrição concluída: ${deduplicatedWords.length} palavras em ${chunks.length} partes, com linha do tempo unificada.`);
    await createPersistentProject(file, deduplicatedWords, decodedBuffer.duration, titleOverride);
  }, [idioma, projectTitle, notes]);

  async function onFile(file?: File, mode: "audio" | "zip" = "audio") {
    if (!file) return;
    try {
      if (mode === "zip") {
        const pkg = extractAudioAndSrtFromZip(new Uint8Array(await file.arrayBuffer()));
        const audioFile = new File([new Uint8Array(pkg.audioBytes)], pkg.audioFilename, {
          type: pkg.audioMime || inferAudioMimeType(pkg.audioFilename),
        });
        const zipTitle = file.name.replace(/\.zip$/i, "").trim() || "Meu Projeto de Vídeo";
        setProjectTitle(zipTitle);
        setProjectSaveState("saving");
        await loadAudio(audioFile, pkg.srtText || undefined, undefined, zipTitle);
        return;
      }
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!WHITEBOARD_AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith("audio/")) {
        throw new Error("Formato de áudio não suportado.");
      }
      await loadAudio(file);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível abrir o arquivo.");
      setStatus("");
    }
  }

  const lastConsumedPackageIdRef = useRef<string | null>(null);

  useEffect(() => {
    const pkg = pendingExternalPackage;
    if (!pkg) return;
    if (lastConsumedPackageIdRef.current === pkg.id) return;

    lastConsumedPackageIdRef.current = pkg.id;
    const timer = window.setTimeout(() => {
      const audioFile = new File(
        [new Uint8Array(pkg.bytes)],
        pkg.filename || "naracao.wav",
        { type: pkg.mime || inferAudioMimeType(pkg.filename || "naracao.wav") }
      );
      if (pkg.topicHint && pkg.topicHint.trim() && pkg.topicHint.trim() !== "Meu Projeto") {
        setNotes(prev => (prev.trim() ? prev : pkg.topicHint!.trim()));
      }
      void loadAudio(audioFile, pkg.srtContent || undefined, {
        durationSeconds: pkg.durationSeconds,
        words: pkg.words,
      })
        .catch((e) => {
          setError(e instanceof Error ? e.message : "Não foi possível carregar o áudio importado.");
        })
        .finally(() => {
          onConsumeExternalPackage?.(pkg.id);
        });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [pendingExternalPackage, loadAudio, onConsumeExternalPackage]);

  const stopSoundtrackPreview = useCallback(() => {
    previewCtrlRef.current?.stop();
    previewCtrlRef.current = null;
    setPreviewTrackId(null);
  }, []);

  async function onCustomSoundtrackFile(file?: File) {
    if (!file) return;
    setError("");
    stopSoundtrackPreview();
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!WHITEBOARD_AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith("audio/")) {
        throw new Error("Formato de trilha sonora não suportado.");
      }
      if (file.size > 24 * 1024 * 1024) {
        throw new Error("A trilha sonora excede o limite de 24 MB.");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = file.type || inferAudioMimeType(file.name);
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      if (customBgmUrlRef.current) URL.revokeObjectURL(customBgmUrlRef.current);
      customBgmUrlRef.current = url;
      setCustomSoundtrack({ name: file.name, url, bytes });
      setSelectedTrack(-1);
      setStatus(`Trilha sonora carregada: ${file.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível abrir a trilha sonora.");
    }
  }

  function clearCustomSoundtrack() {
    stopSoundtrackPreview();
    if (customBgmUrlRef.current) {
      URL.revokeObjectURL(customBgmUrlRef.current);
      customBgmUrlRef.current = "";
    }
    setCustomSoundtrack(null);
    if (selectedTrack === -1) setSelectedTrack(0);
  }

  async function handleToggleTrackPreview(trackId: number) {
    if (previewTrackId === trackId) {
      stopSoundtrackPreview();
      return;
    }
    stopSoundtrackPreview();
    if (trackId === 0) return;
    setError("");

    if (trackId === -1) {
      if (!customSoundtrack?.url) return;
      setPreviewTrackId(-1);
      const previewAudio = new Audio(customSoundtrack.url);
      previewAudio.volume = clamp(soundtrackVolume, 0, 1);
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        try {
          previewAudio.pause();
          previewAudio.currentTime = 0;
        } catch {}
      };
      previewAudio.onended = () => {
        if (!stopped) {
          stop();
          setPreviewTrackId(null);
        }
      };
      previewAudio.onerror = () => {
        if (!stopped) {
          stop();
          setPreviewTrackId(null);
        }
      };
      previewCtrlRef.current = { stop };
      try {
        await previewAudio.play();
      } catch {
        stopSoundtrackPreview();
        setError("Não foi possível reproduzir a prévia da trilha neste navegador.");
      }
      return;
    }

    setPreviewTrackId(trackId);
    try {
      const ctrl = await startSoundtrackPreview({
        trackNumber: trackId,
        withVoiceover: Boolean(previewWithVoice && voiceAudioBufferRef.current),
        voiceAudioBuffer: voiceAudioBufferRef.current,
        words,
        durationSeconds: Math.min(24, Math.max(8, duration || 16)),
        onEnded: () => setPreviewTrackId(null),
      });
      previewCtrlRef.current = ctrl;
    } catch (err) {
      setPreviewTrackId(null);
      const isAutoplayBlocked = err instanceof Error && err.name === "NotAllowedError";
      setError(
        isAutoplayBlocked
          ? "O navegador bloqueou o áudio automático. Toque no ícone de reproduzir novamente para liberar o som."
          : "Não foi possível reproduzir a prévia da trilha neste navegador."
      );
    }
  }

  async function generateYoutubeAssets() {
    if (!words.length || youtubeAssetsBusy) return;
    setYoutubeAssetsBusy(true);
    setError("");
    setStatus("A preparar título, descrição e tags para o YouTube…");
    try {
      const metadataResponse = await fetch("/api/hybrid/youtube-metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ words, idioma, durationSeconds: duration, topicHint: pendingExternalPackage?.topicHint || "" }),
        signal: AbortSignal.timeout(50000),
      });
      const metadataParsed = await parseApiJsonResponse<YouTubeMetadata & { erro?: string }>(metadataResponse);
      if (!metadataParsed.ok || !metadataParsed.data?.title) throw new Error(metadataParsed.errorMessage || metadataParsed.data?.erro || "Não foi possível gerar os metadados.");
      setYoutubeMetadata(metadataParsed.data);
      setStatus("Metadados prontos. A gerar a thumbnail horizontal 16:9…");
      const videoId = videoIdRef.current || createUniqueVideoId();
      videoIdRef.current = videoId;
      try { localStorage.setItem("hybrid-video:last-id", videoId); } catch {}
      const thumbnailPrompt = `Crie uma thumbnail profissional para YouTube em formato horizontal 16:9, com impacto visual forte e composição limpa. Tema do vídeo: ${metadataParsed.data.title}. Contexto fiel à narração: ${metadataParsed.data.description.slice(0, 700)}. Use uma cena cinematográfica que represente o assunto, contraste claro, assunto principal grande e legível em ecrãs pequenos. Deixe espaço visual para um título curto, mas NÃO escreva texto, letras, números, marcas ou logótipos na imagem.`;
      const imageResponse = await fetch("/api/hybrid/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: thumbnailPrompt, plano: planoGeracao, videoId, sceneId: "youtube-thumbnail", startTime: 0, endTime: duration, format: "horizontal" }),
        signal: AbortSignal.timeout(90000),
      });
      const imageParsed = await parseApiJsonResponse<ImageResponse & { storagePath?: string }>(imageResponse);
      if (!imageParsed.ok || !imageParsed.data?.url) throw new Error(imageParsed.errorMessage || imageParsed.data?.erro || "Metadados prontos, mas a thumbnail falhou. Pode tentar novamente.");
      setYoutubeThumbnail(imageParsed.data.url);
      setStatus("Pacote de publicação do YouTube pronto: título, descrição, tags e thumbnail.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao preparar os dados do YouTube.");
      setStatus("Pode tentar gerar novamente os dados de publicação.");
    } finally {
      setYoutubeAssetsBusy(false);
    }
  }

  async function copyYoutubeText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setYoutubeCopied(key);
      window.setTimeout(() => setYoutubeCopied(""), 1800);
    } catch {
      setError("Não foi possível copiar automaticamente neste navegador.");
    }
  }

  async function createVideo() {
    if (!audio || !audioBytes || !words.length || duration <= 0) return;
    stopSoundtrackPreview();
    setBusy(true);
    setError("");
    setImageGenerationPaused(false);
    setProcessingStage("saving");
    imageRefs.current = {};
    preparedImageRefs.current = {};
    setImageProgress({ done: 0, total: 0 });
    setStatus("A confirmar a persistência do projeto antes de iniciar a geração…");
    let imageGenerationPausedThisRun = false;
    try {
      // Importações do gerador de áudio/legendas e ficheiros ZIP podem chegar
      // antes de a criação do projeto terminar. Garante-a aqui, sem pedir novo upload.
      if (!videoIdRef.current) {
        if (!audio || !words.length || duration <= 0) {
          throw new Error("O áudio ou a sincronização ainda não estão prontos. Aguarda o carregamento terminar.");
        }
        await createPersistentProject(audio, words, duration);
      }
      if (!videoIdRef.current) {
        throw new Error("Não foi possível confirmar o projeto guardado. Verifica a ligação e tenta novamente.");
      }
      setProcessingStage("planning");
      setChunkProgress({ completed: 0, total: 0, current: 0 });
      setStatus("A dividir a narração em blocos e a preparar o processamento durável…");
      const styleNotes = [notes, "IDENTIDADE VISUAL GLOBAL OBRIGATÓRIA: " + getVisualPreset(visualPreset).description, "TRATAMENTO FOTOGRÁFICO DAS IMAGENS: " + getImageStyle(imageStyle).description + ". Manter ambos consistentes no vídeo inteiro; variar o conteúdo das imagens, não a identidade visual."].filter(Boolean).join("\\n");
      const jobResponse = await fetch("/api/hybrid/plan-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: videoIdRef.current, words, durationSeconds: duration, idioma, styleNotes, format: videoFormat }),
        signal: AbortSignal.timeout(20000),
      });
      const jobParsed = await parseApiJsonResponse<{ jobId?: string; totalChunks?: number; completedChunks?: number }>(jobResponse);
      if (!jobParsed.ok || !jobParsed.data?.jobId) throw new Error(jobParsed.errorMessage || "Não foi possível iniciar o processamento por blocos.");
      const jobId = jobParsed.data.jobId;
      const totalChunks = Number(jobParsed.data.totalChunks || 0);
      if (!totalChunks) throw new Error("O trabalho não contém blocos para processar.");
      setChunkProgress({ completed: Number(jobParsed.data.completedChunks || 0), total: totalChunks, current: 0 });
      setStatus("Direção visual: " + Number(jobParsed.data.completedChunks || 0) + " de " + totalChunks + " blocos concluídos.");
      let finished = false;
      let attempts = 0;
      while (!finished && attempts < totalChunks * 3 + 100) {
        attempts++;
        let processResponse: Response | null = null;
        try {
          processResponse = await fetch("/api/hybrid/plan-jobs/" + jobId + "/process", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            signal: AbortSignal.timeout(35000),
          });
        } catch {
          setStatus("A ligação foi interrompida durante um bloco. A verificar o estado guardado antes de continuar…");
        }
        const processParsed = processResponse
          ? await parseApiJsonResponse<{ completedChunks?: number; totalChunks?: number; done?: boolean; status?: string }>(processResponse)
          : { ok: false as const, errorMessage: "A ligação ao worker foi interrompida." };
        const statusResponse = await fetch("/api/hybrid/plan-jobs/" + jobId, { cache: "no-store" });
        const statusParsed = await parseApiJsonResponse<{ job?: { status?: string }; counts?: { completed?: number; processing?: number; pending?: number; failed?: number }; chunks?: Array<{ chunk_index: number; status: string }> }>(statusResponse);
        if (!statusParsed.ok || !statusParsed.data?.job) throw new Error(statusParsed.errorMessage || "Não foi possível consultar o progresso dos blocos.");
        const counts = { completed: statusParsed.data.counts?.completed ?? 0, processing: statusParsed.data.counts?.processing ?? 0, pending: statusParsed.data.counts?.pending ?? 0, failed: statusParsed.data.counts?.failed ?? 0 };
        const currentChunk = statusParsed.data.chunks?.find(chunk => chunk.status === "processing")?.chunk_index;
        setChunkProgress({ completed: counts.completed, total: totalChunks, current: typeof currentChunk === "number" ? currentChunk + 1 : 0 });
        setStatus("Direção visual: " + counts.completed + "/" + totalChunks + " blocos concluídos · " + counts.pending + " pendentes · " + counts.failed + " falhados.");
        if (statusParsed.data.job.status === "failed") throw new Error("Um bloco esgotou as tentativas. Os blocos concluídos foram preservados; podes tentar novamente.");
        finished = statusParsed.data.job.status === "completed" || counts.completed >= totalChunks;
        if (!finished && counts.processing > 0 && counts.pending === 0) await new Promise(resolve => window.setTimeout(resolve, 5000));
        if (processResponse && !processResponse.ok && !processParsed.ok && counts.failed === 0 && counts.pending === 0 && counts.processing === 0) {
          throw new Error(processParsed.errorMessage || "Falha ao processar o próximo bloco.");
        }
      }
      if (!finished) throw new Error("O processamento ainda não terminou. Podes retomar sem perder os blocos concluídos.");
      const finalizeResponse = await fetch("/api/hybrid/plan-jobs/" + jobId + "/finalize", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
        signal: AbortSignal.timeout(20000),
      });
      const planParsed = await parseApiJsonResponse<PlanResponse & { completed?: boolean }>(finalizeResponse);
      if (!planParsed.ok || !planParsed.data?.scenes?.length) throw new Error(planParsed.errorMessage || "Não foi possível combinar as cenas dos blocos.");
      const activeDims = getVideoDimensions(videoFormatRef.current);
      const imageScenes = planParsed.data.scenes.filter(scene => scene.engine === "image");
      setProcessingStage(imageScenes.length ? "images" : "finalizing");
      const imageIds = new Set(imageScenes.map(scene => scene.id));
      const plannedScenes = planParsed.data.scenes.map(scene =>
        imageIds.has(scene.id) ? { ...scene, imageStatus: "queued" as const } :
        scene.engine === "image" ? { ...scene, engine: "kinetic" as const } : scene
      );
      scenesRef.current = plannedScenes;
      setScenes(plannedScenes);
      setImageProgress({ done: 0, total: imageScenes.length });
      setProvider([planParsed.data.provider, planParsed.data.model].filter(Boolean).join(" · "));
      requestAnimationFrame(() => renderFrame(0));

      if (imageScenes.length) {
        setStatus(`Direção pronta. A preparar ${imageScenes.length} imagens (até 3 em simultâneo)…`);
        let cursor = 0;
        let pausedForCredit = false;
        const workers = Array.from({ length: Math.min(3, imageScenes.length) }, async () => {
          while (cursor < imageScenes.length && !pausedForCredit) {
            const scene = imageScenes[cursor++];
            setStatus(`A gerar imagem ${Math.min(cursor, imageScenes.length)}/${imageScenes.length} — cena ${scene.id}.`);
            const result = await generateOneSceneImage(scene);
            if (result === "paused") {
              pausedForCredit = true;
              break;
            }
            setImageProgress({
              done: imageScenes.filter(item => scenesRef.current.find(current => current.id === item.id)?.imageStatus === "ready").length,
              total: imageScenes.length,
            });
          }
        });
        await Promise.all(workers);
        if (pausedForCredit) {
          imageGenerationPausedThisRun = true;
          await persistImageGenerationPause();
          setProcessingStage("images");
          setError("");
          setStatus(IMAGE_CREDIT_PAUSE_MESSAGE);
        }
      }

      if (!imageGenerationPausedThisRun) {
        setProcessingStage("finalizing");
        setCurrent(0);
        if (autoYoutubePackRef.current) {
          setStatus(`Preparação concluída: ${imageScenes.length} imagens solicitadas. A preparar o pacote de publicação do YouTube…`);
          void generateYoutubeAssets();
        } else if (!imageScenes.length) {
          setStatus("Preparação concluída. Vídeo pronto para pré-visualização.");
        } else {
          setStatus(`Preparação concluída: ${imageScenes.length} imagens solicitadas. Vídeo pronto para pré-visualização.`);
        }
        setProcessingStage("completed");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao criar o vídeo no Ohóna vídeo.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  function buildSceneImagePrompt(scene: Scene, formatOverride?: VideoFormat) {
    return formatSceneImagePrompt(scene, formatOverride ?? videoFormatRef.current, imageStyle, notes);
  }

  async function copySceneImagePrompt(scene: Scene, sceneNumber?: number) {
    try {
      const promptWithFormat = formatCopyableSceneImagePrompt(
        scene,
        videoFormatRef.current,
        exportQualityRef.current,
        imageStyle,
        notes
      );
      await copyTextWithFallback(promptWithFormat);
      const dims = getVideoDimensions(videoFormatRef.current, exportQualityRef.current);
      setCopiedImagePromptSceneId(scene.id);
      window.setTimeout(() => setCopiedImagePromptSceneId(current => current === scene.id ? null : current), 2200);
      setStatus(
        `Prompt ${sceneNumber ? `da cena ${sceneNumber}` : `da cena ${scene.id}`} copiado com formato ${dims.aspectLabel} (${dims.imgW}×${dims.imgH} px).`
      );
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione e copie o prompt apresentado.");
    }
  }

  async function uploadExternalSceneImage(scene: Scene, file: File, sceneNumber?: number) {
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setError("Formato não suportado. Selecione uma imagem PNG, JPG ou WebP.");
      return;
    }
    if (file.size === 0 || file.size > 4 * 1024 * 1024) {
      setError("A imagem selecionada está vazia ou excede o limite de 4 MB.");
      return;
    }

    setUploadingImageSceneId(scene.id);
    setError("");
    const activeDims = getVideoDimensions(videoFormatRef.current, exportQualityRef.current);

    const applyLoadedImage = async (resolvedUrl: string, notice: string, savedToCloud: boolean) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = resolvedUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("A imagem foi recebida, mas não foi possível carregá-la no editor."));
      });
      if (isRenderedImageSolidBlack(img)) throw new Error("A imagem enviada está totalmente preta.");
      imageRefs.current[scene.id] = img;
      preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, activeDims.W, activeDims.H);
      const nextScenes = scenesRef.current.map(item => item.id === scene.id
        ? { ...item, engine: "image" as const, imageUrl: resolvedUrl, imageStatus: "ready" as const, imagePauseReason: undefined }
        : item);
      scenesRef.current = nextScenes;
      setScenes(nextScenes);
      setImageProgress(current => ({
        done: nextScenes.filter(item => item.engine === "image" && item.imageStatus === "ready").length,
        total: Math.max(current.total, nextScenes.filter(item => item.engine === "image").length),
      }));
      requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
      setStatus(notice);
      if (savedToCloud) setProjectSaveState("saved");
    };

    try {
      const label = sceneNumber ? `cena ${sceneNumber}` : `cena ${scene.id}`;
      if (!videoIdRef.current) {
        const localUrl = URL.createObjectURL(file);
        await applyLoadedImage(
          localUrl,
          `Imagem do dispositivo aplicada localmente à ${label}. Guarde o projeto para sincronizar na nuvem.`,
          false
        );
        return;
      }

      const form = new FormData();
      form.set("file", file);
      form.set("videoId", videoIdRef.current);
      form.set("sceneId", scene.id);
      form.set("prompt", buildSceneImagePrompt(scene));
      form.set("startTime", String(scene.startTime));
      form.set("endTime", String(scene.endTime));
      const response = await fetch("/api/hybrid/images/upload", { method: "POST", body: form });
      const parsed = await parseApiJsonResponse<{ url?: string; erro?: string }>(response);
      if (!parsed.ok || !parsed.data?.url) {
        throw new Error(parsed.errorMessage || parsed.data?.erro || "Não foi possível enviar a imagem.");
      }

      invalidateAllHybridVideoCache(videoIdRef.current);
      const bustedUrl = appendCacheBust(parsed.data.url);
      await applyLoadedImage(
        bustedUrl,
        `Imagem atualizada na ${label} a partir do dispositivo.`,
        true
      );
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Falha ao enviar imagem do dispositivo.");
    } finally {
      setUploadingImageSceneId(current => current === scene.id ? null : current);
    }
  }

  async function generateOneSceneImage(scene: Scene): Promise<"ready" | "failed" | "paused"> {
    const activeDims = getVideoDimensions(videoFormatRef.current);
    setScenes(currentList => {
      const next = currentList.map(item => item.id === scene.id
        ? { ...item, engine: "image" as const, imageStatus: "generating" as const, imagePauseReason: undefined }
        : item);
      scenesRef.current = next;
      return next;
    });
    try {
      const response = await fetch("/api/hybrid/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: buildSceneImagePrompt(scene),
          plano: planoGeracao,
          videoId: videoIdRef.current,
          sceneId: scene.id,
          startTime: scene.startTime,
          endTime: scene.endTime,
          format: videoFormatRef.current,
        }),
        signal: AbortSignal.timeout(90000),
      });
      const parsed = await parseApiJsonResponse<ImageResponse & { storagePath?: string }>(response);
      if (parsed.status === 402 || parsed.code === "PROVIDER_INSUFFICIENT_CREDIT") {
        throw new InsufficientImageCreditError();
      }
      if (!parsed.ok || !parsed.data?.url) throw new Error(parsed.errorMessage || parsed.data?.erro || "Falha ao gerar imagem.");
      invalidateAllHybridVideoCache(videoIdRef.current);
      const imageSource = parsed.data.url;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = imageSource;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Não foi possível carregar a imagem gerada."));
      });
      if (isRenderedImageSolidBlack(img)) throw new Error("A imagem devolvida está totalmente preta.");
      imageRefs.current[scene.id] = img;
      preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, activeDims.W, activeDims.H);
      if (!ambientParticlesBySceneRef.current["global"]) ambientParticlesBySceneRef.current["global"] = buildSceneAmbientParticles("global", activeDims.W, activeDims.H);
      setScenes(currentList => {
        const next = currentList.map(item => item.id === scene.id
          ? { ...item, engine: "image" as const, imageUrl: imageSource, imageStatus: "ready" as const, imagePauseReason: undefined }
          : item);
        scenesRef.current = next;
        return next;
      });
      requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
      return "ready";
    } catch (imageError) {
      if (imageError instanceof InsufficientImageCreditError) {
        setScenes(currentList => {
          const next = currentList.map(item => item.id === scene.id
            ? { ...item, engine: "image" as const, imageStatus: "queued" as const, imagePauseReason: "insufficient_credit" as const }
            : item);
          scenesRef.current = next;
          return next;
        });
        setImageGenerationPaused(true);
        setError("");
        setStatus(IMAGE_CREDIT_PAUSE_MESSAGE);
        return "paused";
      }
      setScenes(currentList => {
        const next = currentList.map(item => item.id === scene.id
          ? { ...item, engine: "image" as const, imageStatus: "error" as const, imagePauseReason: undefined }
          : item);
        scenesRef.current = next;
        return next;
      });
      setError(`Cena ${scene.id}: ${imageError instanceof Error ? imageError.message : "Falha ao gerar imagem."}`);
      return "failed";
    }
  }

  async function persistImageGenerationPause() {
    const projectId = videoIdRef.current;
    if (!projectId) throw new Error("Não foi possível identificar o projeto para guardar o ponto de pausa.");
    const pausedScenes = scenesRef.current.map(scene =>
      scene.engine === "image" && !scene.imageUrl
        ? { ...scene, imageStatus: "queued" as const, imagePauseReason: "insufficient_credit" as const }
        : scene
    );
    scenesRef.current = pausedScenes;
    setScenes(pausedScenes);
    const response = await fetch("/api/hybrid/projects/" + encodeURIComponent(projectId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenes: pausedScenes }),
    });
    const parsed = await parseApiJsonResponse<{ saved?: boolean }>(response);
    if (!parsed.ok || !parsed.data?.saved) {
      setProjectSaveState("error");
      throw new Error("A geração foi pausada, mas não foi possível guardar o ponto de retoma. Verifique a ligação e tente novamente.");
    }
    setProjectSaveState("saved");
    setImageGenerationPaused(true);
    setVisualTab("library");
    setEditorTab("images");
  }


  function startVoiceImagePrompt(sceneId: string) {
    const SpeechRecognitionCtor = (window as Window & { SpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
    }; webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
    } }).SpeechRecognition || (window as Window & { webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
    } }).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setError("O reconhecimento de voz não é suportado neste navegador. Pode escrever a descrição.");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "pt-PT";
    recognition.interimResults = false;
    recognition.continuous = false;
    setVoicePromptSceneId(sceneId);
    recognition.onresult = event => {
      const spoken = Array.from(event.results).map(result => result[0]?.transcript || "").join(" ").trim();
      if (spoken) {
        setScenes(currentList => currentList.map(item => item.id === sceneId
          ? { ...item, imagePrompt: [item.imagePrompt, spoken].filter(Boolean).join(". ") }
          : item));
        setStatus("Descrição por voz adicionada à cena. Confirma o texto e carrega em Gerar novamente.");
      }
    };
    recognition.onerror = () => setError("Não foi possível reconhecer a voz. Verifica a permissão do microfone e tenta novamente.");
    recognition.onend = () => setVoicePromptSceneId(null);
    try { recognition.start(); } catch { setVoicePromptSceneId(null); setError("Não foi possível iniciar o microfone."); }
  }

  async function regenerateSceneImage(scene: Scene) {
    if (imageQueueBusy || busy || exporting || scene.imageStatus === "generating") return;

    const savedVideoId = videoIdRef.current || (() => {
      try { return localStorage.getItem("hybrid-video:last-id") || ""; } catch { return ""; }
    })();
    if (!savedVideoId) {
      setError("Não encontrei o identificador desta geração. Recupere as imagens guardadas ou crie novamente a direção visual.");
      return;
    }

    videoIdRef.current = savedVideoId;
    setImageQueueBusy(true);
    setError("");
    setStatus(`A gerar novamente a imagem da cena ${scene.id}…`);
    try {
      const latestScene = scenesRef.current.find(item => item.id === scene.id) || scene;
      const result = await generateOneSceneImage(latestScene);
      if (result === "paused") {
        await persistImageGenerationPause();
        setStatus(IMAGE_CREDIT_PAUSE_MESSAGE);
      } else {
        setStatus(result === "ready"
          ? `Imagem da cena ${scene.id} regenerada e atualizada na biblioteca.`
          : `Não foi possível regenerar a imagem da cena ${scene.id}. Pode tentar novamente.`);
      }
    } finally {
      setImageQueueBusy(false);
    }
  }

  async function continueImageGeneration(sceneId?: string) {
    if (imageQueueBusy || busy) return;
    const savedVideoId = videoIdRef.current || (() => {
      try { return localStorage.getItem("hybrid-video:last-id") || ""; } catch { return ""; }
    })();
    if (!savedVideoId) {
      setError("Não encontrei o identificador desta geração. Crie novamente a direção visual para poder retomar.");
      return;
    }
    videoIdRef.current = savedVideoId;
    const pending = scenes.filter(scene =>
      scene.engine === "image" &&
      (!scene.imageUrl || scene.imageStatus === "error" || scene.imageStatus === "queued" || scene.imageStatus === "generating") &&
      (!sceneId || scene.id === sceneId)
    );
    if (!pending.length) {
      setStatus("Todas as imagens desta geração já estão prontas.");
      return;
    }
    setImageQueueBusy(true);
    setError("");
    setImageGenerationPaused(false);
    const resumedScenes = scenesRef.current.map(scene => ({ ...scene, imagePauseReason: undefined }));
    scenesRef.current = resumedScenes;
    setScenes(resumedScenes);
    setImageProgress({ done: resumedScenes.filter(s => s.engine === "image" && s.imageStatus === "ready").length, total: resumedScenes.filter(s => s.engine === "image").length });
    let succeeded = 0;
    let cursor = 0;
    let failed = 0;
    let pausedForCredit = false;
    try {
      const workers = Array.from({ length: Math.min(3, pending.length) }, async () => {
        while (cursor < pending.length && !pausedForCredit) {
          const scene = pending[cursor++];
          setStatus(`A retomar geração: ${Math.min(cursor, pending.length)}/${pending.length} — cena ${scene.id}.`);
          const result = await generateOneSceneImage(scene);
          if (result === "paused") {
            pausedForCredit = true;
            break;
          }
          if (result === "ready") succeeded++;
          else failed++;
          setImageProgress({
            done: scenesRef.current.filter(item => item.engine === "image" && item.imageStatus === "ready").length,
            total: scenesRef.current.filter(item => item.engine === "image").length,
          });
        }
      });
      await Promise.all(workers);
      if (pausedForCredit) {
        await persistImageGenerationPause();
        setStatus(IMAGE_CREDIT_PAUSE_MESSAGE);
      } else {
        setImageGenerationPaused(false);
        setStatus(`Retoma concluída: ${succeeded} imagem(ns) gerada(s), ${failed} com falha. Nenhuma cena foi descartada; pode tentar novamente as falhadas.`);
      }
    } finally {
      setImageQueueBusy(false);
    }
  }

  async function deleteAllSavedImages() {
    if (deletingSavedImages || imageQueueBusy || busy || exporting) return;
    setDeletingSavedImages(true);
    setError("");
    setStatus("A eliminar as imagens guardadas dos projetos de vídeo…");
    try {
      const response = await fetch("/api/hybrid/images", { method: "DELETE", cache: "no-store" });
      const parsed = await parseApiJsonResponse<{ deleted?: number; erro?: string }>(response);
      if (!parsed.ok) throw new Error(parsed.errorMessage || parsed.data?.erro || "Não foi possível eliminar as imagens guardadas.");
      const cachedVideoId = videoIdRef.current || localStorage.getItem("hybrid-video:last-id") || "";
      if (cachedVideoId) invalidateAllHybridVideoCache(cachedVideoId);
      setStatus(`${parsed.data?.deleted ?? 0} imagem(ns) eliminada(s). As imagens já abertas neste editor continuam visíveis até fechares ou atualizares o projeto.`);
      setConfirmDeleteImagesOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao eliminar as imagens guardadas.");
      setStatus("");
    } finally {
      setDeletingSavedImages(false);
    }
  }
  async function refreshImportedSceneImages() {
    const projectId = videoIdRef.current;
    if (!projectId) throw new Error("O projeto atual ainda não está guardado.");
    const response = await fetch("/api/hybrid/images?videoId=" + encodeURIComponent(projectId), { cache: "no-store" });
    const parsed = await parseApiJsonResponse<SavedHybridImagesResponse>(response);
    if (!parsed.ok || !parsed.data?.images) throw new Error(parsed.errorMessage || "Não foi possível atualizar as imagens importadas.");
    const byScene = new Map(parsed.data.images.map(item => [item.scene_id, item]));
    const nextScenes = scenesRef.current.map(scene => {
      const saved = byScene.get(scene.id);
      return saved ? { ...scene, engine: "image" as const, imageUrl: saved.url, imagePrompt: saved.prompt || scene.imagePrompt, imageStatus: "ready" as const, imagePauseReason: undefined } : scene;
    });
    imageRefs.current = {};
    preparedImageRefs.current = {};
    const imageScenes = nextScenes.filter(scene => scene.imageUrl);
    await Promise.all(imageScenes.map(async scene => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = scene.imageUrl || "";
      await img.decode();
      if (isRenderedImageSolidBlack(img)) throw new Error("Uma imagem importada está totalmente preta.");
      imageRefs.current[scene.id] = img;
      preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, canvasDims.W, canvasDims.H);
    }));
    scenesRef.current = nextScenes;
    setScenes(nextScenes);
    setImageProgress({ done: imageScenes.length, total: imageScenes.length });
    writeHybridVideoCache("images", projectId, parsed.data);
    requestAnimationFrame(() => renderFrame(current));
  }

  async function restoreSavedImages() {
    setError("");
    setStatus("A recuperar imagens guardadas…");
    try {
      const savedVideoId = localStorage.getItem("hybrid-video:last-id");
      if (!savedVideoId) throw new Error("Ainda não existe uma biblioteca de vídeo guardada neste navegador.");
      let savedImages = readHybridVideoCache<SavedHybridImagesResponse>("images", savedVideoId);
      if (!savedImages) {
        const response = await fetch("/api/hybrid/images?videoId=" + encodeURIComponent(savedVideoId), { cache: "no-store" });
        const parsed = await parseApiJsonResponse<SavedHybridImagesResponse>(response);
        if (!parsed.ok || !parsed.data?.images?.length) throw new Error(parsed.errorMessage || "Não foram encontradas imagens guardadas para este vídeo.");
        savedImages = parsed.data;
        writeHybridVideoCache("images", savedVideoId, savedImages);
      }
      if (!savedImages?.images?.length) throw new Error("Não foram encontradas imagens guardadas para este vídeo.");
      const restored: Scene[] = savedImages.images.map((item, index) => ({
        id: item.scene_id || "saved-scene-" + index,
        startTime: Number(item.start_time || 0),
        endTime: Number(item.end_time || Number(item.start_time || 0) + 3),
        engine: "image",
        narration: "",
        visualGoal: item.prompt,
        kineticText: "",
        imagePrompt: item.prompt,
        imageUrl: item.url,
        imageStatus: "ready",
        transition: "cut",
        reason: "Imagem recuperada da tua biblioteca.",
      }));
      imageRefs.current = {};
      preparedImageRefs.current = {};
      scenesRef.current = restored;
      setScenes(restored);
      setImageProgress({ done: restored.length, total: restored.length });
      setVisualTab("library");
      requestAnimationFrame(() => renderFrame(0));
      await Promise.all(restored.map(async scene => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = scene.imageUrl || "";
        try {
          await img.decode();
          if (isRenderedImageSolidBlack(img)) {
            throw new Error("Imagem totalmente preta.");
          }
          imageRefs.current[scene.id] = img;
          const currentDims = getVideoDimensions(videoFormatRef.current, exportQualityRef.current);
          preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, currentDims.W, currentDims.H);
          if (!ambientParticlesBySceneRef.current["global"]) {
            ambientParticlesBySceneRef.current["global"] = buildSceneAmbientParticles("global", currentDims.W, currentDims.H);
          }
        } catch {
          setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, imageStatus: "error" } : item));
        }
      }));
      setStatus(restored.length + " imagem(ns) recuperada(s) da biblioteca persistente.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível recuperar as imagens guardadas.");
      setStatus("");
    }
  }

  useEffect(() => {
    videoFormatRef.current = videoFormat;
    exportQualityRef.current = exportQuality;
    mistAssetsRef.current = null;
    ambientParticlesBySceneRef.current = {};
    const dims = getVideoDimensions(videoFormat, exportQuality);
    const entries = Object.entries(imageRefs.current);
    let cancelled = false;
    if (entries.length > 0) {
      void Promise.all(
        entries.map(async ([id, img]) => {
          const prepared = await prepareOptimizedSceneImage(img, dims.W, dims.H);
          if (!cancelled) preparedImageRefs.current[id] = prepared;
        })
      ).then(() => {
        if (!cancelled && scenesRef.current.length && !playingRef.current) {
          requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
        }
      });
    } else if (scenesRef.current.length && !playingRef.current) {
      requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
    }
    return () => {
      cancelled = true;
    };
  }, [videoFormat, exportQuality, renderFrame]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);


  useEffect(() => {
    if (!videoIdRef.current || restoringProjectRef.current || !audio) return;
    if (projectSaveTimerRef.current) clearTimeout(projectSaveTimerRef.current);
    projectSaveTimerRef.current = setTimeout(async () => {
      setProjectSaveState("saving");
      try {
        const response = await fetch("/api/hybrid/projects/" + encodeURIComponent(videoIdRef.current), {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: projectTitle, format: videoFormat, duration, words, scenes, notes,
            exportSettings: { quality: exportQuality, container: exportContainer, showCaptions, showWatermark, selectedTrack, soundtrackVolume, duckOnVoice, imageStyle, autoYoutubePack } }),
        });
        const parsed = await parseApiJsonResponse<{saved?:boolean}>(response);
        if (!parsed.ok || !parsed.data?.saved) throw new Error(parsed.errorMessage || "Falha ao guardar alterações.");
        setProjectSaveState("saved");
      } catch { setProjectSaveState("error"); }
    }, 900);
    return () => { if (projectSaveTimerRef.current) clearTimeout(projectSaveTimerRef.current); };
  }, [projectTitle, videoFormat, duration, words, scenes, notes, exportQuality, exportContainer, showCaptions, showWatermark, selectedTrack, soundtrackVolume, duckOnVoice, imageStyle, autoYoutubePack, audio]);

  useEffect(() => {
    if (!scenes.length || playingRef.current) return;
    const rafId = requestAnimationFrame(() => {
      renderFrame(current);
    });
    return () => cancelAnimationFrame(rafId);
  }, [scenes, current, showWatermark, showCaptions, visualTab, renderFrame]);

  useEffect(() => {
    if (!playing) return;
    playingRef.current = true;
    const audioEl = exportAudioRef.current || audioRef.current;
    let baseAudioTime = audioEl?.currentTime ?? 0;
    let basePerfMs = performance.now();
    let lastUiSyncMs = basePerfMs;
    let lastTickPerfMs = basePerfMs;
    let avgFrameMs = 16.6;
    let lastReduceCheckMs = basePerfMs;

    const tick = () => {
      const nowMs = performance.now();
      const dtMs = nowMs - lastTickPerfMs;
      lastTickPerfMs = nowMs;
      if (dtMs > 1 && dtMs < 250) {
        avgFrameMs = avgFrameMs * 0.85 + dtMs * 0.15;
        if (
          avgFrameMs > 18 &&
          nowMs - lastReduceCheckMs >= 400 &&
          ambientParticleCountRef.current > MIN_AMBIENT_PARTICLES
        ) {
          ambientParticleCountRef.current = Math.max(
            MIN_AMBIENT_PARTICLES,
            Math.floor(ambientParticleCountRef.current * 0.75)
          );
          lastReduceCheckMs = nowMs;
        }
      }

      const audioTime = audioEl?.currentTime ?? baseAudioTime;
      let smoothTime = baseAudioTime + Math.max(0, (nowMs - basePerfMs) / 1000);
      const drift = audioTime - smoothTime;
      if (Math.abs(drift) > 0.08) {
        smoothTime = audioTime;
        baseAudioTime = audioTime;
        basePerfMs = nowMs;
      } else if (Math.abs(drift) > 0.015) {
        baseAudioTime += drift * 0.06;
        smoothTime = baseAudioTime + Math.max(0, (nowMs - basePerfMs) / 1000);
      }
      smoothTime = clamp(smoothTime, 0, Math.max(0, durationRef.current));

      if (!exportAudioRef.current && bgmRef.current && !bgmRef.current.paused) {
        const list = wordsRef.current;
        let speaking = false;
        if (duckOnVoiceRef.current && list.length > 0) {
          for (let i = 0; i < list.length; i++) {
            const w = list[i];
            if (smoothTime >= w.ini - 0.04 && smoothTime <= w.fim + 0.06) {
              speaking = true;
              break;
            }
            if (w.ini > smoothTime + 0.06) break;
          }
        }
        const targetDuck = speaking ? 0.36 : 1;
        duckEnvRef.current += (targetDuck - duckEnvRef.current) * 0.12;
        bgmRef.current.volume = clamp(soundtrackVolumeRef.current * duckEnvRef.current, 0, 1);
      }

      renderFrame(smoothTime);

      if (nowMs - lastUiSyncMs >= 200) {
        lastUiSyncMs = nowMs;
        setCurrent(smoothTime);
      }

      if (audioEl && !audioEl.paused && smoothTime < durationRef.current) {
        animationRef.current = requestAnimationFrame(tick);
      } else {
        playingRef.current = false;
        bgmRef.current?.pause();
        setCurrent(audioEl?.currentTime ?? smoothTime);
        setPlaying(false);
      }
    };
    animationRef.current = requestAnimationFrame(tick);
    return () => {
      playingRef.current = false;
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [playing, renderFrame]);

  function openSceneDirector(scene: Scene) {
    setDirectorSceneId(scene.id);
    setDirectorCount(2);
    setDirectorCommand("");
    setDirectorPrepared(false);
    setDirectorParts(Array.from({ length: 2 }, (_, index) => ({
      id: `part-${index + 1}`,
      startTime: scene.startTime + (scene.endTime - scene.startTime) * index / 2,
      endTime: index === 1 ? scene.endTime : scene.startTime + (scene.endTime - scene.startTime) / 2,
      description: "",
    })));
    setError("");
    setStatus("Descreve individualmente as imagens que pretendes criar para esta cena.");
  }

  function resizeDirectorParts(nextCount: number) {
    const count = Math.max(1, Math.floor(nextCount || 1));
    setDirectorCount(count);
    setDirectorPrepared(false);
    const original = scenesRef.current.find(item => item.id === directorSceneId);
    const span = original ? original.endTime - original.startTime : 0;
    setDirectorParts(current => Array.from({ length: count }, (_, index) => ({
      id: current[index]?.id || `part-${index + 1}-${Date.now()}`,
      startTime: original ? original.startTime + span * index / count : 0,
      endTime: original ? (index === count - 1 ? original.endTime : original.startTime + span * (index + 1) / count) : 0,
      description: current[index]?.description || "",
    })));
  }

  async function prepareDirectedScene() {
    const original = scenesRef.current.find(item => item.id === directorSceneId);
    if (!original || directorBusy) return;
    if (directorParts.some(part => !part.description.trim())) {
      setError("Descreve individualmente todas as imagens antes de pedir ao diretor para preparar o plano.");
      return;
    }
    const count = directorParts.length;
    const parts = directorParts.map(part => ({ ...part }));
    const ordered = parts;
    const coversScene = Math.abs(ordered[0].startTime - original.startTime) < 0.02 &&
      Math.abs(ordered[ordered.length - 1].endTime - original.endTime) < 0.02 &&
      ordered.every((part, index) => part.endTime > part.startTime && (index === 0 || Math.abs(ordered[index - 1].endTime - part.startTime) < 0.02));
    if (!coversScene) {
      setError("Ajusta os intervalos para cobrir toda a cena, em sequência, sem lacunas nem sobreposições.");
      return;
    }
    setDirectorBusy(true); setError("");
    setStatus("O Diretor Visual está a analisar as descrições, a narração e os tempos para escolher a direção cinematográfica…");
    try {
      const response = await fetch("/api/hybrid/scene-director", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scene: { id: original.id, startTime: original.startTime, endTime: original.endTime, narration: original.narration, visualGoal: original.visualGoal },
          parts, command: directorCommand, words: wordsRef.current.filter(word => word.ini < original.endTime && word.fim > original.startTime),
          format: videoFormatRef.current, style: getImageStyle(imageStyle).description,
        }),
        signal: AbortSignal.timeout(55000),
      });
      const parsed = await parseApiJsonResponse<{ parts?: DirectedScenePart[]; erro?: string }>(response);
      if (!parsed.ok || !parsed.data?.parts || parsed.data.parts.length !== count)
        throw new Error(parsed.errorMessage || parsed.data?.erro || "O diretor não conseguiu preparar todas as imagens.");
      setDirectorParts(parsed.data.parts.map((part, index) => ({ ...parts[index], ...part, description: parts[index].description })));
      setDirectorPrepared(true);
      setStatus(`Plano preparado: ${count} imagens, com intervalos e movimentos cinematográficos escolhidos pelo diretor. Revê antes de aprovar.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao preparar a direção da cena.");
    } finally { setDirectorBusy(false); }
  }

  function startVoiceDirectorCommand() {
    const SpeechRecognitionCtor = (window as Window & { SpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    }; webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    } }).SpeechRecognition || (window as Window & { webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    } }).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) { setError("O reconhecimento de voz não é suportado neste navegador."); return; }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "pt-PT"; recognition.interimResults = false; recognition.continuous = false;
    setVoicePromptSceneId("director-command");
    recognition.onresult = event => {
      const spoken = Array.from(event.results).map(result => result[0]?.transcript || "").join(" ").trim();
      if (!spoken) return;
      setDirectorCommand(spoken);
      const wordNumbers: Record<string, number> = { uma: 1, um: 1, duas: 2, dois: 2, tres: 3, três: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12 };
      const numeric = spoken.match(/\b(?:em|para)\s+(\d+)\b/i) || spoken.match(/\b(\d+)\s*(?:imagens?|cenas?|partes?)\b/i);
      const written = spoken.match(/\b(?:em|para)\s+(uma|um|duas|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b/i) || spoken.match(/\b(uma|um|duas|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\s+(?:imagens?|cenas?|partes?)\b/i);
      const requested = numeric ? Number(numeric[1]) : written ? wordNumbers[written[1].toLocaleLowerCase("pt-PT")] : null;
      if (requested && requested > 0) resizeDirectorParts(requested);
      setStatus(requested ? "Comando de voz recebido. A quantidade de imagens foi atualizada; revê as descrições individuais." : "Comando de voz recebido. O diretor usará esta orientação ao preparar a cena.");
    };
    recognition.onerror = () => setError("Não foi possível reconhecer o comando de voz. Verifica a permissão do microfone.");
    recognition.onend = () => setVoicePromptSceneId(null);
    try { recognition.start(); } catch { setVoicePromptSceneId(null); setError("Não foi possível iniciar o microfone."); }
  }

  function startVoiceDirectorDescription(index: number) {
    const SpeechRecognitionCtor = (window as Window & { SpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    }; webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    } }).SpeechRecognition || (window as Window & { webkitSpeechRecognition?: new () => {
      lang: string; interimResults: boolean; continuous: boolean;
      onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
    } }).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) { setError("O reconhecimento de voz não é suportado neste navegador. Podes escrever a descrição."); return; }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = "pt-PT"; recognition.interimResults = false; recognition.continuous = false;
    setVoicePromptSceneId(`director-${index}`);
    recognition.onresult = event => {
      const spoken = Array.from(event.results).map(result => result[0]?.transcript || "").join(" ").trim();
      if (spoken) {
        setDirectorParts(current => current.map((part, partIndex) => partIndex === index
          ? { ...part, description: [part.description, spoken].filter(Boolean).join(". "), imagePrompt: undefined } : part));
        setDirectorPrepared(false);
        setStatus(`Descrição por voz adicionada à imagem ${index + 1}. Podes rever o texto.`);
      }
    };
    recognition.onerror = () => setError("Não foi possível reconhecer a voz. Verifica a permissão do microfone.");
    recognition.onend = () => setVoicePromptSceneId(null);
    try { recognition.start(); } catch { setVoicePromptSceneId(null); setError("Não foi possível iniciar o microfone."); }
  }

  async function generateDirectedSceneParts() {
    const original = scenesRef.current.find(item => item.id === directorSceneId);
    if (!original || directorBusy || !directorPrepared) return;
    const savedVideoId = videoIdRef.current || (() => { try { return localStorage.getItem("hybrid-video:last-id") || ""; } catch { return ""; } })();
    if (!savedVideoId) { setError("Não encontrei o identificador deste vídeo. Recupera as imagens guardadas antes de continuar."); return; }
    if (directorParts.some(part => !part.description.trim() || !part.imagePrompt?.trim())) {
      setError("O plano ainda não contém descrições visuais completas. Prepara novamente a direção."); return;
    }
    videoIdRef.current = savedVideoId; setDirectorBusy(true); setError("");
    setStatus(`A gerar ${directorParts.length} imagens para substituir apenas a cena selecionada…`);
    const activeDims = getVideoDimensions(videoFormatRef.current);
    const parts = directorParts.map(part => ({ ...part }));
    const orderedParts = parts;
    if (Math.abs(orderedParts[0].startTime - original.startTime) >= 0.02 || Math.abs(orderedParts[orderedParts.length - 1].endTime - original.endTime) >= 0.02 || orderedParts.some((part, index) => part.endTime <= part.startTime || (index > 0 && Math.abs(orderedParts[index - 1].endTime - part.startTime) >= 0.02))) {
      setError("Os intervalos das imagens precisam cobrir a cena inteira, sem lacunas ou sobreposições.");
      return;
    }
    const runId = getDirectorRunId();
    const directedScenes: Scene[] = parts.map((part, index) => {
      const partWords = wordsRef.current.filter(word => word.ini < part.endTime && word.fim > part.startTime);
      return {
        ...original,
        id: `${original.id}-directed-${runId}-${index + 1}`,
        startTime: part.startTime,
        endTime: part.endTime,
        engine: "image" as const,
        narration: partWords.map(word => word.w).join(" ").trim() || (index === 0 ? original.narration : ""),
        visualGoal: part.description,
        kineticText: "",
        imagePrompt: part.imagePrompt || part.description,
        imageComposition: part.imageComposition || "cinema",
        slideTransition: part.slideTransition || "none",
        cameraMotion: part.cameraMotion || "zoom",
        cameraDirection: part.cameraDirection || "right",
        cameraIntensity: part.cameraIntensity ?? 0.3,
        environmentEffect: part.environmentEffect || "none",
        environmentIntensity: part.environmentIntensity ?? 0,
        imageStatus: "queued" as const,
        imagePauseReason: undefined,
        reason: part.reason || "Direção cinematográfica personalizada pelo Diretor Visual.",
      };
    });
    const generated: Array<{ scene: Scene; img: HTMLImageElement; prepared: PreparedSceneImage }> = [];
    try {
      for (let index = 0; index < parts.length; index++) {
        const part = parts[index];
        const targetScene = directedScenes[index];
        const response = await fetch("/api/hybrid/images", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `${part.imagePrompt || part.description}. ${activeDims.promptDesc}, composição clara, sem texto, sem letras, sem logótipos. Estilo visual: ${getImageStyle(imageStyle).description}. ${notes}`,
            plano: planoGeracao, videoId: savedVideoId, sceneId: targetScene.id,
            startTime: part.startTime, endTime: part.endTime, format: videoFormatRef.current,
          }), signal: AbortSignal.timeout(90000),
        });
        const parsed = await parseApiJsonResponse<ImageResponse & { storagePath?: string }>(response);
        if (parsed.status === 402 || parsed.code === "PROVIDER_INSUFFICIENT_CREDIT") {
          throw new InsufficientImageCreditError();
        }
        if (!parsed.ok || !parsed.data?.url) throw new Error(parsed.errorMessage || parsed.data?.erro || `Falha ao gerar a imagem ${index + 1}.`);
        const img = new Image(); img.crossOrigin = "anonymous"; img.src = parsed.data.url;
        await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error(`Não foi possível carregar a imagem ${index + 1}.`)); });
        if (isRenderedImageSolidBlack(img)) throw new Error(`A imagem ${index + 1} foi devolvida totalmente preta.`);
        const prepared = await prepareOptimizedSceneImage(img, activeDims.W, activeDims.H);
        generated.push({ scene: { ...targetScene, imageUrl: parsed.data.url, imageStatus: "ready" }, img, prepared });
        setImageProgress({ done: index + 1, total: parts.length });
      }
      invalidateAllHybridVideoCache(savedVideoId);
      for (const item of generated) { imageRefs.current[item.scene.id] = item.img; preparedImageRefs.current[item.scene.id] = item.prepared; }
      if (!ambientParticlesBySceneRef.current.global) ambientParticlesBySceneRef.current.global = buildSceneAmbientParticles("global", activeDims.W, activeDims.H);
      setScenes(currentList => {
        const index = currentList.findIndex(item => item.id === original.id);
        if (index < 0) return currentList;
        const next = [...currentList]; next.splice(index, 1, ...generated.map(item => item.scene));
        scenesRef.current = next;
        return next;
      });
      delete imageRefs.current[original.id]; delete preparedImageRefs.current[original.id];
      setDirectorSceneId(null); setDirectorPrepared(false);
      setStatus(`Concluído: a cena original foi substituída por ${generated.length} imagens. O restante vídeo foi preservado.`);
      requestAnimationFrame(() => renderFrame(original.startTime));
    } catch (e) {
      if (e instanceof InsufficientImageCreditError) {
        const completedById = new Map(generated.map(item => [item.scene.id, item]));
        for (const item of generated) {
          imageRefs.current[item.scene.id] = item.img;
          preparedImageRefs.current[item.scene.id] = item.prepared;
        }
        const resumableParts = directedScenes.map(scene => {
          const completedPart = completedById.get(scene.id);
          return completedPart
            ? completedPart.scene
            : { ...scene, imageStatus: "queued" as const, imagePauseReason: "insufficient_credit" as const };
        });
        const currentList = scenesRef.current;
        const originalIndex = currentList.findIndex(item => item.id === original.id);
        if (originalIndex >= 0) {
          const next = [...currentList];
          next.splice(originalIndex, 1, ...resumableParts);
          scenesRef.current = next;
          setScenes(next);
        }
        setImageProgress({ done: generated.length, total: parts.length });
        try {
          await persistImageGenerationPause();
        } catch (persistError) {
          setError(persistError instanceof Error ? persistError.message : "Não foi possível guardar o ponto de retoma no projeto.");
          return;
        }
        setDirectorSceneId(null);
        setDirectorPrepared(false);
        setError("");
        setStatus(IMAGE_CREDIT_PAUSE_MESSAGE);
        requestAnimationFrame(() => renderFrame(original.startTime));
      } else {
        setError(e instanceof Error ? e.message : "Falha ao gerar as imagens da cena selecionada.");
        setStatus("A cena original foi preservada; nenhuma substituição parcial foi aplicada.");
        for (const item of generated) { delete imageRefs.current[item.scene.id]; delete preparedImageRefs.current[item.scene.id]; }
      }
    } finally { setDirectorBusy(false); }
  }

  function updateScene(index: number, patch: Partial<Scene>) {
    setScenes(currentList => {
      const next = currentList.map((scene, i) => i === index ? { ...scene, ...patch } : scene);
      scenesRef.current = next;
      return next;
    });
  }

  function updateSceneById(sceneId: string, patch: Partial<Scene>) {
    setScenes(currentList => {
      const next = currentList.map(scene => scene.id === sceneId ? { ...scene, ...patch } : scene);
      scenesRef.current = next;
      return next;
    });
    requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
  }

  async function togglePlayback() {
    const audioElement = audioRef.current;
    if (!audioElement || !scenes.length) return;
    stopSoundtrackPreview();
    if (audioElement.paused) {
      if (audioElement.ended) audioElement.currentTime = 0;
      if (bgmRef.current && activeBgmUrl) {
        const bgmEl = bgmRef.current;
        if (Number.isFinite(bgmEl.duration) && bgmEl.duration > 0) {
          bgmEl.currentTime = audioElement.currentTime % bgmEl.duration;
        } else {
          bgmEl.currentTime = 0;
        }
        duckEnvRef.current = 1;
        bgmEl.volume = clamp(soundtrackVolume, 0, 1);
        void bgmEl.play().catch(() => {});
      }
      await audioElement.play();
      setPlaying(true);
    } else {
      audioElement.pause();
      bgmRef.current?.pause();
      setPlaying(false);
    }
  }

  async function exportVideo() {
    const canvas = canvasRef.current;
    const audioElement = audioRef.current as (HTMLAudioElement & { captureStream?: () => MediaStream }) | null;
    if (!canvas || !audioElement || !audioUrl) return;
    if (typeof canvas.captureStream !== "function" || typeof audioElement.captureStream !== "function" || typeof MediaRecorder === "undefined") {
      setError("Este navegador não permite gravar o vídeo e o áudio sincronizados. Use Chrome atualizado.");
      return;
    }
    stopSoundtrackPreview();
    setExporting(true);
    setError("");
    let mixedExportUrl = "";
    let exportTargetAudio = audioElement;
    let exportVideoStream: MediaStream | null = null;
    let exportAudioStream: MediaStream | null = null;
    let exportRecorder: MediaRecorder | null = null;
    try {
      audioElement.pause();
      bgmRef.current?.pause();
      setPlaying(false);
      playingRef.current = false;
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      audioElement.currentTime = 0;
      renderFrame(0);

      if (activeBgmUrl && audioBytes) {
        try {
          mixedExportUrl = await mixNarrationAndSoundtrackToWavUrl({
            voiceBytes: audioBytes,
            durationSeconds: duration,
            selectedTrack,
            customSoundtrackBytes: customSoundtrack?.bytes ?? null,
            soundtrackVolume,
            duckOnVoice,
            words,
          });
          const mixedEl = new Audio(mixedExportUrl) as HTMLAudioElement & {
            captureStream?: () => MediaStream;
          };
          mixedEl.preload = "auto";
          await new Promise<void>((resolve, reject) => {
            mixedEl.onloadedmetadata = () => resolve();
            mixedEl.onerror = () => reject(new Error("Falha ao preparar o áudio misturado."));
          });
          if (typeof mixedEl.captureStream === "function") {
            exportTargetAudio = mixedEl;
            exportAudioRef.current = mixedEl;
          }
        } catch {
          if (mixedExportUrl) {
            URL.revokeObjectURL(mixedExportUrl);
            mixedExportUrl = "";
          }
          exportTargetAudio = audioElement;
          exportAudioRef.current = null;
        }
      }

      // A captura automática do canvas pode perder frames quando a composição
      // demora mais do que um ciclo. Capturamos cada frame depois de o desenhar,
      // usando o relógio do áudio como fonte única de sincronização.
      const manualVideoStream = canvas.captureStream(0);
      const manualVideoTrack = manualVideoStream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      const useManualFrameCapture = typeof manualVideoTrack?.requestFrame === "function";
      if (!useManualFrameCapture) manualVideoStream.getTracks().forEach(track => track.stop());
      const videoStream = useManualFrameCapture ? manualVideoStream : canvas.captureStream(30);
      exportVideoStream = videoStream;
      const videoTrack = videoStream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      const audioStream = exportTargetAudio.captureStream!();
      exportAudioStream = audioStream;
      const stream = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...audioStream.getAudioTracks(),
      ]);
      const mp4Mimes = [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
      ];
      const webmMimes = [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ];
      const mimeOrder =
        exportContainer === "webm"
          ? [...webmMimes, ...mp4Mimes]
          : [...mp4Mimes, ...webmMimes];
      const mime = mimeOrder.find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error("O navegador não oferece um formato de gravação compatível.");
      const videoBitsPerSecond =
        exportQuality === "480p" ? 2_200_000 : exportQuality === "720p" ? 4_200_000 : 7_000_000;
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond });
      exportRecorder = recorder;
      const chunks: BlobPart[] = [];
      const finished = new Promise<void>((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("Falha ao gravar a composição híbrida."));
      });
      recorder.start(1000);
      let exportFrameCount = 0;
      let exportFrameTimer: number | null = null;
      const renderExportFrame = () => {
        const audioTime = Number.isFinite(exportTargetAudio.currentTime) ? exportTargetAudio.currentTime : 0;
        renderFrame(clamp(audioTime, 0, durationRef.current));
        if (useManualFrameCapture) videoTrack.requestFrame?.();
        exportFrameCount += 1;
        if (exportFrameCount % 6 === 0) setCurrent(clamp(audioTime, 0, durationRef.current));
      };
      // Entrega um frame inicial antes de iniciar a reprodução do áudio.
      renderExportFrame();
      exportFrameTimer = window.setInterval(renderExportFrame, 1000 / 30);
      try {
        await exportTargetAudio.play();
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error("A exportação excedeu o tempo esperado.")), Math.max(90_000, (duration + 30) * 1000));
          exportTargetAudio.onended = () => { window.clearTimeout(timeout); resolve(); };
        });
      } finally {
        if (exportFrameTimer !== null) window.clearInterval(exportFrameTimer);
      }
      // Fecha com o último frame e deixa o gravador finalizar os dados pendentes.
      renderFrame(durationRef.current);
      if (useManualFrameCapture) videoTrack.requestFrame?.();
      recorder.stop();
      await finished;
      videoStream.getTracks().forEach(track => track.stop());
      audioStream.getTracks().forEach(track => track.stop());
      exportVideoStream = null;
      exportAudioStream = null;
      const type = mime.includes("mp4") ? "video/mp4" : "video/webm";
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      setVideoUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
      setVideoMime(type);
      setStatus(`Vídeo exportado no Ohóna vídeo: ${duration.toFixed(1)} segundos · ${type.includes("mp4") ? "MP4" : "WebM"}${activeBgmUrl ? " · com trilha sonora" : ""}.`);
      audioElement.currentTime = 0;
      setCurrent(0);
      renderFrame(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível exportar o vídeo.");
    } finally {
      if (exportRecorder && exportRecorder.state !== "inactive") {
        try { exportRecorder.stop(); } catch { /* gravação já finalizada */ }
      }
      exportVideoStream?.getTracks().forEach(track => track.stop());
      exportAudioStream?.getTracks().forEach(track => track.stop());
      setPlaying(false);
      setExporting(false);
      audioElement.pause();
      bgmRef.current?.pause();
      if (exportAudioRef.current) {
        exportAudioRef.current.pause();
        exportAudioRef.current = null;
      }
      if (mixedExportUrl) URL.revokeObjectURL(mixedExportUrl);
    }
  }


  const timelineTotal = duration > 0 ? duration : 10;
  const playheadPct = clamp((current / Math.max(0.1, timelineTotal)) * 100, 0, 100);
  const subtitleChunks = buildImageSubtitleChunks(words);
  const rulerTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((frac) => Math.round(timelineTotal * frac));

  const formatClock = (value: number) => {
    const safe = Math.max(0, Math.floor(value || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const seekTo = (targetTime: number) => {
    const t = clamp(targetTime, 0, Math.max(0.1, duration || 10));
    if (audioRef.current) audioRef.current.currentTime = t;
    if (
      bgmRef.current &&
      Number.isFinite(bgmRef.current.duration) &&
      bgmRef.current.duration > 0
    ) {
      bgmRef.current.currentTime = t % bgmRef.current.duration;
    }
    setCurrent(t);
    renderFrame(t);
  };

  useEffect(() => {
    const syncNativeFullscreen = () => {
      if (document.fullscreenElement) {
        setIsFullscreen(document.fullscreenElement === stageContainerRef.current);
      } else {
        setIsFullscreen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", syncNativeFullscreen);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("fullscreenchange", syncNativeFullscreen);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen || document.fullscreenElement) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const el = stageContainerRef.current;
    if (!el) return;

    if (isFullscreen || document.fullscreenElement === el) {
      if (document.fullscreenElement === el && typeof document.exitFullscreen === "function") {
        try {
          await document.exitFullscreen();
        } catch {
          setIsFullscreen(false);
        }
      } else {
        setIsFullscreen(false);
      }
      return;
    }

    // O modo CSS funciona também em navegadores móveis/WebViews sem Fullscreen API.
    setIsFullscreen(true);
    if (typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
      } catch {
        // Mantém o modo expandido por CSS quando o navegador recusa a API nativa.
      }
    }
  };

  const panelTitle =
    editorTab === "audio"
      ? "Trilha Sonora"
      : editorTab === "captions"
      ? "Legendas"
      : editorTab === "kinetic"
      ? "Kinetic Text"
      : editorTab === "themes"
      ? "Temas Visuais"
      : editorTab === "images"
      ? "Imagens"
      : "Configurações";

  return (
    <section className="ohona-workspace flex min-h-[calc(100dvh-118px)] flex-col gap-3 text-slate-900 dark:text-slate-100">
      {/* Cabeçalho do estúdio Ohóna vídeo */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-3">
          {editingTitle ? (
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              onBlur={() => {
                setEditingTitle(false);
                if (!projectTitle.trim()) setProjectTitle("Meu Projeto de Vídeo");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  setEditingTitle(false);
                  if (!projectTitle.trim()) setProjectTitle("Meu Projeto de Vídeo");
                }
              }}
              autoFocus
              aria-label="Nome do projeto de vídeo"
              className="w-52 rounded-lg border border-indigo-400 bg-slate-50 px-2.5 py-1 text-sm font-bold text-slate-900 outline-none dark:border-indigo-500 dark:bg-slate-800 dark:text-white sm:w-64"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="group flex min-w-0 items-center gap-2 text-left"
              title="Renomear projeto"
            >
              <h2 className="truncate text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                {projectTitle}
              </h2>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
            </button>
          )}
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {audio ? `Narração carregada · ${stamp(duration)}` : "Salvo agora"}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setProjectListOpen(v => !v); if (!projectListOpen) void refreshSavedProjects(); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Film className="h-4 w-4" /> Meus projetos
          </button>
          <span className="text-[11px] font-semibold text-slate-500">{projectSaveState === "saving" ? "A guardar…" : projectSaveState === "saved" ? "Projeto guardado" : projectSaveState === "error" ? "Falha ao guardar" : ""}</span>
          <button
            type="button"
            onClick={() => seekTo(0)}
            title="Voltar ao início"
            aria-label="Voltar ao início"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => renderFrame(current)}
            title="Atualizar pré-visualização"
            aria-label="Atualizar pré-visualização"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void togglePlayback()}
            disabled={!scenes.length}
            className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:inline-flex"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{playing ? "Pausar" : "Pré-visualizar"}</span>
          </button>
          <button
            type="button"
            onClick={() => void exportVideo()}
            disabled={!scenes.length || exporting || busy}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{exporting ? "A exportar…" : "Exportar Vídeo"}</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((open) => !open)}
            aria-label={settingsOpen ? "Ocultar configurações" : "Abrir configurações"}
            aria-expanded={settingsOpen}
            className={
              settingsOpen
                ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 transition dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-300"
                : "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </header>
      <HybridVisualPackageTools
        projectId={videoIdRef.current}
        projectTitle={projectTitle}
        format={videoFormat}
        duration={duration}
        scenes={scenes.map(scene => ({ ...scene, promptForExport: scene.engine === "image" ? buildSceneImagePrompt(scene) : "" }))}
        words={words}
        onImported={refreshImportedSceneImages}
      />


      {projectListOpen && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-extrabold">Projetos guardados</h3><button type="button" onClick={() => void refreshSavedProjects()} disabled={projectsLoading} className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 disabled:opacity-50">{projectsLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{projectsLoading ? "A atualizar…" : "Atualizar"}</button></div>
          {projectsLoading ? <p className="text-xs text-slate-500">A carregar…</p> : savedProjects.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {savedProjects.map(project => {
              const isRestoring = restoringProjectId === project.id;
              const steps = ["Consultar dados guardados", "Descarregar áudio original", "Restaurar sincronização", "Carregar cenas e imagens", "Preparar editor"];
              const percent = isRestoring
                ? restoreProgress.stage <= 1 ? 8 : restoreProgress.stage === 2 ? 12 + restoreProgress.audioPercent * 0.38 : restoreProgress.stage === 3 ? 55 : restoreProgress.stage === 4 ? 60 + (restoreProgress.imagesTotal ? restoreProgress.imagesDone / restoreProgress.imagesTotal * 32 : 32) : 96
                : 0;
              return <div key={project.id} className={`relative flex min-w-0 items-stretch gap-2 rounded-xl border p-2 transition-all ${isRestoring ? "border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-200 dark:border-indigo-500 dark:bg-indigo-950/30 dark:ring-indigo-900" : "border-slate-200 dark:border-slate-700"}`}>
                <button type="button" onClick={() => void restorePersistentProject(project.id)} disabled={Boolean(deletingProjectId || restoringProjectId)} aria-busy={isRestoring} className="min-w-0 flex-1 rounded-lg p-1 text-left transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-70 dark:hover:bg-slate-800">
                  <span className="flex items-center gap-2">
                    {isRestoring && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-300" />}
                    <span className="block min-w-0 truncate text-sm font-bold">{project.title}</span>
                  </span>
                  <span className="mt-1 block text-[11px] text-slate-500">{project.format} · {stamp(project.audio_duration_seconds || 0)} · {new Date(project.updated_at).toLocaleDateString()}</span>
                  {isRestoring && <div className="mt-3 space-y-2" aria-live="polite">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"><span>{restoreProgress.detail}</span><span>{Math.min(99, Math.round(percent))}%</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-indigo-100 dark:bg-slate-700"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all duration-300" style={{ width: Math.min(99, percent) + "%" }} /></div>
                    <div className="grid gap-1">
                      {steps.map((label, index) => <div key={label} className="flex items-center gap-1.5 text-[10px]">
                        {restoreProgress.stage > index + 1 ? <CheckCircle2 className="h-3 w-3 text-emerald-500" /> : restoreProgress.stage === index + 1 ? <Loader2 className="h-3 w-3 animate-spin text-indigo-500" /> : <span className="h-3 w-3 rounded-full border border-slate-300 dark:border-slate-600" />}
                        <span className={restoreProgress.stage === index + 1 ? "font-bold text-indigo-700 dark:text-indigo-300" : "text-slate-500"}>{label}</span>
                        {index === 1 && restoreProgress.stage === 2 && <span className="ml-auto text-slate-500">{restoreProgress.audioPercent}%</span>}
                        {index === 3 && restoreProgress.stage === 4 && <span className="ml-auto text-slate-500">{restoreProgress.imagesDone}/{restoreProgress.imagesTotal}</span>}
                      </div>)}
                    </div>
                  </div>}
                </button>
                <button type="button" onClick={() => setProjectPendingDeletion(project)} disabled={Boolean(deletingProjectId || restoringProjectId)} title={`Eliminar projeto ${project.title}`} aria-label={`Eliminar projeto ${project.title}`} className="inline-flex h-9 w-9 shrink-0 self-center items-center justify-center rounded-lg border border-red-200 text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40">
                  {deletingProjectId === project.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </div>;
            })}
          </div> : <p className="text-xs text-slate-500">Ainda não existem projetos guardados.</p>}
        </div>
      )}

      {/* Área principal em 2 colunas: Separadores + Palco + Linha do Tempo à esquerda | Configurações à direita */}
      <div
        className={
          settingsOpen
            ? "grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_288px] lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_356px]"
            : "grid items-start gap-4 grid-cols-1"
        }
      >
        {/* Coluna Esquerda: Separadores + Leitor + Linha do Tempo + Biblioteca / Storyboard */}
        <div className="min-w-0 space-y-3">
          {/* Barra horizontal de ferramentas (6 separadores) */}
          <nav
            className="flex items-center gap-2 overflow-x-auto pb-0.5 studio-scroll"
            aria-label="Ferramentas do editor Ohóna vídeo"
          >
            {(
              [
                { id: "video", label: "Vídeo", icon: Video },
                { id: "audio", label: "Áudio", icon: Music },
                { id: "captions", label: "Legendas", icon: Captions },
                { id: "kinetic", label: "Kinetic Text", icon: Type },
                { id: "images", label: "Imagens", icon: ImageIcon },
                { id: "themes", label: "Temas", icon: Palette },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = editorTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setEditorTab(item.id);
                    if (item.id === "images") {
                      setVisualTab("library");
                    } else {
                      setVisualTab("preview");
                    }
                    if (item.id !== "images") {
                      setSettingsOpen(true);
                    }
                  }}
                  className={
                    active
                      ? "inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition"
                      : "inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/80"
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {visualTab === "library" && editorTab === "images" ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {imageGenerationPaused && (
                <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold">Geração pausada por falta de crédito</p>
                      <p className="mt-1 leading-relaxed">A Replicate informou que não há crédito suficiente para continuar com o modelo selecionado. O projeto e as imagens concluídas foram guardados. Adicione crédito à conta Replicate ou aguarde a renovação da quota, se aplicável, e depois retome as imagens pendentes.</p>
                    </div>
                    <button type="button" onClick={() => void continueImageGeneration()} disabled={imageQueueBusy || busy} className="shrink-0 rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-500 dark:text-slate-950">
                      {imageQueueBusy ? "A retomar…" : "Retomar"}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                    Biblioteca de imagens
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {scenes.filter((s) => s.imagePrompt || s.imageStatus).length} cenas
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {imageProgress.done}/{imageProgress.total} processadas
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Formato {canvasDims.aspectLabel} ({canvasDims.imgW}×{canvasDims.imgH})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {scenes.some(
                    (s) =>
                      s.engine === "image" &&
                      (!s.imageUrl ||
                        s.imageStatus === "error" ||
                        s.imageStatus === "queued" ||
                        s.imageStatus === "generating")
                  ) && (
                    <button
                      type="button"
                      onClick={() => void continueImageGeneration()}
                      disabled={imageQueueBusy || busy}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${imageQueueBusy ? "animate-spin" : ""}`} />
                      <span>Continuar pendentes</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteImagesOpen(true)}
                    disabled={deletingSavedImages || imageQueueBusy || busy || exporting}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                    title="Elimina todas as imagens persistidas dos projetos de vídeo desta conta"
                  >
                    {deletingSavedImages ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
                    <span>{deletingSavedImages ? "A eliminar…" : "Excluir guardadas"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVisualTab("preview");
                      setEditorTab("video");
                    }}
                    className="shrink-0 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Voltar ao leitor
                  </button>
                </div>
              </div>

              {scenes.some((scene) => scene.imagePrompt || scene.imageStatus) ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {scenes
                    .filter((scene) => scene.imagePrompt || scene.imageStatus)
                    .map((scene, index) => {
                      const sceneNumber = index + 1;
                      const isExpanded = Boolean(expandedSceneSettings[scene.id]);
                      const isUploading = uploadingImageSceneId === scene.id;
                      const isCopied = copiedImagePromptSceneId === scene.id;
                      const isGenerating = scene.imageStatus === "generating";
                      const rawMotion =
                        scene.cameraMotionOverride && scene.cameraMotionOverride !== "auto"
                          ? scene.cameraMotionOverride
                          : (scene.cameraMotion as string) === "pan" || (scene.cameraMotion as string) === "rack-focus"
                          ? "zoom"
                          : scene.cameraMotion || "zoom";
                      const rawEffect =
                        scene.environmentEffectOverride && scene.environmentEffectOverride !== "auto"
                          ? scene.environmentEffectOverride
                          : scene.environmentEffect || "none";
                      const effectLabel = getEnvironmentEffectLabel(rawEffect);
                      const motionLabel = getCameraMotionLabel(rawMotion);
                      const compLabel = getCompositionLabel(scene.imageCompositionOverride);
                      const trLabel = getTransitionLabel(scene.slideTransitionOverride);
                      const durationSec = Math.max(0, scene.endTime - scene.startTime);
                      const statusLabel =
                        scene.imageStatus === "ready"
                          ? "Pronta"
                          : scene.imageStatus === "error"
                          ? "Erro"
                          : scene.imageStatus === "generating"
                          ? "A gerar"
                          : "Na fila";

                      return (
                        <article
                          key={scene.id}
                          className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                        >
                          {/* Pré-visualização da imagem com scrim e atalho rápido para upload */}
                          <div className={`relative overflow-hidden ${canvasDims.aspectClass} bg-slate-900`}>
                            {scene.imageUrl ? (
                              <img
                                src={scene.imageUrl}
                                alt={`Imagem da cena ${sceneNumber}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                              />
                            ) : (
                              <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 to-slate-950 p-4 text-center text-xs text-slate-300">
                                {isGenerating ? (
                                  <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
                                ) : (
                                  <ImageIcon className="h-7 w-7 text-slate-500" />
                                )}
                                <span className="font-medium">
                                  {scene.imageStatus === "error"
                                    ? "Falha na geração"
                                    : isGenerating
                                    ? "A gerar imagem…"
                                    : "Aguardando imagem"}
                                </span>
                              </div>
                            )}

                            {/* Scrim inferior legível (WCAG) */}
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

                            <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white">
                                {scene.imageStatus === "ready" ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                ) : scene.imageStatus === "error" ? (
                                  <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                                ) : isGenerating ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" />
                                ) : (
                                  <Clock3 className="h-3.5 w-3.5 text-amber-300" />
                                )}
                                <span>{statusLabel}</span>
                              </span>

                              <label
                                title="Atualizar imagem enviando um ficheiro PNG, JPG ou WebP do dispositivo (máx. 4 MB)"
                                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-slate-950/90 ${
                                  isUploading || busy || exporting ? "pointer-events-none opacity-60" : ""
                                }`}
                              >
                                {isUploading ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5" />
                                )}
                                <span>{isUploading ? "A enviar…" : scene.imageUrl ? "Trocar foto" : "Enviar foto"}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="sr-only"
                                  disabled={isUploading || busy || exporting}
                                  onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    event.currentTarget.value = "";
                                    if (file) void uploadExternalSceneImage(scene, file, sceneNumber);
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          {/* Metadados limpos (sem pills) */}
                          <div className="flex flex-1 flex-col p-4">
                            <div className="flex items-baseline justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                Cena {sceneNumber}
                              </h4>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {stamp(scene.startTime)}–{stamp(scene.endTime)} · {durationSec.toFixed(1).replace(".", ",")}s
                              </span>
                            </div>

                            <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {motionLabel}
                              {effectLabel ? ` · ${effectLabel}` : ""}
                              {` · ${compLabel}`}
                              {` · ${canvasDims.aspectLabel}`}
                            </p>

                            {/* Prompt da cena + botão copiar com formato */}
                            <div className="mt-3.5 border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
                              <div className="mb-1.5 flex items-center justify-between gap-2">
                                <label
                                  htmlFor={`scene-prompt-${scene.id}`}
                                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                                >
                                  Prompt da cena
                                </label>
                                <button
                                  type="button"
                                  onClick={() => void copySceneImagePrompt(scene, sceneNumber)}
                                  title={`Copiar prompt com estilo e formato ${canvasDims.aspectLabel} (${canvasDims.imgW}×${canvasDims.imgH} px)`}
                                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                                    isCopied
                                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                                      : "text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                                  }`}
                                >
                                  {isCopied ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  <span>{isCopied ? "Copiado" : "Copiar c/ formato"}</span>
                                </button>
                              </div>
                              <textarea
                                id={`scene-prompt-${scene.id}`}
                                value={scene.imagePrompt || ""}
                                onChange={(event) =>
                                  setScenes((currentList) =>
                                    currentList.map((item) =>
                                      item.id === scene.id
                                        ? { ...item, imagePrompt: event.target.value }
                                        : item
                                    )
                                  )
                                }
                                rows={3}
                                placeholder="Descreva o que deve aparecer nesta cena…"
                                className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs leading-relaxed text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:bg-slate-950"
                              />
                              <p className="mt-1 text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                                Formato incluído ao copiar: {canvasDims.aspectLabel} ({canvasDims.imgW}×{canvasDims.imgH} px)
                              </p>
                            </div>

                            {/* Ajustes expansíveis (sem caixas aninhadas nem truncamentos) */}
                            <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSceneSettings((current) => ({
                                    ...current,
                                    [scene.id]: !current[scene.id],
                                  }))
                                }
                                aria-expanded={isExpanded}
                                className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left text-xs font-semibold text-slate-700 transition-colors hover:text-slate-950 dark:text-slate-200 dark:hover:text-white"
                              >
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  <span className="truncate">Movimento e slide</span>
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  <span>
                                    {compLabel} · {trLabel}
                                  </span>
                                  <ChevronDown
                                    className={`h-4 w-4 transition-transform duration-200 ${
                                      isExpanded ? "rotate-180" : ""
                                    }`}
                                  />
                                </span>
                              </button>

                              {isExpanded && (
                                <div className="mt-2.5 space-y-3 pb-1">
                                  <div className="space-y-2.5">
                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Efeito de câmara
                                      <select
                                        value={scene.cameraMotionOverride || "auto"}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, {
                                            cameraMotionOverride: event.target.value as Scene["cameraMotionOverride"],
                                            cameraIntensityOverride:
                                              event.target.value === "auto"
                                                ? undefined
                                                : scene.cameraIntensityOverride,
                                          })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      >
                                        <option value="auto">Automático (diretor)</option>
                                        <option value="zoom">Zoom cinematográfico</option>
                                        <option value="tilt">Tilt vertical</option>
                                        <option value="tracking">Tracking dinâmico</option>
                                        <option value="diagonal">Movimento diagonal</option>
                                        <option value="parallax">Parallax de profundidade</option>
                                        <option value="light-sweep">Passagem de luz</option>
                                        <option value="slide-zoom">Entrada da direita + zoom</option>
                                      </select>
                                    </label>

                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      <span className="flex items-center justify-between gap-2">
                                        <span>Intensidade</span>
                                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                          {Math.round(
                                            (scene.cameraIntensityOverride ?? scene.cameraIntensity ?? 0.3) * 100
                                          )}
                                          %
                                        </span>
                                      </span>
                                      <input
                                        type="range"
                                        min="0.15"
                                        max="0.65"
                                        step="0.05"
                                        value={scene.cameraIntensityOverride ?? scene.cameraIntensity ?? 0.3}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, {
                                            cameraIntensityOverride: Number(event.target.value),
                                          })
                                        }
                                        className="mt-1.5 w-full accent-indigo-600"
                                      />
                                    </label>

                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Efeito ambiental
                                      <select
                                        value={scene.environmentEffectOverride || "auto"}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, {
                                            environmentEffectOverride: event.target.value as Scene["environmentEffectOverride"],
                                            environmentIntensityOverride:
                                              event.target.value === "auto"
                                                ? undefined
                                                : event.target.value === "none"
                                                ? 0
                                                : (scene.environmentIntensityOverride ??
                                                    scene.environmentIntensity ??
                                                    0.2),
                                          })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      >
                                        <option value="auto">Automático (diretor)</option>
                                        <option value="none">Sem efeito</option>
                                        <option value="rain">Chuva</option>
                                        <option value="snow">Neve</option>
                                        <option value="smoke">Fumo</option>
                                      </select>
                                    </label>
                                  </div>

                                  <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800/80">
                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Composição
                                      <select
                                        value={scene.imageCompositionOverride || "auto"}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, {
                                            imageCompositionOverride: event.target.value as Scene["imageCompositionOverride"],
                                          })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      >
                                        <option value="auto">Auto (alterna)</option>
                                        <option value="cinema">Cinema</option>
                                        <option value="moldura">Moldura</option>
                                        <option value="papel">Papel</option>
                                      </select>
                                    </label>

                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Transição
                                      <select
                                        value={scene.slideTransitionOverride || "auto"}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, {
                                            slideTransitionOverride: event.target.value as Scene["slideTransitionOverride"],
                                          })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      >
                                        <option value="auto">Auto (alterna)</option>
                                        <option value="none">Corte direto</option>
                                        <option value="feixe">Feixe</option>
                                        <option value="dourado">Dourado</option>
                                        <option value="empurrar">Empurrar</option>
                                        <option value="circulo">Círculo</option>
                                      </select>
                                    </label>

                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Título (opcional)
                                      <input
                                        type="text"
                                        value={scene.slideTitle || ""}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, { slideTitle: event.target.value })
                                        }
                                        placeholder="Capítulo I"
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      />
                                    </label>

                                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      Subtítulo (opcional)
                                      <input
                                        type="text"
                                        value={scene.slideSubtitle || ""}
                                        onChange={(event) =>
                                          updateSceneById(scene.id, { slideSubtitle: event.target.value })
                                        }
                                        placeholder="A origem"
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                      />
                                    </label>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Rodapé de ações do card */}
                          <div className="mt-auto space-y-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800/80 dark:bg-slate-950/40">
                            <div className="grid grid-cols-3 gap-2">
                              <label
                                title="Atualizar imagem enviando ficheiro PNG, JPG ou WebP do dispositivo (máx. 4 MB)"
                                className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${
                                  isUploading || busy || exporting ? "pointer-events-none opacity-55" : ""
                                }`}
                              >
                                {isUploading ? (
                                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span>{isUploading ? "Enviando…" : "Enviar"}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="sr-only"
                                  disabled={isUploading || busy || exporting}
                                  onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    event.currentTarget.value = "";
                                    if (file) void uploadExternalSceneImage(scene, file, sceneNumber);
                                  }}
                                />
                              </label>

                              <button
                                type="button"
                                onClick={() => startVoiceImagePrompt(scene.id)}
                                disabled={voicePromptSceneId !== null}
                                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Mic className="h-3.5 w-3.5 shrink-0" />
                                <span>{voicePromptSceneId === scene.id ? "Ouvindo…" : "Voz"}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => openSceneDirector(scene)}
                                disabled={busy || exporting || imageQueueBusy || isGenerating}
                                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                              >
                                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                                <span>Diretor</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => void regenerateSceneImage(scene)}
                              disabled={imageQueueBusy || busy || exporting || isGenerating}
                              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {isGenerating ? (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>
                                {isGenerating
                                  ? "A gerar imagem…"
                                  : scene.imageUrl
                                  ? "Gerar novamente"
                                  : "Gerar imagem"}
                              </span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
                  <ImageIcon className="h-8 w-8 text-slate-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      Ainda não há imagens geradas neste projeto
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Carregue uma narração e gere o vídeo ou recupere uma geração anterior.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void restoreSavedImages()}
                    disabled={busy || exporting}
                    className="rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                  >
                    Recuperar imagens guardadas
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Palco de pré-visualização do vídeo + barra de controlo integrada */}
              <div
                ref={stageContainerRef}
                className={isFullscreen
                  ? "fixed inset-0 z-[10000] flex h-[100dvh] w-screen max-w-none flex-col overflow-hidden rounded-none border-0 bg-slate-950 shadow-none"
                  : "overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm dark:border-slate-800"}
              >
                <div className={isFullscreen
                  ? "relative flex min-h-0 flex-1 items-center justify-center bg-slate-950"
                  : "relative flex min-h-[260px] items-center justify-center bg-slate-950 sm:min-h-[340px]"}>
                  <canvas
                    ref={canvasRef}
                    width={canvasDims.W}
                    height={canvasDims.H}
                    className={
                      scenes.length > 0
                        ? isFullscreen
                          ? "mx-auto h-full max-h-full w-auto max-w-full object-contain"
                          : "mx-auto h-auto max-h-[430px] w-auto max-w-full object-contain"
                        : "hidden"
                    }
                  />

                  {scenes.length === 0 && (audio && words.length > 0 ? (
                    <HybridProcessingRoadmap
                      stage={processingStage}
                      imageProgress={imageProgress}
                      chunkProgress={chunkProgress}
                      busy={busy}
                      hasError={Boolean(error)}
                      audioName={audio.name}
                      durationLabel={stamp(duration)}
                      formatLabel={canvasDims.aspectLabel}
                      exportQuality={exportQuality}
                      onStart={() => void createVideo()}
                      onRestore={() => void restoreSavedImages()}
                    />
                  ) : (
                    <div
                      className={`relative w-full overflow-hidden bg-gradient-to-br from-indigo-950 via-slate-900 to-amber-900 ${
                        videoFormat === "vertical"
                          ? "mx-auto max-w-[300px] aspect-[9/16]"
                          : videoFormat === "square"
                          ? "mx-auto max-w-[420px] aspect-square"
                          : "aspect-video max-h-[430px]"
                      }`}
                    >
                      <img
                        src="https://picsum.photos/id/1018/1280/720"
                        alt="Pré-visualização cinematográfica Ohóna vídeo"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                        className="absolute inset-0 h-full w-full object-cover opacity-85"
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/35 to-amber-500/20" />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-transparent to-slate-950/30" />

                      {/* Marca Ohóna Vídeo no canto superior esquerdo */}
                      <div
                        className={`relative z-10 flex items-center justify-between p-4 sm:p-5 transition-opacity ${
                          showWatermark ? "opacity-100" : "opacity-90"
                        }`}
                      >
                        <div className="inline-flex items-center gap-2 rounded-xl bg-slate-950/45 px-3 py-1.5 backdrop-blur-sm">
                          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#5B4AF4] to-[#3B82F6] text-white">
                            <Play className="h-3.5 w-3.5 fill-current" />
                          </span>
                          <span className="text-sm font-extrabold tracking-tight text-white">
                            Ohóna Vídeo
                          </span>
                        </div>
                        <span className="rounded-lg bg-slate-950/45 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-200 backdrop-blur-sm">
                          {canvasDims.aspectLabel} · {exportQuality}
                        </span>
                      </div>

                      {/* Texto de destaque + ações rápidas no palco */}
                      <div className="relative z-10 flex h-[calc(100%-64px)] flex-col justify-center px-5 pb-8 sm:px-8">
                        <div className="max-w-lg space-y-3">
                          <h3 className="text-2xl font-black leading-[1.08] tracking-tight text-white drop-shadow-md sm:text-4xl">
                            Transforme{" "}
                            <span className="block">suas ideias em</span>
                            <span className="relative inline-block text-amber-300">
                              <span>vídeos incríveis</span>
                              <span
                                aria-hidden="true"
                                className="mt-1 block h-1.5 w-full rounded-full bg-gradient-to-r from-amber-300 via-yellow-300 to-amber-400/40"
                              />
                            </span>
                          </h3>
                          <p className="max-w-md text-xs font-medium text-slate-200/95 sm:text-sm">
                            {audio
                              ? `Narração pronta (${audio.name} · ${stamp(duration)}). Gere agora as cenas no Ohóna vídeo.`
                              : "Carregue uma narração ou pacote do Estúdio de Áudio para gerar cenas cinematográficas e tipografia cinética."}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {words.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => void createVideo()}
                                disabled={busy || exporting}
                                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-4 py-2.5 text-xs font-extrabold text-white shadow-lg transition hover:brightness-110 disabled:opacity-45"
                              >
                                {busy ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Sparkles className="h-4 w-4" />
                                )}
                                <span>{busy ? "A gerar…" : "Gerar Ohóna vídeo"}</span>
                              </button>
                            ) : (
                              <>
                                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-3.5 py-2 text-xs font-bold text-white shadow-md transition hover:brightness-110">
                                  <Upload className="h-3.5 w-3.5" />
                                  <span>Enviar áudio</span>
                                  <input
                                    type="file"
                                    accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = "";
                                      void onFile(f);
                                    }}
                                  />
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/25 bg-slate-950/60 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-slate-900/80">
                                  <FileArchive className="h-3.5 w-3.5" />
                                  <span>Enviar ZIP</span>
                                  <input
                                    type="file"
                                    accept=".zip,application/zip"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = "";
                                      void onFile(f, "zip");
                                    }}
                                  />
                                </label>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void restoreSavedImages()}
                              disabled={busy || exporting}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-slate-950/60 px-3.5 py-2 text-xs font-semibold text-slate-100 backdrop-blur-sm transition hover:bg-slate-900/80 disabled:opacity-45"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Recuperar imagens</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Barra de reprodução integrada no fundo do leitor */}
                <div className="flex items-center gap-3 border-t border-white/10 bg-slate-950 px-3.5 py-2.5 text-white">
                  <button
                    type="button"
                    onClick={() => void togglePlayback()}
                    disabled={!scenes.length}
                    aria-label={playing ? "Pausar pré-visualização" : "Reproduzir pré-visualização"}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white transition hover:bg-white/10 disabled:opacity-40"
                  >
                    {playing ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                  </button>
                  <span className="shrink-0 font-mono text-xs text-slate-200 tabular-nums">
                    {formatClock(current)} / {formatClock(duration || 9)}
                  </span>
                  <input
                    aria-label="Posição do vídeo"
                    type="range"
                    min="0"
                    max={Math.max(0.1, duration || 9)}
                    step="0.05"
                    value={clamp(current, 0, Math.max(0.1, duration || 9))}
                    disabled={!scenes.length}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    className="h-1.5 min-w-[80px] flex-1 cursor-pointer accent-indigo-500 disabled:cursor-default disabled:opacity-50"
                  />
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setIsMuted((muted) => !muted)}
                      aria-label={isMuted ? "Ativar som" : "Silenciar som"}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 transition hover:bg-white/10"
                    >
                      {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCaptions((visible) => !visible)}
                      aria-label={showCaptions ? "Ocultar legendas" : "Mostrar legendas"}
                      aria-pressed={showCaptions}
                      className={
                        showCaptions
                          ? "flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/90 text-white transition"
                          : "flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10"
                      }
                    >
                      <Captions className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      aria-label={isFullscreen ? "Sair do ecrã inteiro" : "Expandir para ecrã inteiro"}
                      aria-pressed={isFullscreen}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 transition hover:bg-white/10"
                    >
                      {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen((open) => !open)}
                      aria-label="Alternar painel de configurações"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 transition hover:bg-white/10"
                    >
                      <Settings className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Linha do tempo com 3 faixas: Imagens, Áudio, Legendas */}
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">Linha do tempo</span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {stamp(duration)} · {scenes.length} cenas
                  </span>
                </div>

                {/* Área unificada da régua + faixas para suportar agulha contínua vertical */}
                <div className="relative">
                  {/* Agulha contínua do playhead sobre todas as faixas */}
                  <div className="pointer-events-none absolute inset-y-0 left-[88px] right-0 z-20 sm:left-[104px]">
                    <div
                      className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2 bg-slate-900 dark:bg-indigo-400"
                      style={{ left: `${playheadPct}%` }}
                    >
                      <span className="absolute -top-0.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-slate-900 bg-white dark:border-indigo-400 dark:bg-slate-900" />
                    </div>
                  </div>

                  {/* Régua temporal */}
                  <div className="relative mb-2 flex items-center gap-2">
                    <div className="w-20 shrink-0 sm:w-24" />
                    <div
                      onClick={(e) => {
                        if (!scenes.length) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
                        seekTo(ratio * timelineTotal);
                      }}
                      className="relative flex flex-1 cursor-pointer justify-between border-b border-slate-200 pb-1.5 font-mono text-[10px] text-slate-400 tabular-nums dark:border-slate-800"
                    >
                      {rulerTicks.map((sec, idx) => (
                        <span key={idx}>{sec}s</span>
                      ))}
                    </div>
                  </div>

                  <div className="relative space-y-2">
                    {/* Faixa 1: Imagens */}
                    <div className="flex items-center gap-2">
                      <span className="flex w-20 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:w-24">
                        <ImageIcon className="h-3.5 w-3.5 text-slate-400" />
                        <span>Imagens</span>
                      </span>
                      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1 studio-scroll dark:border-slate-800 dark:bg-slate-950/60">
                        {scenes.length > 0
                          ? scenes.map((scene, index) => {
                              const isCurrent =
                                current >= scene.startTime && current <= scene.endTime;
                              const firstKeyword =
                                (scene.kineticText || scene.narration || `Cena ${index + 1}`)
                                  .trim()
                                  .split(/\s+/)[0] || "TEXTO";
                              return (
                                <button
                                  key={scene.id}
                                  type="button"
                                  onClick={() => seekTo(scene.startTime)}
                                  title={scene.narration}
                                  style={{
                                    flexGrow: Math.max(0.4, scene.endTime - scene.startTime),
                                  }}
                                  className={`relative h-10 min-w-[54px] flex-1 overflow-hidden rounded-lg border transition ${
                                    isCurrent
                                      ? "border-indigo-500 ring-2 ring-indigo-500/35"
                                      : "border-slate-200 dark:border-slate-700"
                                  } bg-slate-950`}
                                >
                                  {scene.imageUrl ? (
                                    <img
                                      src={scene.imageUrl}
                                      alt={`Cena ${index + 1}`}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <span className="flex h-full flex-col items-center justify-center px-1.5 text-center leading-tight">
                                      <span className="truncate max-w-full text-[10px] font-black tracking-wide text-violet-300 uppercase">
                                        {scene.engine === "kinetic" ? firstKeyword : `Cena ${index + 1}`}
                                      </span>
                                      <span className="text-[8px] font-semibold text-slate-400">
                                        {scene.engine === "kinetic" ? "Kinetic" : "Imagem"}
                                      </span>
                                    </span>
                                  )}
                                </button>
                              );
                            })
                          : [1, 2, 3, 4, 5, 6, 7].map((frameIdx) => (
                              <div
                                key={frameIdx}
                                className="h-10 min-w-[56px] flex-1 overflow-hidden rounded-lg border border-slate-200 bg-gradient-to-br from-indigo-900 via-slate-800 to-amber-700 dark:border-slate-700"
                              >
                                <img
                                  src="https://picsum.photos/id/1018/240/135"
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                  className="h-full w-full object-cover opacity-85"
                                />
                              </div>
                            ))}
                      </div>
                    </div>

                    {/* Faixa 2: Áudio */}
                    <div className="flex items-center gap-2">
                      <span className="flex w-20 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:w-24">
                        <Music className="h-3.5 w-3.5 text-slate-400" />
                        <span>Áudio</span>
                      </span>
                      <div
                        onClick={(e) => {
                          if (!scenes.length) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
                          seekTo(ratio * timelineTotal);
                        }}
                        className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-[2px] overflow-hidden rounded-xl bg-gradient-to-r from-sky-400 to-cyan-400 px-2 shadow-inner dark:from-sky-600 dark:to-cyan-600"
                      >
                        {timelineWaveform.map((height, i) => (
                          <i
                            key={i}
                            className="min-w-[2px] flex-1 rounded-full bg-sky-950/35 dark:bg-sky-950/55"
                            style={{ height: `${height}%` }}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Faixa 3: Legendas */}
                    <div className="flex items-center gap-2">
                      <span className="flex w-20 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:w-24">
                        <Type className="h-3.5 w-3.5 text-slate-400" />
                        <span>Legendas</span>
                      </span>
                      <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 studio-scroll">
                        {subtitleChunks.length > 0 ? (
                          subtitleChunks.map((chunk, index) => (
                            <button
                              key={index}
                              type="button"
                              onClick={() => seekTo(chunk.startTime)}
                              className="shrink-0 rounded-lg bg-gradient-to-r from-[#5B4AF4] to-[#6366F1] px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs transition hover:brightness-110"
                            >
                              {chunk.words.map((w) => w.w).join(" ")}
                            </button>
                          ))
                        ) : (
                          <div className="inline-flex items-center rounded-lg bg-gradient-to-r from-[#5B4AF4] to-[#6366F1] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs">
                            Transforme suas ideias em vídeos incríveis
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* Notificações flutuantes com diagnóstico legível e copiável */}
          {(status || error) && (
            <div className="pointer-events-none fixed inset-x-0 top-20 z-[12000] flex justify-center px-4 sm:top-24 sm:justify-end sm:px-6">
              <div className={`pointer-events-auto relative w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl animate-in slide-in-from-top-3 fade-in duration-200 ${error ? "border-rose-300 bg-white/95 text-rose-900 dark:border-rose-800 dark:bg-slate-950/95 dark:text-rose-100" : "border-emerald-300 bg-white/95 text-slate-900 dark:border-emerald-800 dark:bg-slate-950/95 dark:text-slate-100"}`}>
                <div className="flex items-start gap-3 p-4 pr-3">
                  {error ? <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />}
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm font-semibold leading-relaxed ${error ? "max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-xs" : ""}`} role={error ? "alert" : "status"} aria-live={error ? "assertive" : "polite"}>
                      {error || status}
                      {!error && provider ? ` · Direção IA: ${provider}` : ""}
                    </p>
                    {error ? (
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                        <button type="button" onClick={() => void navigator.clipboard?.writeText(error)} className="font-bold underline underline-offset-2">Copiar diagnóstico completo</button>
                        <span className="opacity-65">Esta mensagem ficará visível durante 30 segundos.</span>
                      </div>
                    ) : <p className="mt-1 text-[11px] opacity-65">A notificação será fechada automaticamente.</p>}
                  </div>
                  <button type="button" onClick={() => { setStatus(""); setError(""); }} aria-label="Fechar notificação" className="rounded-lg p-1 opacity-60 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className={`h-1 w-full origin-left ${error ? "animate-[toast-progress_30s_linear_forwards] bg-rose-500" : "animate-[toast-progress_6.5s_linear_forwards] bg-emerald-500"}`} />
              </div>
            </div>
          )}

          {/* Vídeo final exportado */}
          {videoUrl && (
            <div className="space-y-2.5 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/70 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  <Film className="h-4 w-4" />
                  <span>Vídeo final pronto</span>
                </div>
                <a
                  href={videoUrl}
                  download={`ohona-video.${videoMime.includes("mp4") ? "mp4" : "webm"}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descarregar vídeo final</span>
                </a>
              </div>
              <video
                controls
                playsInline
                src={videoUrl}
                className="max-h-[400px] w-full rounded-xl bg-black"
              />
            </div>
          )}

          {/* Pacote de publicação para YouTube */}
          {(youtubeMetadata || youtubeAssetsBusy) && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tv className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Pacote de publicação para YouTube
                  </h3>
                </div>
                {youtubeAssetsBusy && (
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    A preparar…
                  </span>
                )}
              </div>
              {youtubeMetadata && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          Título
                        </label>
                        <button
                          type="button"
                          onClick={() => void copyYoutubeText("title", youtubeMetadata.title)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400"
                        >
                          <Clipboard className="h-3 w-3" />
                          {youtubeCopied === "title" ? "Copiado" : "Copiar"}
                        </button>
                      </div>
                      <textarea
                        readOnly
                        value={youtubeMetadata.title}
                        rows={2}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          Tags
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void copyYoutubeText("tags", youtubeMetadata.tags.join(", "))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400"
                        >
                          <Clipboard className="h-3 w-3" />
                          {youtubeCopied === "tags" ? "Copiado" : "Copiar todas"}
                        </button>
                      </div>
                      <textarea
                        readOnly
                        value={youtubeMetadata.tags.join(", ")}
                        rows={3}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Descrição
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void copyYoutubeText("description", youtubeMetadata.description)
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400"
                      >
                        <Clipboard className="h-3 w-3" />
                        {youtubeCopied === "description" ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                    <textarea
                      readOnly
                      value={youtubeMetadata.description}
                      rows={6}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    />
                  </div>
                </div>
              )}
              {youtubeThumbnail && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Thumbnail 16:9
                  </p>
                  <img
                    src={youtubeThumbnail}
                    alt="Thumbnail gerada para o YouTube"
                    className="max-h-64 w-auto rounded-xl border border-slate-200 dark:border-slate-700"
                  />
                  <a
                    href={youtubeThumbnail}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    Abrir thumbnail
                  </a>
                </div>
              )}
              <button
                type="button"
                onClick={() => void generateYoutubeAssets()}
                disabled={youtubeAssetsBusy || busy}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${youtubeAssetsBusy ? "animate-spin" : ""}`} />
                <span>
                  {youtubeAssetsBusy
                    ? "A gerar…"
                    : "Gerar novamente título, descrição, tags e thumbnail"}
                </span>
              </button>
            </section>
          )}

          {/* Storyboard de cenas quando já há plano */}
          {scenes.length > 0 && visualTab === "preview" && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Storyboard
                  </h3>
                  <span className="rounded-lg bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    {scenes.length} cenas
                  </span>
                  {imageProgress.total > 0 && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Imagens prontas: {scenes.filter((s) => s.engine === "image" && s.imageStatus === "ready").length}/
                      {scenes.filter((s) => s.engine === "image").length}
                    </span>
                  )}
                </div>
                {scenes.some(
                  (s) =>
                    s.engine === "image" &&
                    (!s.imageUrl ||
                      s.imageStatus === "error" ||
                      s.imageStatus === "queued" ||
                      s.imageStatus === "generating")
                ) && (
                  <button
                    type="button"
                    onClick={() => void continueImageGeneration()}
                    disabled={imageQueueBusy || busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${imageQueueBusy ? "animate-spin" : ""}`} />
                    <span>
                      {imageQueueBusy
                        ? "A continuar geração…"
                        : "Continuar imagens pendentes"}
                    </span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {scenes.map((scene, index) => (
                  <article
                    key={scene.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => seekTo(scene.startTime)}
                        className="flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400 tabular-nums"
                      >
                        <Clock3 className="h-3 w-3" />
                        {stamp(scene.startTime)}–{stamp(scene.endTime)}
                      </button>
                      <select
                        aria-label={`Motor da cena ${index + 1}`}
                        value={scene.engine}
                        onChange={(e) =>
                          updateScene(index, { engine: e.target.value as Scene["engine"] })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value="kinetic">Impacto tipográfico</option>
                        <option value="image">Imagem dinâmica</option>
                      </select>
                    </div>
                    <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {scene.narration}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {scene.visualGoal}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {scene.engine === "image"
                          ? scene.imageStatus === "ready"
                            ? "Imagem pronta"
                            : scene.imageStatus === "error"
                            ? "Falha na imagem"
                            : scene.imageStatus === "generating"
                            ? "A gerar imagem…"
                            : "Na fila"
                          : "Fundo preto + tipografia"}
                      </span>
                      {scene.engine === "image" && scene.imageStatus !== "ready" && (
                        <button
                          type="button"
                          onClick={() => void continueImageGeneration(scene.id)}
                          disabled={imageQueueBusy || busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                        >
                          <RefreshCw className="h-3 w-3" />
                          {scene.imageStatus === "error" ? "Tentar novamente" : "Gerar imagem"}
                        </button>
                      )}
                    </div>
                    {scene.engine === "image" && (scene.imageStatus === "error" || scene.imageStatus === "queued") && (
                      <div className="mt-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-900/70 dark:bg-amber-950/20">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                          <div>
                            <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                              {scene.imageStatus === "error" ? "A geração automática falhou" : "Imagem ainda não disponível"}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                              Copie o prompt, gere a imagem noutra plataforma e envie-a aqui. A imagem será associada automaticamente a esta cena. Também pode usar esta opção se a geração tiver ficado pendente após recuperar o projeto.
                            </p>
                          </div>
                        </div>
                        <textarea
                          readOnly
                          aria-label={`Prompt da imagem da cena ${index + 1}`}
                          value={formatSceneImagePrompt(scene, videoFormat, imageStyle, notes)}
                          rows={4}
                          onFocus={(event) => event.currentTarget.select()}
                          className="w-full resize-y rounded-lg border border-amber-200 bg-white p-2 text-[11px] leading-relaxed text-slate-700 dark:border-amber-900 dark:bg-slate-950 dark:text-slate-200"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void copySceneImagePrompt(scene)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/50"
                          >
                            {copiedImagePromptSceneId === scene.id ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
                            {copiedImagePromptSceneId === scene.id ? "Prompt copiado" : "Copiar prompt"}
                          </button>
                          <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-indigo-700 ${uploadingImageSceneId === scene.id ? "pointer-events-none opacity-60" : ""}`}>
                            {uploadingImageSceneId === scene.id
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : <Upload className="h-3.5 w-3.5" />}
                            {uploadingImageSceneId === scene.id ? "A enviar imagem…" : "Enviar imagem"}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="sr-only"
                              disabled={uploadingImageSceneId === scene.id || busy}
                              onChange={(event) => {
                                const file = event.currentTarget.files?.[0];
                                event.currentTarget.value = "";
                                if (file) void uploadExternalSceneImage(scene, file);
                              }}
                            />
                          </label>
                        </div>
                        <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                          PNG, JPG ou WebP · máximo 4 MB
                        </p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Coluna Direita: Painel Configurações acoplado */}
        {settingsOpen && (
          <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 md:sticky md:top-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-slate-700 dark:text-slate-300" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {panelTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Fechar painel de configurações"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editorTab === "video" && (
              <div className="space-y-4">
                {/* Fonte de narração compacta */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      Narração (Áudio / ZIP)
                    </span>
                    <button
                      type="button"
                      onClick={() => void restoreSavedImages()}
                      disabled={busy || exporting}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 disabled:opacity-45 dark:text-indigo-400"
                    >
                      Recuperar imagens
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                      <FileAudio className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Enviar áudio</span>
                      <input
                        type="file"
                        accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          void onFile(f);
                        }}
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                      <FileArchive className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Enviar ZIP</span>
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          void onFile(f, "zip");
                        }}
                      />
                    </label>
                  </div>
                  {audio && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800/70">
                      <span className="truncate font-bold text-slate-800 dark:text-slate-100">
                        {audio.name}
                      </span>
                      <span className="shrink-0 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {stamp(duration)} · {words.length}p
                      </span>
                    </div>
                  )}
                </div>

                {/* Qualidade de Exportação */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Qualidade de Exportação
                  </span>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Qualidade de Exportação">
                    {(
                      [
                        { id: "1080p", title: "1080p", sub: "(Full HD)" },
                        { id: "720p", title: "720p", sub: "HD" },
                        { id: "480p", title: "480p", sub: "SD" },
                      ] as const
                    ).map((q) => {
                      const active = exportQuality === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setExportQuality(q.id)}
                          className={
                            active
                              ? "flex flex-col items-center justify-center rounded-xl bg-gradient-to-br from-[#5B4AF4] to-[#3B82F6] px-2 py-2.5 text-white shadow-sm"
                              : "flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 text-slate-700 transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                          }
                        >
                          <span className="text-xs font-extrabold">{q.title}</span>
                          <span
                            className={`text-[10px] font-medium ${
                              active ? "text-indigo-100" : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            {q.sub}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Formato & Idioma */}
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <span>Formato</span>
                    <select
                      value={exportContainer}
                      onChange={(e) => setExportContainer(e.target.value as ExportContainer)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="mp4">MP4 (.mp4)</option>
                      <option value="webm">WebM (.webm)</option>
                      <option value="auto">Automático</option>
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <span>Idioma</span>
                    <select
                      value={idioma}
                      onChange={(e) => setIdioma(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {IDIOMAS.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Proporção: 16:9 YouTube | 9:16 Shorts | 1:1 Redes */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Proporção
                  </span>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Proporção do vídeo">
                    {(
                      [
                        { id: "horizontal", title: "16:9", sub: "YouTube", icon: Monitor },
                        { id: "vertical", title: "9:16", sub: "Shorts", icon: Smartphone },
                        { id: "square", title: "1:1", sub: "Redes", icon: Square },
                      ] as const
                    ).map((ratio) => {
                      const Icon = ratio.icon;
                      const active = videoFormat === ratio.id;
                      return (
                        <button
                          key={ratio.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVideoFormat(ratio.id)}
                          className={
                            active
                              ? "flex flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-indigo-500 bg-indigo-50/80 px-2 py-2.5 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-200"
                              : "flex flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 text-slate-700 transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                          }
                        >
                          <Icon className="h-4 w-4" />
                          <span className="text-xs font-extrabold">{ratio.title}</span>
                          <span className="text-[10px] font-medium opacity-80">{ratio.sub}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Switches */}
                <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Adicionar Marca d&apos;Água
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showWatermark}
                      aria-label="Adicionar Marca d'Água"
                      onClick={() => setShowWatermark((v) => !v)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        showWatermark
                          ? "bg-indigo-600"
                          : "bg-slate-200 dark:bg-slate-700"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                          showWatermark ? "translate-x-5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Publicar no YouTube
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoYoutubePack}
                      aria-label="Publicar no YouTube"
                      onClick={() => setAutoYoutubePack((v) => !v)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        autoYoutubePack
                          ? "bg-indigo-600"
                          : "bg-slate-200 dark:bg-slate-700"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                          autoYoutubePack ? "translate-x-5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Botão principal de geração / aplicação */}
                <div className="space-y-2 pt-1">
                  {scenes.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          renderFrame(current);
                          setStatus(
                            `Configurações aplicadas: ${canvasDims.aspectLabel} · ${exportQuality} · ${exportContainer.toUpperCase()}.`
                          );
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-4 py-3 text-xs font-extrabold text-white shadow-sm transition hover:brightness-110"
                      >
                        <Check className="h-4 w-4" />
                        <span>Aplicar Configurações</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void createVideo()}
                        disabled={!words.length || busy || exporting}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>{busy ? "A gerar…" : "Gerar Ohóna vídeo novamente"}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void createVideo()}
                      disabled={!words.length || busy || exporting}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-4 py-3 text-xs font-extrabold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      <span>{busy ? "A gerar…" : "Gerar Ohóna vídeo"}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {editorTab === "audio" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Catálogo de trilhas
                  </span>
                  {hasVoiceBuffer && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={previewWithVoice}
                        onChange={(e) => setPreviewWithVoice(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      <span>Ouvir c/ voz</span>
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                    <FileAudio className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span className="truncate">
                      {customSoundtrack ? customSoundtrack.name : "Enviar trilha própria"}
                    </span>
                    <input
                      type="file"
                      accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        void onCustomSoundtrackFile(f);
                      }}
                    />
                  </label>
                  {customSoundtrack && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleTrackPreview(-1)}
                        aria-label={
                          previewTrackId === -1 ? "Parar trilha própria" : "Ouvir trilha própria"
                        }
                        className={
                          previewTrackId === -1
                            ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
                            : "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }
                      >
                        {previewTrackId === -1 ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Play className="h-3 w-3 fill-current" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={clearCustomSoundtrack}
                        aria-label="Remover trilha própria"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 dark:border-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-1 studio-scroll">
                  {TRILHAS_CATALOG.map((track) => {
                    const isSelected = selectedTrack === track.id;
                    const isPlayingPreview = previewTrackId === track.id;
                    return (
                      <div
                        key={track.id}
                        onClick={() => setSelectedTrack(track.id)}
                        className={
                          isSelected
                            ? "flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-indigo-500 bg-indigo-50/70 px-3 py-2 dark:border-indigo-500 dark:bg-indigo-950/40"
                            : "flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50"
                        }
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                              {track.id === 0 ? "0" : `#${track.id}`} {track.nome}
                            </span>
                            <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              {track.mood}
                            </span>
                          </div>
                        </div>
                        {track.id > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleTrackPreview(track.id);
                            }}
                            aria-label={
                              isPlayingPreview
                                ? `Parar prévia de ${track.nome}`
                                : `Ouvir prévia de ${track.nome}`
                            }
                            className={
                              isPlayingPreview
                                ? "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
                                : "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            }
                          >
                            {isPlayingPreview ? (
                              <Square className="h-2.5 w-2.5 fill-current" />
                            ) : (
                              <Play className="h-2.5 w-2.5 fill-current" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {selectedTrack !== 0 && (
                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span className="flex items-center gap-1 font-semibold tabular-nums">
                        <Volume2 className="h-3.5 w-3.5" />
                        Volume: {Math.round(soundtrackVolume * 100)}%
                      </span>
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium">
                        <input
                          type="checkbox"
                          checked={duckOnVoice}
                          onChange={(e) => setDuckOnVoice(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        <span>Baixar na fala</span>
                      </label>
                    </div>
                    <input
                      aria-label="Volume da trilha sonora"
                      type="range"
                      min="0.05"
                      max="0.85"
                      step="0.01"
                      value={soundtrackVolume}
                      onChange={(e) => setSoundtrackVolume(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                  </div>
                )}
              </div>
            )}

            {editorTab === "captions" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Legendas nas imagens
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Exibe legendas dinâmicas na base das cenas visuais.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showCaptions}
                    aria-label="Legendas nas cenas de imagem"
                    onClick={() => setShowCaptions((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      showCaptions ? "bg-indigo-600" : "bg-slate-200 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        showCaptions ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Blocos sincronizados ({subtitleChunks.length})
                  </span>
                  {subtitleChunks.length > 0 ? (
                    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 studio-scroll">
                      {subtitleChunks.map((chunk, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => seekTo(chunk.startTime)}
                          className="flex w-full items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left text-xs transition hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-800/50"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {chunk.words.map((w) => w.w).join(" ")}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                            {stamp(chunk.startTime)}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      Carregue uma narração para ver e navegar pelas legendas sincronizadas.
                    </p>
                  )}
                </div>
              </div>
            )}

            {editorTab === "kinetic" && (
              <div className="space-y-3">
                <label className="block space-y-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>Orientação visual da direção</span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="Ex.: abertura forte, ritmo dinâmico, cores contrastantes…"
                    className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs font-normal text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Cenas Kinetic Typography
                  </span>
                  {scenes.some((s) => s.engine === "kinetic") ? (
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-1 studio-scroll">
                      {scenes.map((scene, index) =>
                        scene.engine === "kinetic" ? (
                          <div
                            key={scene.id}
                            className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <button
                                type="button"
                                onClick={() => seekTo(scene.startTime)}
                                className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums"
                              >
                                {stamp(scene.startTime)}–{stamp(scene.endTime)}
                              </button>
                              <span className="text-slate-500 dark:text-slate-400">
                                Cena {index + 1}
                              </span>
                            </div>
                            <input
                              type="text"
                              value={scene.kineticText}
                              onChange={(e) =>
                                updateScene(index, { kineticText: e.target.value })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                        ) : null
                      )}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      O Ohóna vídeo aplica Kinetic Typography automaticamente na abertura e nas citações diretas.
                    </p>
                  )}
                </div>
              </div>
            )}

            {editorTab === "themes" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Escolha uma identidade visual para todo o vídeo. O preset define a apresentação e a tipografia; as imagens continuam fotográficas.
                  </p>
                  <span className="shrink-0 rounded-lg bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    2 identidades
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {VISUAL_PRESETS.map((preset) => {
                    const active = visualPreset === preset.id;
                    return <button key={preset.id} type="button" aria-pressed={active} onClick={() => setVisualPreset(preset.id)} className={active ? "rounded-xl border-2 border-amber-500 bg-amber-50/70 px-3 py-3 text-left dark:border-amber-400 dark:bg-amber-950/30" : "rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left dark:border-slate-700 dark:bg-slate-800/60"}>
                      <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">{preset.label}</span>
                      <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">{preset.hint}</span>
                    </button>;
                  })}
                </div>
                <p className="pt-2 text-xs font-semibold text-slate-700 dark:text-slate-300">Estilo fotográfico das imagens</p>
                <div className="grid grid-cols-2 gap-2">
                  {IMAGE_STYLES.map((style) => {
                    const active = imageStyle === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setImageStyle(style.id)}
                        className={
                          active
                            ? "rounded-xl border-2 border-indigo-500 bg-indigo-50/70 px-2.5 py-2 text-left dark:border-indigo-500 dark:bg-indigo-950/50"
                            : "rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-left transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60"
                        }
                      >
                        <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                          {style.label}
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                          {style.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Identidade visual:{" "}
                  <strong className="text-amber-600 dark:text-amber-400">{getVisualPreset(visualPreset).label}</strong>
                  {" · "}Fotografia:{" "}
                  <strong className="text-indigo-600 dark:text-indigo-400">{getImageStyle(imageStyle).label}</strong>
                </p>
              </div>
            )}

            {editorTab === "images" && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gere cenas cinematográficas consistentes com o estilo{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {getImageStyle(imageStyle).label}
                  </strong>
                  .
                </p>
                <button
                  type="button"
                  onClick={() => void createVideo()}
                  disabled={!words.length || busy || exporting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-45"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{busy ? "A gerar…" : "Gerar Ohóna vídeo"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void continueImageGeneration()}
                  disabled={!scenes.length || imageQueueBusy || busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${imageQueueBusy ? "animate-spin" : ""}`} />
                  <span>Continuar imagens pendentes</span>
                </button>
                <button
                  type="button"
                  onClick={() => void restoreSavedImages()}
                  disabled={busy || exporting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                >
                  <span>Recuperar imagens guardadas</span>
                </button>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Modal do Diretor de Cenas Interativo */}
      {directorSceneId &&
        (() => {
          const original = scenes.find((scene) => scene.id === directorSceneId);
          if (!original) return null;
          const sceneWords = words.filter(
            (word) => word.ini < original.endTime && word.fim > original.startTime
          );
          return (
            <div className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 p-3 backdrop-blur-sm">
              <section
                role="dialog"
                aria-modal="true"
                aria-label="Diretor de cenas interativo"
                className="mx-auto my-4 max-w-4xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                      Diretor Visual interativo
                    </p>
                    <h2 className="mt-1 text-lg font-black text-slate-900 dark:text-white">
                      Reimaginar esta cena
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      A direção automática original já foi concluída. Esta ferramenta altera apenas o intervalo selecionado.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => !directorBusy && setDirectorSceneId(null)}
                    disabled={directorBusy}
                    className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
                    aria-label="Fechar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950/70">
                    <p className="text-xs font-bold">
                      Cena original · {stamp(original.startTime)}–{stamp(original.endTime)}
                    </p>
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                      {original.narration}
                    </p>
                    <p className="mt-2 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                      Palavras sincronizadas com o áudio
                    </p>
                    <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                      <div className="flex flex-wrap gap-1">
                        {sceneWords.map((word, index) => (
                          <span
                            key={index}
                            className="rounded bg-indigo-100 px-1.5 py-1 text-[10px] text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200"
                          >
                            <span className="opacity-60">{stamp(word.ini)}</span> {word.w}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <label className="block text-xs font-bold">Quantas imagens quer nesta cena?</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={directorCount}
                      onChange={(event) => resizeDirectorParts(Number(event.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                    <p className="text-[10px] text-slate-500">
                      Quantidade dinâmica, sem limite artificial. A duração da cena será distribuída entre todas as imagens.
                    </p>
                    <label className="block pt-2 text-xs font-bold">
                      Comando geral ao diretor (opcional)
                    </label>
                    <textarea
                      rows={2}
                      value={directorCommand}
                      onChange={(event) => {
                        setDirectorCommand(event.target.value);
                        setDirectorPrepared(false);
                      }}
                      placeholder="Ex.: dividir em quatro imagens e manter a mesma personagem e continuidade visual…"
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={startVoiceDirectorCommand}
                      disabled={voicePromptSceneId !== null}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-2 py-2 text-[10px] font-bold disabled:opacity-50 dark:border-slate-700"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      {voicePromptSceneId === "director-command"
                        ? "A ouvir o comando…"
                        : "Dar comando geral por voz"}
                    </button>
                  </div>
                </div>
                <div className="space-y-3">
                  <div>
                    <h3 className="text-sm font-black">Descreve cada imagem individualmente</h3>
                    <p className="text-[10px] text-slate-500">
                      Tu defines o conteúdo visual. O diretor decide a animação cinematográfica mais adequada.
                    </p>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {directorParts.map((part, index) => (
                      <article
                        key={part.id}
                        className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black">Imagem {index + 1}</h4>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {stamp(part.startTime)}–{stamp(part.endTime)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-[10px] font-semibold">
                            Início (s)
                            <input
                              type="number"
                              step="0.1"
                              value={part.startTime.toFixed(2)}
                              onChange={(event) => {
                                setDirectorParts((currentList) =>
                                  currentList.map((item, i) =>
                                    i === index
                                      ? { ...item, startTime: Number(event.target.value) }
                                      : item
                                  )
                                );
                                setDirectorPrepared(false);
                              }}
                              className="mt-1 w-full rounded border border-slate-200 bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                          </label>
                          <label className="text-[10px] font-semibold">
                            Fim (s)
                            <input
                              type="number"
                              step="0.1"
                              value={part.endTime.toFixed(2)}
                              onChange={(event) => {
                                setDirectorParts((currentList) =>
                                  currentList.map((item, i) =>
                                    i === index
                                      ? { ...item, endTime: Number(event.target.value) }
                                      : item
                                  )
                                );
                                setDirectorPrepared(false);
                              }}
                              className="mt-1 w-full rounded border border-slate-200 bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                          </label>
                        </div>
                        <textarea
                          rows={4}
                          value={part.description}
                          onChange={(event) => {
                            setDirectorParts((currentList) =>
                              currentList.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      description: event.target.value,
                                      imagePrompt: undefined,
                                    }
                                  : item
                              )
                            );
                            setDirectorPrepared(false);
                          }}
                          placeholder="Descreve personagens, cenário, ambiente, enquadramento, expressões e detalhes visuais…"
                          className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() => startVoiceDirectorDescription(index)}
                          disabled={voicePromptSceneId !== null}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-2 py-2 text-[10px] font-bold disabled:opacity-50 dark:border-slate-700"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          {voicePromptSceneId === `director-${index}`
                            ? "A ouvir… fale agora"
                            : "Descrever esta imagem por voz"}
                        </button>
                        {directorPrepared && (
                          <div className="space-y-2 rounded-lg bg-indigo-50 p-2 dark:bg-indigo-950/30">
                            <p className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                              Direção: {part.cameraMotion} · {part.cameraDirection} · intensidade{" "}
                              {Number(part.cameraIntensity || 0).toFixed(2)}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Efeito: {part.environmentEffect || "none"} ·{" "}
                              {part.reason || "Escolha baseada na composição e na narração."}
                            </p>
                            <label className="block text-[10px] font-bold">
                              Prompt visual preparado (podes ajustar)
                            </label>
                            <textarea
                              rows={3}
                              value={part.imagePrompt || ""}
                              onChange={(event) =>
                                setDirectorParts((currentList) =>
                                  currentList.map((item, i) =>
                                    i === index
                                      ? { ...item, imagePrompt: event.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 bg-white p-2 text-[10px] dark:border-slate-700 dark:bg-slate-950"
                            />
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => void prepareDirectedScene()}
                    disabled={
                      directorBusy ||
                      directorParts.length === 0 ||
                      directorParts.some((part) => !part.description.trim())
                    }
                    className="rounded-xl border border-indigo-300 px-3 py-2 text-xs font-bold text-indigo-700 disabled:opacity-40 dark:border-indigo-700 dark:text-indigo-300"
                  >
                    {directorBusy
                      ? "A preparar…"
                      : directorPrepared
                      ? "Atualizar plano do diretor"
                      : "Pedir ao diretor para preparar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void generateDirectedSceneParts()}
                    disabled={
                      directorBusy ||
                      !directorPrepared ||
                      directorParts.some((part) => !part.imagePrompt?.trim())
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40"
                  >
                    {directorBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Aprovar e gerar {directorParts.length} imagens
                  </button>
                </div>
              </section>
            </div>
          );
        })()}

      <ConfirmActionModal
        open={Boolean(projectPendingDeletion)}
        title="Eliminar este projeto?"
        description={projectPendingDeletion ? `O projeto “${projectPendingDeletion.title}”, incluindo o áudio original e as imagens associadas, será removido da tua biblioteca.` : ""}
        confirmLabel="Eliminar projeto"
        loading={Boolean(deletingProjectId)}
        onClose={() => !deletingProjectId && setProjectPendingDeletion(null)}
        onConfirm={() => projectPendingDeletion && void deletePersistentProject(projectPendingDeletion)}
      />
      <ConfirmActionModal
        open={confirmDeleteImagesOpen}
        title="Eliminar todas as imagens guardadas?"
        description="Esta ação remove as imagens associadas a todos os teus projetos de vídeo. Não afeta os artigos nem os ficheiros de áudio."
        confirmLabel="Eliminar imagens"
        loading={deletingSavedImages}
        onClose={() => !deletingSavedImages && setConfirmDeleteImagesOpen(false)}
        onConfirm={() => void deleteAllSavedImages()}
      />
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onTimeUpdate={(e) => {
            if (!playingRef.current) setCurrent(e.currentTarget.currentTime);
          }}
          onEnded={() => {
            playingRef.current = false;
            bgmRef.current?.pause();
            setPlaying(false);
          }}
          className="hidden"
        />
      )}
      {activeBgmUrl && <audio ref={bgmRef} src={activeBgmUrl} loop className="hidden" />}
    </section>
  );
}
