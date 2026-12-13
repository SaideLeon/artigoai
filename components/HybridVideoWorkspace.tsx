"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioLines, BrainCircuit, Check, Clipboard, Clock3, Download, FileArchive, FileAudio,
  Film, Image as ImageIcon, Loader2, Mic, Music, Pause, Play,
  RectangleHorizontal, RectangleVertical, RefreshCw, SlidersHorizontal, Sparkles, Square, Video, Volume2, X,
} from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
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

type Scene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "image";
  narration: string;
  visualGoal: string;
  kineticText: string;
  imagePrompt: string;
  cameraMotion?: "zoom" | "pan" | "tilt" | "tracking" | "diagonal" | "parallax" | "rack-focus" | "light-sweep";
  cameraDirection?: "left" | "right" | "up" | "down" | "diagonal";
  cameraIntensity?: number;
  environmentEffect?: "none" | "dust" | "fog" | "rain" | "snow" | "smoke";
  environmentIntensity?: number;
  imageUrl?: string;
  imageStatus?: "queued" | "generating" | "ready" | "error";
  transition: "cut" | "fade" | "wipe";
  reason: string;
};
type Transcription = { words?: WhiteboardWord[]; duration?: number; srtText?: string; provider?: string };
type PlanResponse = { scenes?: Scene[]; durationSeconds?: number; provider?: string; model?: string };
type ImageResponse = { url?: string; erro?: string; provedor?: string; modelo?: string };
type DirectedScenePart = { id: string; startTime: number; endTime: number; description: string; imagePrompt?: string; cameraMotion?: Scene["cameraMotion"]; cameraDirection?: Scene["cameraDirection"]; cameraIntensity?: number; environmentEffect?: Scene["environmentEffect"]; environmentIntensity?: number; reason?: string };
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

type VideoFormat = "vertical" | "horizontal";
type ImageStyleId = "cinematic" | "photorealistic" | "illustration" | "digital-art" | "watercolor" | "oil-painting" | "3d-render" | "anime" | "documentary";
const IMAGE_STYLES: Array<{ id: ImageStyleId; label: string; description: string; hint: string }> = [
{ id: "cinematic", label: "Cinematográfico", description: "fotografia cinematográfica realista, iluminação dramática natural, profundidade de campo, composição de filme e cores sofisticadas", hint: "Realista, dramático e envolvente" },
{ id: "photorealistic", label: "Fotorrealista", description: "fotorrealismo de alta definição, aparência de fotografia profissional, detalhes naturais, texturas autênticas e luz fisicamente plausível", hint: "Aparência de fotografia real" },
{ id: "illustration", label: "Ilustração editorial", description: "ilustração editorial digital refinada, formas expressivas, composição narrativa clara, acabamento artístico e paleta harmoniosa", hint: "Visual explicativo e editorial" },
{ id: "digital-art", label: "Arte digital", description: "arte digital conceptual detalhada, atmosfera visual expressiva, iluminação artística, cores ricas e acabamento contemporâneo", hint: "Criativo e conceptual" },
{ id: "watercolor", label: "Aquarela", description: "pintura em aquarela tradicional, pigmentos translúcidos, textura de papel, bordas suaves e pinceladas orgânicas", hint: "Suave, artesanal e poético" },
{ id: "oil-painting", label: "Pintura a óleo", description: "pintura clássica a óleo sobre tela, pinceladas visíveis, textura de tinta, luz pictórica e composição de belas-artes", hint: "Clássico e artístico" },
{ id: "3d-render", label: "3D realista", description: "renderização 3D de qualidade cinematográfica, materiais fisicamente realistas, iluminação global, volume e profundidade detalhados", hint: "Profundidade e acabamento 3D" },
{ id: "anime", label: "Anime", description: "ilustração anime japonesa de alta qualidade, personagens expressivos, cenários detalhados, line art limpo e cores bem trabalhadas", hint: "Animação japonesa" },
{ id: "documentary", label: "Documental", description: "fotografia documental espontânea, realismo observacional, luz ambiente, enquadramentos naturais e sensação de reportagem autêntica", hint: "Natural, jornalístico e sóbrio" },
];
function getImageStyle(id: ImageStyleId) { return IMAGE_STYLES.find(style => style.id === id) ?? IMAGE_STYLES[0]; }

function getVideoDimensions(format: VideoFormat) {
  return format === "horizontal"
    ? {
        W: 1920,
        H: 1080,
        imgW: 1344,
        imgH: 768,
        aspectLabel: "16:9",
        aspectClass: "aspect-video",
        promptDesc: "Fotografia cinematográfica horizontal widescreen 16:9",
      }
    : {
        W: 1080,
        H: 1920,
        imgW: 768,
        imgH: 1344,
        aspectLabel: "9:16",
        aspectClass: "aspect-[9/16]",
        promptDesc: "Fotografia cinematográfica vertical 9:16",
      };
}

const ENABLE_CAMERA_FX = true;
const TEXT_GLOW_INTENSITY = 0.3;
// Reduz o custo por frame dos efeitos ambientais para evitar quedas de frames
// durante o movimento contínuo da câmara, sobretudo em dispositivos móveis.
const DUST_COUNT = 48;
const DUST_MIN_COUNT = 24;
const FOG_OPACITY = 0.28;
const ZOOM_MAX_SCALE = 1.12;

type PreparedSceneImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

type DustParticle = {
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

type MistFxAssets = {
  layerA: HTMLCanvasElement;
  layerB: HTMLCanvasElement;
  dustSpriteSharp: HTMLCanvasElement;
  dustSpriteBlur: HTMLCanvasElement;
  shade: CanvasGradient;
};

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

function buildSceneDustParticles(sceneId: string, width: number, height: number): DustParticle[] {
  const count = Math.max(DUST_MIN_COUNT, DUST_COUNT);
  const rng = createSeededRng(hashSeed(sceneId));
  const particles: DustParticle[] = new Array(count);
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

function createMistTextureCanvas(
  width: number,
  height: number,
  seed: number,
  blobs: number
): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = width;
  off.height = height;
  const ctx = off.getContext("2d");
  if (!ctx) return off;
  const rng = createSeededRng(seed);
  for (let i = 0; i < blobs; i++) {
    const cx = rng() * width;
    const cy = height * (0.12 + rng() * 0.8);
    const r = 240 + rng() * 340;
    const peak = 0.34 + rng() * 0.34;
    for (let dx = -width; dx <= width; dx += width) {
      const grad = ctx.createRadialGradient(cx + dx, cy, 0, cx + dx, cy, r);
      grad.addColorStop(0, `rgba(235,244,255,${peak})`);
      grad.addColorStop(0.52, `rgba(220,235,255,${peak * 0.42})`);
      grad.addColorStop(1, "rgba(220,235,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(cx + dx - r, cy - r, r * 2, r * 2);
    }
  }
  return off;
}

function createDustSpriteCanvas(softBlur: boolean): HTMLCanvasElement {
  const size = softBlur ? 48 : 32;
  const half = size / 2;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  if (softBlur) {
    grad.addColorStop(0, "rgba(255,252,240,0.92)");
    grad.addColorStop(0.28, "rgba(255,250,235,0.52)");
    grad.addColorStop(0.65, "rgba(255,250,235,0.16)");
    grad.addColorStop(1, "rgba(255,250,235,0)");
  } else {
    grad.addColorStop(0, "rgba(255,252,240,1)");
    grad.addColorStop(0.45, "rgba(255,250,235,0.55)");
    grad.addColorStop(1, "rgba(255,250,235,0)");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return sprite;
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
  const animationRef = useRef<number | null>(null);
  const scenesRef = useRef<Scene[]>([]);
  const wordsRef = useRef<WhiteboardWord[]>([]);
  const subtitleChunksRef = useRef<ImageSubtitleChunk[]>([]);
  const durationRef = useRef(0);
  const playingRef = useRef(false);
  const mistAssetsRef = useRef<MistFxAssets | null>(null);
  const dustBySceneRef = useRef<Record<string, DustParticle[]>>({});
  const dustCountRef = useRef<number>(Math.max(DUST_MIN_COUNT, DUST_COUNT));

  const [idioma, setIdioma] = useState(idiomaPadrao);
  const [videoFormat, setVideoFormat] = useState<VideoFormat>("horizontal");
  const [imageStyle, setImageStyle] = useState<ImageStyleId>("cinematic");
  const videoFormatRef = useRef<VideoFormat>("horizontal");
  const canvasDims = getVideoDimensions(videoFormat);
  const [audio, setAudio] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [audioMime, setAudioMime] = useState("audio/mpeg");
  const [words, setWords] = useState<WhiteboardWord[]>([]);
  const [duration, setDuration] = useState(0);
  const [notes, setNotes] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [imageProgress, setImageProgress] = useState({ done: 0, total: 0 });
  const [imageQueueBusy, setImageQueueBusy] = useState(false);
  const [voicePromptSceneId, setVoicePromptSceneId] = useState<string | null>(null);
  const [directorSceneId, setDirectorSceneId] = useState<string | null>(null);
  const [directorCount, setDirectorCount] = useState(2);
  const [directorCommand, setDirectorCommand] = useState("");
  const [directorParts, setDirectorParts] = useState<DirectedScenePart[]>([]);
  const [directorBusy, setDirectorBusy] = useState(false);
  const [directorPrepared, setDirectorPrepared] = useState(false);
  const [visualTab, setVisualTab] = useState<"preview" | "library">("preview");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<"video" | "audio" | "captions" | "kinetic" | "images" | "themes">("video");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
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

  const activeBgmUrl =
    selectedTrack === -1
      ? customSoundtrack?.url || ""
      : selectedTrack > 0
      ? synthesizedBgmUrl
      : "";

  useEffect(() => { scenesRef.current = scenes; }, [scenes]);
  useEffect(() => {
    wordsRef.current = words;
    subtitleChunksRef.current = buildImageSubtitleChunks(words);
  }, [words]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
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
    const fadeIn = clamp(elapsed / .14, 0, 1);
    const scale = .82 + .18 * (1 - Math.pow(1 - elapsed, 3));
    const maxWidth = W - (W > H ? 240 : 120);
    let size = Math.min(300, Math.round(H * 0.24));
    ctx.save();
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    while (ctx.measureText(word).width > maxWidth && size > 64) {
      size -= 8;
      ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    }
    const palette = ["#A78BFA", "#22D3EE", "#F9A8D4"];
    const color = palette[activeIndex % palette.length];
    ctx.globalAlpha = fadeIn;
    ctx.translate(W / 2, H * .5);
    ctx.scale(scale, scale);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    ctx.lineJoin = "round";
    ctx.lineWidth = 12;
    ctx.strokeStyle = "rgba(0,0,0,.72)";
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

  const drawKinetic = useCallback((ctx: CanvasRenderingContext2D, time: number, _scene: Scene) => {
    const W = ctx.canvas.width || getVideoDimensions(videoFormatRef.current).W;
    const H = ctx.canvas.height || getVideoDimensions(videoFormatRef.current).H;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, W, H);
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

    const W = ctx.canvas.width || getVideoDimensions(videoFormatRef.current).W;
    const H = ctx.canvas.height || getVideoDimensions(videoFormatRef.current).H;
    const isHorizontal = W > H;
    const maxTextWidth = isHorizontal ? Math.min(1360, W - 260) : W - 150;
    let fontSize = isHorizontal ? 48 : 52;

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
    while (
      fontSize > 38 &&
      layout.lines.some(line => line.width > maxTextWidth)
    ) {
      fontSize -= 2;
      layout = layoutLines(fontSize);
    }

    const lineHeight = Math.round(fontSize * 1.28);
    const maxLineWidth = Math.max(...layout.lines.map(line => line.width));
    const padX = 32;
    const padY = 18;
    const boxW = Math.min(W - 88, maxLineWidth + padX * 2);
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

  const renderFrame = useCallback((time: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const list = scenesRef.current;
    if (!list.length) return;
    const t = clamp(time, 0, Math.max(0, durationRef.current));
    const index = activeSceneAt(t);
    const scene = list[index];
    if (!scene) return;

    if (scene.engine === "kinetic") {
      drawKinetic(ctx, t, scene);
    } else {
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
      if (source && sourceReady) {
        const W = canvas.width, H = canvas.height;
        const scale = Math.max(W / srcW, H / srcH);
        const baseW = srcW * scale, baseH = srcH * scale;
        // O relógio é sempre o tempo global do vídeo (sincronizado com o áudio).
        // Cada imagem converte esse instante global no seu progresso local, sem
        // arredondar segundos nem acumular incrementos dependentes da taxa de frames.
        const sceneEnd = index === list.length - 1 ? Math.max(scene.endTime, durationRef.current) : scene.endTime;
        const sceneDuration = Math.max(0.1, sceneEnd - scene.startTime);
        const progress = clamp((t - scene.startTime) / sceneDuration, 0, 1);
        if (ENABLE_CAMERA_FX) {
        const motion = scene.cameraMotion || "zoom";
        const direction = scene.cameraDirection || "right";
        const intensity = clamp(scene.cameraIntensity ?? 0.3, 0.15, 0.65);
        const eased = progress * progress * (3 - 2 * progress);
        const pulse = Math.sin(progress * Math.PI);
        let zoom = motion === "zoom" ? cameraZoom(progress, Math.min(ZOOM_MAX_SCALE, 1 + intensity * 0.4)) : 1 + intensity * 0.12;
        let offsetX = 0, offsetY = 0, rotation = 0;
        // Amplitude reforçada: os movimentos devem ser claramente visíveis,
        // mas continuam limitados para evitar cortar o sujeito da composição.
        const travelX = W * intensity * 0.28;
        const travelY = H * intensity * 0.24;
        if (motion === "pan" || motion === "tracking" || motion === "parallax") {
          offsetX = (eased - 0.5) * travelX * (direction === "left" ? -1 : 1);
        }
        if (motion === "tilt") offsetY = (eased - 0.5) * travelY * (direction === "up" ? -1 : 1);
        if (motion === "diagonal") {
          offsetX = (eased - 0.5) * travelX;
          offsetY = (eased - 0.5) * travelY;
        }
        if (motion === "parallax") offsetY += pulse * travelY * 0.72;
        if (motion === "tilt") rotation = pulse * intensity * 0.035;
        if (motion === "tracking") zoom += pulse * intensity * 0.08;
        if (motion === "rack-focus") ctx.filter = "blur(" + (pulse * (2.5 + intensity * 9)) + "px)";
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.translate(W / 2 + offsetX, H / 2 + offsetY);
        ctx.rotate(rotation);
        ctx.scale(zoom, zoom);
        ctx.drawImage(source, -baseW / 2, -baseH / 2, baseW, baseH);
        ctx.restore();
        ctx.filter = "none";
        if (motion === "light-sweep") {
          const sweepX = -W * 0.35 + progress * W * 1.7;
          const sweep = ctx.createLinearGradient(sweepX - W * 0.18, 0, sweepX + W * 0.18, H);
          sweep.addColorStop(0, "rgba(255,255,255,0)");
          sweep.addColorStop(0.5, "rgba(255,245,210," + (0.12 * intensity / 0.3) + ")");
          sweep.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = sweep;
          ctx.fillRect(0, 0, W, H);
        }

          const fxShade = mistAssetsRef.current?.shade;
          if (fxShade) {
            ctx.fillStyle = fxShade; ctx.fillRect(0, 0, W, H);
          } else {
            const shade = ctx.createLinearGradient(0, 0, 0, H);
            shade.addColorStop(0, "rgba(0,0,0,.12)");
            shade.addColorStop(1, "rgba(0,0,0,.30)");
            ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
          }

          try {
            if (!mistAssetsRef.current) {
              const shade = ctx.createLinearGradient(0, 0, 0, H);
              shade.addColorStop(0, "rgba(0,0,0,.06)");
              shade.addColorStop(1, "rgba(0,0,0,.18)");
              mistAssetsRef.current = {
                layerA: createMistTextureCanvas(W, H, 104729, 14),
                layerB: createMistTextureCanvas(W, H, 224737, 14),
                dustSpriteSharp: createDustSpriteCanvas(false),
                dustSpriteBlur: createDustSpriteCanvas(true),
                shade,
              };
            }
            const effect = scene.environmentEffect || "none";
            const strength = clamp(scene.environmentIntensity ?? 0, 0, 0.5);
            if (effect !== "none" && strength > 0.01) {
              const assets = mistAssetsRef.current;
              let particles = dustBySceneRef.current[scene.id];
              if (!particles) {
                particles = buildSceneDustParticles(scene.id, W, H);
                dustBySceneRef.current[scene.id] = particles;
              }
              const count = Math.min(particles.length, Math.max(8, Math.round(particles.length * strength / 0.3)));
              ctx.save();
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = "high";
              if (effect === "fog") {
                const alpha = Math.min(0.62, strength * 1.8);
                const x1 = ((t * 12) % W + W) % W;
                const x2 = ((-t * 8) % W + W) % W;
                ctx.globalAlpha = alpha;
                ctx.drawImage(assets.layerA, x1 - W, 0, W, H);
                ctx.drawImage(assets.layerA, x1, 0, W, H);
                ctx.globalAlpha = Math.min(0.48, alpha * 0.82);
                ctx.drawImage(assets.layerB, x2 - W, 0, W, H);
                ctx.drawImage(assets.layerB, x2, 0, W, H);
              } else {
                for (let i = 0; i < count; i++) {
                  const particle = particles[i];
                  const phase = ((t * (effect === "rain" ? 0.85 : effect === "snow" ? 0.12 : effect === "smoke" ? 0.045 : 0.22) + particle.y0 / H) % 1 + 1) % 1;
                  const x = (particle.x0 + Math.sin(t * particle.swayFreq + particle.swayPhase) * particle.swayAmp + W) % W;
                  const y = effect === "smoke"
                    ? H - phase * H * 0.72 - Math.sin(t * 0.7 + particle.swayPhase) * 24
                    : (particle.y0 + phase * H) % H;
                  ctx.globalAlpha = Math.min(0.88, particle.alpha * strength * (effect === "smoke" ? 5.5 : 3.2));
                  if (effect === "rain") {
                    ctx.strokeStyle = "rgba(205,225,255,.85)";
                    ctx.lineWidth = Math.max(1, particle.radius * 0.18);
                    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 24); ctx.stroke();
                  } else if (effect === "snow") {
                    ctx.fillStyle = "rgba(255,255,255,.92)";
                    ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, particle.radius * 0.45), 0, Math.PI * 2); ctx.fill();
                  } else if (effect === "smoke") {
                    ctx.fillStyle = "rgba(205,205,205,.62)";
                    ctx.beginPath(); ctx.arc(x, y, particle.radius * (4 + phase * 4), 0, Math.PI * 2); ctx.fill();
                  } else if (effect === "dust") {
                    const size = particle.radius * 2;
                    ctx.drawImage(particle.foreground ? assets.dustSpriteBlur : assets.dustSpriteSharp, x - particle.radius, y - particle.radius, size, size);
                  }
                }
              }
              ctx.restore();
            }
          } catch {
            // Efeitos ambientais são decorativos e não podem interromper a renderização.
          }
        } else {
          const zoom = 1.04 + progress * .10;
          const drift = Math.sin(progress * Math.PI) * 22;
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.translate(W / 2 + drift, H / 2);
          ctx.scale(zoom, zoom);
          ctx.drawImage(source, -baseW / 2, -baseH / 2, baseW, baseH);
          ctx.restore();
          const shade = ctx.createLinearGradient(0, 0, 0, H);
          shade.addColorStop(0, "rgba(0,0,0,.12)");
          shade.addColorStop(1, "rgba(0,0,0,.30)");
          ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
        }
      } else {
        ctx.fillStyle = "#08080B"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#A78BFA"; ctx.font = "bold 42px Arial"; ctx.textAlign = "center";
        ctx.fillText(scene.imageStatus === "error" ? "Imagem indisponível" : "A preparar imagem…", canvas.width / 2, canvas.height / 2);
      }
    }

    // Transições curtas e reais entre os dois renderizadores.
    const transitionDuration = Math.min(.42, Math.max(.18, (scene.endTime - scene.startTime) * .16));
    const local = t - scene.startTime;
    if (index > 0 && scene.transition !== "cut" && local >= 0 && local < transitionDuration) {
      const p = clamp(local / transitionDuration, 0, 1);
      if (scene.transition === "fade") {
        ctx.fillStyle = `rgba(0,0,0,${(1 - p) * .72})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, canvas.width * p, canvas.height);
        ctx.clip();
        const previous = list[index - 1];
        if (previous.engine === "kinetic") drawKinetic(ctx, Math.max(0, scene.startTime - .03), previous);
        else {
          const previousImage = preparedImageRefs.current[previous.id] || imageRefs.current[previous.id];
          const prevW = previousImage
            ? previousImage instanceof HTMLImageElement
              ? previousImage.naturalWidth
              : previousImage.width
            : 0;
          const prevH = previousImage
            ? previousImage instanceof HTMLImageElement
              ? previousImage.naturalHeight
              : previousImage.height
            : 0;
          const prevReady = Boolean(
            previousImage &&
              prevW > 0 &&
              prevH > 0 &&
              (!(previousImage instanceof HTMLImageElement) || previousImage.complete)
          );
          if (previousImage && prevReady) {
            const W = canvas.width, H = canvas.height;
            const prevScale = Math.max(W / prevW, H / prevH);
            const drawW = prevW * prevScale;
            const drawH = prevH * prevScale;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(previousImage, (W - drawW) / 2, (H - drawH) / 2, drawW, drawH);
          }
        }
        ctx.restore();
      }
    }
    if (scene.engine !== "kinetic") {
      drawImageSubtitle(ctx, t);
    }

    // Os motores são exclusivos por cena: no Whiteboard, o lápis e os desenhos
    // ocupam o ecrã sem a camada cinética. A tipografia colorida só aparece
    // nas cenas Kinetic, incluindo os segmentos de fundo preto.

  }, [activeSceneAt, drawImageSubtitle, drawKinetic]);

  const loadAudio = useCallback(async (
    file: File,
    suppliedSrt?: string,
    suppliedTiming?: {
      durationSeconds?: number;
      words?: Array<{ word: string; start: number; end: number }>;
    }
  ) => {
    setError("");
    setStatus("A preparar o áudio e as legendas…");
    setScenes([]);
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
    setAudioMime(mime);
    voiceAudioBufferRef.current = null;
    setHasVoiceBuffer(false);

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
        } finally {
          void ctx.close().catch(() => {});
        }
      }
    } catch {
      decodedBuffer = null;
      voiceAudioBufferRef.current = null;
      setHasVoiceBuffer(false);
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
      setStatus(
        `Áudio e sincronização recebidos: ${parsed.length} palavras. Duração integral: ${Math.max(realDuration, suppliedTiming?.durationSeconds || 0, lastWordEnd).toFixed(2)}s. SRT original preservado.`
      );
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
  }, [idioma]);

  async function onFile(file?: File, mode: "audio" | "zip" = "audio") {
    if (!file) return;
    try {
      if (mode === "zip") {
        const pkg = extractAudioAndSrtFromZip(new Uint8Array(await file.arrayBuffer()));
        const audioFile = new File([new Uint8Array(pkg.audioBytes)], pkg.audioFilename, {
          type: pkg.audioMime || inferAudioMimeType(pkg.audioFilename),
        });
        await loadAudio(audioFile, pkg.srtText || undefined);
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
      const videoId = videoIdRef.current || (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "video-" + Date.now());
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
    imageRefs.current = {};
    preparedImageRefs.current = {};
    setImageProgress({ done: 0, total: 0 });
    videoIdRef.current = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "video-" + Date.now();
    try { localStorage.setItem("hybrid-video:last-id", videoIdRef.current); } catch {}
    setStatus("A IA está a dividir a narração entre imagens necessárias e cenas de impacto tipográfico…");
    try {
      const activeDims = getVideoDimensions(videoFormat);
      const planResponse = await fetch("/api/hybrid/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ words, durationSeconds: duration, idioma, styleNotes: [notes, "ESTILO VISUAL OBRIGATÓRIO: " + getImageStyle(imageStyle).description + ". Mantenha este estilo consistente em todas as imagens do vídeo."].filter(Boolean).join("\n"), format: videoFormat }),
        signal: AbortSignal.timeout(45_000),
      });
      const planParsed = await parseApiJsonResponse<PlanResponse>(planResponse);
      if (!planParsed.ok || !planParsed.data?.scenes?.length) {
        throw new Error(planParsed.errorMessage || "Não foi possível criar a direção visual.");
      }
      const imageScenes = planParsed.data.scenes.filter(scene => scene.engine === "image");
      const imageIds = new Set(imageScenes.map(scene => scene.id));
      const plannedScenes = planParsed.data.scenes.map(scene =>
        imageIds.has(scene.id) ? { ...scene, imageStatus: "queued" as const } :
        scene.engine === "image" ? { ...scene, engine: "kinetic" as const } : scene
      );
      setScenes(plannedScenes);
      setImageProgress({ done: 0, total: imageScenes.length });
      setProvider([planParsed.data.provider, planParsed.data.model].filter(Boolean).join(" · "));

      if (imageScenes.length) {
        setStatus(`Direção pronta. A preparar ${imageScenes.length} imagens (até 3 em simultâneo)…`);
        let completed = 0;
        let cursor = 0;
        const workers = Array.from({ length: Math.min(3, imageScenes.length) }, async () => {
          while (cursor < imageScenes.length) {
            const scene = imageScenes[cursor++];
            setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, imageStatus: "generating" } : item));
            try {
              const response = await fetch("/api/hybrid/images", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  prompt: `${scene.imagePrompt || scene.visualGoal}. ${activeDims.promptDesc}, composição clara, sem texto, sem letras, sem logótipos. Estilo visual: ${getImageStyle(imageStyle).description}. ${notes}`,
                  plano: planoGeracao,
                  videoId: videoIdRef.current,
                  sceneId: scene.id,
                  startTime: scene.startTime,
                  endTime: scene.endTime,
                  format: videoFormat,
                }),
                signal: AbortSignal.timeout(90000),
              });
              const parsed = await parseApiJsonResponse<ImageResponse & { storagePath?: string }>(response);
              if (!parsed.ok || !parsed.data?.url) throw new Error(parsed.errorMessage || parsed.data?.erro || "Falha ao gerar imagem.");
              const imageSource = parsed.data.url;
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.src = imageSource;
              await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error("Não foi possível carregar a imagem gerada."));
              });
              if (isRenderedImageSolidBlack(img)) {
                throw new Error("A imagem devolvida está totalmente preta.");
              }
              imageRefs.current[scene.id] = img;
              const currentDims = getVideoDimensions(videoFormatRef.current);
              preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, currentDims.W, currentDims.H);
              if (!dustBySceneRef.current["global"]) {
                dustBySceneRef.current["global"] = buildSceneDustParticles("global", currentDims.W, currentDims.H);
              }
              setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, imageUrl: imageSource, imageStatus: "ready" } : item));
              requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
            } catch (imageError) {
              setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, engine: "kinetic", imageStatus: "error" } : item));
              setError(imageError instanceof Error ? imageError.message : "Falha ao gerar uma imagem.");
            } finally {
              completed++;
              setImageProgress({ done: completed, total: imageScenes.length });
            }
          }
        });
        await Promise.all(workers);
      }
      setCurrent(0);
      setStatus(`Preparação concluída: ${imageScenes.length} imagens solicitadas. A preparar o pacote de publicação do YouTube…`);
      void generateYoutubeAssets();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao criar o vídeo no Ohóna vídeo.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function generateOneSceneImage(scene: Scene) {
    const activeDims = getVideoDimensions(videoFormatRef.current);
    setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, engine: "image", imageStatus: "generating" } : item));
    try {
      const response = await fetch("/api/hybrid/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: `${scene.imagePrompt || scene.visualGoal}. Estilo visual: ${getImageStyle(imageStyle).description}. ${activeDims.promptDesc}, composição clara, sem texto, sem letras, sem logótipos. ${notes}`,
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
      if (!parsed.ok || !parsed.data?.url) throw new Error(parsed.errorMessage || parsed.data?.erro || "Falha ao gerar imagem.");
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
      if (!dustBySceneRef.current["global"]) dustBySceneRef.current["global"] = buildSceneDustParticles("global", activeDims.W, activeDims.H);
      setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, engine: "image", imageUrl: imageSource, imageStatus: "ready" } : item));
      requestAnimationFrame(() => renderFrame(audioRef.current?.currentTime ?? 0));
      return true;
    } catch (imageError) {
      setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, engine: "image", imageStatus: "error" } : item));
      setError(`Cena ${scene.id}: ${imageError instanceof Error ? imageError.message : "Falha ao gerar imagem."}`);
      return false;
    }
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
      const succeeded = await generateOneSceneImage(latestScene);
      setStatus(succeeded
        ? `Imagem da cena ${scene.id} regenerada e atualizada na biblioteca.`
        : `Não foi possível regenerar a imagem da cena ${scene.id}. Pode tentar novamente.`);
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
    setImageProgress({ done: scenes.filter(s => s.engine === "image" && s.imageStatus === "ready").length, total: scenes.filter(s => s.engine === "image").length });
    let succeeded = 0;
    let cursor = 0;
    let failed = 0;
    try {
      const workers = Array.from({ length: Math.min(3, pending.length) }, async () => {
        while (cursor < pending.length) {
          const scene = pending[cursor++];
          setStatus(`A retomar geração: ${Math.min(cursor, pending.length)}/${pending.length} — cena ${scene.id}. Até 3 imagens em simultâneo.`);
          if (await generateOneSceneImage(scene)) succeeded++;
          else failed++;
          setImageProgress({
            done: scenes.filter(s => s.engine === "image" && s.imageStatus === "ready").length + succeeded,
            total: scenes.filter(s => s.engine === "image").length,
          });
        }
      });
      await Promise.all(workers);
      setStatus(`Retoma concluída: ${succeeded} imagem(ns) gerada(s), ${failed} com falha. Nenhuma cena foi descartada; pode tentar novamente as falhadas.`);
    } finally {
      setImageQueueBusy(false);
    }
  }

  async function restoreSavedImages() {
    setError("");
    setStatus("A recuperar imagens guardadas no Supabase…");
    try {
      const savedVideoId = localStorage.getItem("hybrid-video:last-id");
      if (!savedVideoId) throw new Error("Ainda não existe uma biblioteca de vídeo guardada neste navegador.");
      const response = await fetch("/api/hybrid/images?videoId=" + encodeURIComponent(savedVideoId), { cache: "no-store" });
      const parsed = await parseApiJsonResponse<SavedHybridImagesResponse>(response);
      if (!parsed.ok || !parsed.data?.images?.length) throw new Error(parsed.errorMessage || "Não foram encontradas imagens guardadas para este vídeo.");
      const restored: Scene[] = parsed.data.images.map((item, index) => ({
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
        reason: "Imagem recuperada do Supabase Storage.",
      }));
      imageRefs.current = {};
      preparedImageRefs.current = {};
      setScenes(restored);
      setImageProgress({ done: restored.length, total: restored.length });
      setVisualTab("library");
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
          const currentDims = getVideoDimensions(videoFormatRef.current);
          preparedImageRefs.current[scene.id] = await prepareOptimizedSceneImage(img, currentDims.W, currentDims.H);
          if (!dustBySceneRef.current["global"]) {
            dustBySceneRef.current["global"] = buildSceneDustParticles("global", currentDims.W, currentDims.H);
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
    mistAssetsRef.current = null;
    dustBySceneRef.current = {};
    const dims = getVideoDimensions(videoFormat);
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
  }, [videoFormat, renderFrame]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    if (!scenes.length || playingRef.current) return;
    renderFrame(current);
  }, [scenes, current, renderFrame]);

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
          dustCountRef.current > DUST_MIN_COUNT
        ) {
          dustCountRef.current = Math.max(
            DUST_MIN_COUNT,
            Math.floor(dustCountRef.current * 0.75)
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
    const generated: Array<{ scene: Scene; img: HTMLImageElement; prepared: PreparedSceneImage }> = [];
    try {
      for (let index = 0; index < parts.length; index++) {
        const part = parts[index];
        const childId = `${original.id}-directed-${Date.now()}-${index + 1}`;
        const response = await fetch("/api/hybrid/images", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `${part.imagePrompt || part.description}. ${activeDims.promptDesc}, composição clara, sem texto, sem letras, sem logótipos. Estilo visual: ${getImageStyle(imageStyle).description}. ${notes}`,
            plano: planoGeracao, videoId: savedVideoId, sceneId: childId,
            startTime: part.startTime, endTime: part.endTime, format: videoFormatRef.current,
          }), signal: AbortSignal.timeout(90000),
        });
        const parsed = await parseApiJsonResponse<ImageResponse & { storagePath?: string }>(response);
        if (!parsed.ok || !parsed.data?.url) throw new Error(parsed.errorMessage || parsed.data?.erro || `Falha ao gerar a imagem ${index + 1}.`);
        const img = new Image(); img.crossOrigin = "anonymous"; img.src = parsed.data.url;
        await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error(`Não foi possível carregar a imagem ${index + 1}.`)); });
        if (isRenderedImageSolidBlack(img)) throw new Error(`A imagem ${index + 1} foi devolvida totalmente preta.`);
        const prepared = await prepareOptimizedSceneImage(img, activeDims.W, activeDims.H);
        const partWords = wordsRef.current.filter(word => word.ini < part.endTime && word.fim > part.startTime);
        generated.push({
          scene: {
            ...original, id: childId, startTime: part.startTime, endTime: part.endTime, engine: "image",
            narration: partWords.map(word => word.w).join(" ").trim() || (index === 0 ? original.narration : ""),
            visualGoal: part.description, kineticText: "", imagePrompt: part.imagePrompt || part.description,
            cameraMotion: part.cameraMotion || "pan", cameraDirection: part.cameraDirection || "right",
            cameraIntensity: part.cameraIntensity ?? 0.3, environmentEffect: part.environmentEffect || "none",
            environmentIntensity: part.environmentIntensity ?? 0, imageUrl: parsed.data.url, imageStatus: "ready",
            reason: part.reason || "Direção cinematográfica personalizada pelo Diretor Visual.",
          }, img, prepared,
        });
        setImageProgress({ done: index + 1, total: parts.length });
      }
      for (const item of generated) { imageRefs.current[item.scene.id] = item.img; preparedImageRefs.current[item.scene.id] = item.prepared; }
      if (!dustBySceneRef.current.global) dustBySceneRef.current.global = buildSceneDustParticles("global", activeDims.W, activeDims.H);
      setScenes(currentList => {
        const index = currentList.findIndex(item => item.id === original.id);
        if (index < 0) return currentList;
        const next = [...currentList]; next.splice(index, 1, ...generated.map(item => item.scene)); return next;
      });
      delete imageRefs.current[original.id]; delete preparedImageRefs.current[original.id];
      setDirectorSceneId(null); setDirectorPrepared(false);
      setStatus(`Concluído: a cena original foi substituída por ${generated.length} imagens. O restante vídeo foi preservado.`);
      requestAnimationFrame(() => renderFrame(original.startTime));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao gerar as imagens da cena selecionada.");
      setStatus("A cena original foi preservada; nenhuma substituição parcial foi aplicada.");
      for (const item of generated) { delete imageRefs.current[item.scene.id]; delete preparedImageRefs.current[item.scene.id]; }
    } finally { setDirectorBusy(false); }
  }

  function updateScene(index: number, patch: Partial<Scene>) {
    setScenes(currentList => currentList.map((scene, i) => i === index ? { ...scene, ...patch } : scene));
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
    try {
      audioElement.pause();
      bgmRef.current?.pause();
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

      const videoStream = canvas.captureStream(30);
      const audioStream = exportTargetAudio.captureStream!();
      const stream = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...audioStream.getAudioTracks(),
      ]);
      const mime = [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ].find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error("O navegador não oferece um formato de gravação compatível.");
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 7_000_000 });
      const chunks: BlobPart[] = [];
      const finished = new Promise<void>((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("Falha ao gravar a composição híbrida."));
      });
      recorder.start(400);
      await exportTargetAudio.play();
      setPlaying(true);
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("A exportação excedeu o tempo esperado.")), Math.max(90_000, (duration + 30) * 1000));
        exportTargetAudio.onended = () => { window.clearTimeout(timeout); resolve(); };
      });
      recorder.stop();
      await finished;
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


  const timelineWaveform = (() => { const buffer = voiceAudioBufferRef.current; if (!buffer || !buffer.length) return Array.from({ length: 72 }, (_, i) => 18 + ((i * 17) % 73)); const data = buffer.getChannelData(0); const step = Math.max(1, Math.floor(data.length / 72)); return Array.from({ length: 72 }, (_, i) => { let peak = 0; for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j++) peak = Math.max(peak, Math.abs(data[j])); return Math.max(8, Math.round(peak * 100)); }); })();

  return (
    <section className="ohona-workspace relative flex min-h-[calc(100dvh-118px)] flex-col gap-2 overflow-visible rounded-xl border border-[#263354] bg-[#0b1125] p-2 text-slate-100 shadow-xl sm:p-3">
      <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-lg border border-[#263354] bg-[#111a34] px-3 py-2">
        <div className="flex min-w-0 items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 text-white"><BrainCircuit className="h-5 w-5"/></span><div className="min-w-0"><h2 className="truncate text-sm font-extrabold text-white sm:text-base">Meu Projeto de Vídeo</h2><p className="text-[10px] text-emerald-400">● {audio ? "Projeto com narração carregada" : "Pronto para começar"}</p></div></div>
        <div className="flex items-center gap-1.5"><button type="button" onClick={()=>{setCurrent(0);renderFrame(0);}} title="Voltar ao início" className="rounded-lg border border-[#334265] p-2 text-slate-300 hover:bg-[#202d50]"><RefreshCw className="h-4 w-4"/></button><button type="button" onClick={()=>void togglePlayback()} className="hidden items-center gap-2 rounded-lg border border-[#334265] px-3 py-2 text-xs font-bold text-slate-100 hover:bg-[#202d50] sm:flex"><Play className="h-4 w-4"/> Pré-visualizar</button><button type="button" onClick={()=>void exportVideo()} disabled={!scenes.length || exporting || busy} className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2 text-xs font-extrabold text-white shadow-lg shadow-violet-950/30 disabled:opacity-40"><Download className="h-4 w-4"/><span className="hidden sm:inline">{exporting ? "A exportar…" : "Exportar vídeo"}</span><span className="sm:hidden">Exportar</span></button><button type="button" onClick={()=>setSettingsOpen(true)} aria-label="Abrir configurações" className="rounded-lg border border-[#334265] p-2 text-slate-200 hover:bg-[#202d50]"><SlidersHorizontal className="h-4 w-4"/></button></div>
      </header>
      <nav className="flex gap-1 overflow-x-auto rounded-lg border border-[#263354] bg-[#111a34] p-1" aria-label="Ferramentas do editor">{([{id:"video",label:"Vídeo",icon:Video},{id:"audio",label:"Áudio",icon:Music},{id:"captions",label:"Legendas",icon:Clipboard},{id:"kinetic",label:"Kinetic Text",icon:Sparkles},{id:"images",label:"Imagens",icon:ImageIcon},{id:"themes",label:"Temas",icon:BrainCircuit}] as const).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" onClick={()=>{setEditorTab(item.id);if(item.id!=="video")setSettingsOpen(true);if(item.id==="images")setVisualTab("library");if(item.id==="video")setVisualTab("preview");}} className={editorTab===item.id?"flex shrink-0 items-center gap-2 rounded-md bg-violet-600 px-3 py-2 text-xs font-bold text-white":"flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-[#202d50]"}><Icon className="h-4 w-4"/>{item.label}</button>})}</nav>

      {settingsOpen && <><button type="button" aria-label="Fechar configurações" onClick={() => setSettingsOpen(false)} className="fixed inset-0 z-[80] cursor-default bg-slate-950/45 backdrop-blur-[2px]" /><div className="fixed inset-y-0 right-0 z-[81] flex w-[min(390px,94vw)] flex-col border-l border-[#344366] bg-[#111a34] text-slate-100 shadow-2xl"><div className="flex items-center justify-between border-b border-[#344366] px-4 py-3"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-violet-500">Painel lateral</p><h3 className="text-sm font-extrabold">Configurações do vídeo</h3></div><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Fechar painel" className="rounded-lg p-2 text-slate-300 hover:bg-[#263354]"><X className="h-4 w-4"/></button></div><div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#0d152b] p-3 studio-scroll">
        <section className="rounded-xl border border-violet-500/30 bg-[#111a34] p-3">
          <div className="mb-2 flex items-center justify-between gap-2"><div><h4 className="text-xs font-extrabold text-white">Estilo das imagens</h4><p className="mt-0.5 text-[10px] text-slate-400">Escolha a aparência visual antes de gerar o vídeo.</p></div><span className="rounded-full bg-violet-500/15 px-2 py-1 text-[9px] font-bold text-violet-300">9 estilos</span></div>
          <div className="grid grid-cols-2 gap-1.5">
            {IMAGE_STYLES.map(style => <button key={style.id} type="button" aria-pressed={imageStyle === style.id} onClick={() => setImageStyle(style.id)} className={imageStyle === style.id ? "rounded-lg border border-violet-400 bg-violet-500/15 px-2.5 py-2 text-left ring-1 ring-violet-500/30" : "rounded-lg border border-[#344366] bg-[#0d152b] px-2.5 py-2 text-left hover:border-slate-500"}><span className="block text-[11px] font-bold text-slate-100">{style.label}{style.id === "cinematic" ? " · Padrão" : ""}</span><span className="mt-0.5 block text-[9px] leading-snug text-slate-400">{style.hint}</span></button>)}
          </div>
          <p className="mt-2 text-[10px] text-slate-400">Selecionado: <strong className="text-violet-300">{getImageStyle(imageStyle).label}</strong>. Aplicado a todas as cenas e às imagens geradas novamente.</p>
        </section>
        <div className="grid items-start gap-3">
        <div className="space-y-4 rounded-xl border border-[#344366] bg-[#111a34] p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300"><AudioLines className="h-4 w-4" /></span> Narração e sincronização</div><span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">01 · Fonte</span></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><FileAudio className="h-4 w-4" /> Enviar áudio<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f); }} /></label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><FileArchive className="h-4 w-4" /> Enviar ZIP<input type="file" accept=".zip,application/zip" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f,"zip"); }} /></label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[11px] text-slate-500">Idioma<select value={idioma} onChange={e=>setIdioma(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900">{IDIOMAS.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
            <div className="text-[11px] text-slate-500">
              <span>Formato do vídeo</span>
              <div className="mt-1 grid grid-cols-2 gap-1.5" role="group" aria-label="Formato do vídeo">
                <button
                  type="button"
                  aria-pressed={videoFormat === "vertical"}
                  onClick={() => setVideoFormat("vertical")}
                  className={
                    videoFormat === "vertical"
                      ? "flex items-center justify-center gap-1.5 rounded-lg border border-violet-500 bg-violet-50 px-2 py-2 text-xs font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-200"
                      : "flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  }
                >
                  <RectangleVertical className="h-3.5 w-3.5" />
                  <span>9:16 Vertical</span>
                </button>
                <button
                  type="button"
                  aria-pressed={videoFormat === "horizontal"}
                  onClick={() => setVideoFormat("horizontal")}
                  className={
                    videoFormat === "horizontal"
                      ? "flex items-center justify-center gap-1.5 rounded-lg border border-violet-500 bg-violet-50 px-2 py-2 text-xs font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-200"
                      : "flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  }
                >
                  <RectangleHorizontal className="h-3.5 w-3.5" />
                  <span>16:9 Horiz.</span>
                </button>
              </div>
            </div>
          </div>
          {audio && <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900"><b>{audio.name}</b><span className="ml-2 text-slate-500">{stamp(duration)} · {words.length} palavras</span></div>}
          <label className="block text-[11px] text-slate-500">Orientação visual<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} placeholder="Ex.: cinematográfico, cores fortes, ritmo moderado…" className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900" /></label>
          <button type="button" onClick={()=>void createVideo()} disabled={!words.length || busy || exporting} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-violet-900/15 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>} Gerar Ohóna vídeo</button>
        </div>

        <aside className="space-y-3 rounded-2xl border border-slate-200/70 bg-slate-100/70 p-3 sm:p-4 dark:border-slate-800 dark:bg-[#0d1422]">
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <Music className="h-4 w-4 text-violet-500" />
                <span>Trilha sonora</span>
              </div>
              {hasVoiceBuffer && (
                <label className="flex cursor-pointer items-center gap-1 text-[10px] font-medium text-slate-500">
                  <input
                    type="checkbox"
                    checked={previewWithVoice}
                    onChange={e => setPreviewWithVoice(e.target.checked)}
                    className="rounded border-slate-300 text-violet-600"
                  />
                  <span>Ouvir c/ voz</span>
                </label>
              )}
            </div>

            <div className="flex items-center gap-2">
              <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2.5 py-2 text-[11px] font-semibold hover:border-violet-400 dark:border-slate-700">
                <FileAudio className="h-3.5 w-3.5 text-violet-500" />
                <span className="truncate">{customSoundtrack ? customSoundtrack.name : "Enviar trilha própria (MP3/WAV)"}</span>
                <input
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm"
                  className="hidden"
                  onChange={e => {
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
                    aria-label={previewTrackId === -1 ? "Parar trilha própria" : "Ouvir trilha própria"}
                    className={
                      previewTrackId === -1
                        ? "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
                        : "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-violet-600 hover:text-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    }
                  >
                    {previewTrackId === -1 ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={clearCustomSoundtrack}
                    aria-label="Remover trilha própria"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 dark:border-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto pr-1 studio-scroll">
              {TRILHAS_CATALOG.map(track => {
                const isSelected = selectedTrack === track.id;
                const isPlayingPreview = previewTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    onClick={() => setSelectedTrack(track.id)}
                    className={
                      isSelected
                        ? "flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-violet-500 bg-violet-50/70 px-2.5 py-1.5 dark:border-violet-500 dark:bg-violet-950/40"
                        : "flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50"
                    }
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[11px] font-bold">
                          {track.id === 0 ? "0" : `#${track.id}`} {track.nome}
                        </span>
                        <span className="shrink-0 rounded bg-slate-200/70 px-1 py-0.5 text-[9px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {track.mood}
                        </span>
                      </div>
                    </div>
                    {track.id > 0 && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          void handleToggleTrackPreview(track.id);
                        }}
                        aria-label={isPlayingPreview ? `Parar prévia de ${track.nome}` : `Ouvir prévia de ${track.nome}`}
                        className={
                          isPlayingPreview
                            ? "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
                            : "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-violet-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }
                      >
                        {isPlayingPreview ? <Square className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 fill-current" />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedTrack !== 0 && (
              <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span className="flex items-center gap-1 font-semibold">
                    <Volume2 className="h-3 w-3" /> Volume da trilha: {Math.round(soundtrackVolume * 100)}%
                  </span>
                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      checked={duckOnVoice}
                      onChange={e => setDuckOnVoice(e.target.checked)}
                      className="rounded border-slate-300 text-violet-600"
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
                  onChange={e => setSoundtrackVolume(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-violet-200 bg-white p-2.5 dark:border-violet-900 dark:bg-slate-950"><b className="text-[11px] text-violet-700 dark:text-violet-300">Kinetic Typography</b><p className="mt-0.5 text-[10px] text-slate-500">Palavras no centro e frases de impacto.</p></div>
            <div className="rounded-xl border border-sky-200/80 bg-white p-3 dark:border-sky-900 dark:bg-[#111827]"><b className="text-[11px] text-sky-700 dark:text-sky-300">AI Image Engine</b><p className="mt-0.5 text-[10px] text-slate-500">Cenas cinematográficas com legendas em baixo.</p></div>
          </div>
        </aside>
      </div></div></div></>}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#111827]"><span className="font-semibold text-slate-600 dark:text-slate-300">{audio ? audio.name : "Adicione uma narração para começar"} {audio ? `· ${stamp(duration)} · ${words.length} palavras` : ""}</span><button type="button" onClick={() => void restoreSavedImages()} disabled={busy || exporting} className="rounded-lg border border-violet-300 px-2.5 py-1.5 text-[11px] font-bold text-violet-700 disabled:opacity-40 dark:border-violet-800 dark:text-violet-300">Recuperar imagens</button></div>

      <button type="button" onClick={() => void restoreSavedImages()} disabled={busy || exporting} className="rounded-lg border border-violet-300 px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-40 dark:border-violet-800 dark:text-violet-300 dark:hover:bg-violet-950">Recuperar imagens guardadas</button>
      {status && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{status}{provider ? ` · Direção IA: ${provider}` : ""}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {directorSceneId && (() => {
        const original = scenes.find(scene => scene.id === directorSceneId);
        if (!original) return null;
        const sceneWords = words.filter(word => word.ini < original.endTime && word.fim > original.startTime);
        return (
          <div className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 p-3 backdrop-blur-sm">
            <section role="dialog" aria-modal="true" aria-label="Diretor de cenas interativo" className="mx-auto my-4 max-w-4xl space-y-4 rounded-2xl border border-violet-300/30 bg-white p-4 shadow-2xl dark:bg-slate-950 sm:p-6">
              <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-widest text-violet-600">Diretor Visual interativo</p><h2 className="mt-1 text-lg font-black">Reimaginar esta cena</h2><p className="mt-1 text-xs text-slate-500">A direção automática original já foi concluída. Esta ferramenta altera apenas o intervalo selecionado.</p></div><button type="button" onClick={() => !directorBusy && setDirectorSceneId(null)} disabled={directorBusy} className="rounded-lg border p-2 disabled:opacity-40" aria-label="Fechar"><X className="h-4 w-4"/></button></div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900"><p className="text-xs font-bold">Cena original · {stamp(original.startTime)}–{stamp(original.endTime)}</p><p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{original.narration}</p><p className="mt-2 text-[10px] font-semibold text-violet-600">Palavras sincronizadas com o áudio</p><div className="mt-2 max-h-36 overflow-y-auto rounded-lg border bg-white p-2 dark:border-slate-700 dark:bg-slate-950"><div className="flex flex-wrap gap-1">{sceneWords.map((word,index)=><span key={index} className="rounded bg-violet-100 px-1.5 py-1 text-[10px] text-violet-800 dark:bg-violet-950 dark:text-violet-200"><span className="opacity-60">{stamp(word.ini)}</span> {word.w}</span>)}</div></div></div>
                <div className="space-y-2 rounded-xl border p-3 dark:border-slate-800"><label className="block text-xs font-bold">Quantas imagens quer nesta cena?</label><input type="number" min="1" step="1" value={directorCount} onChange={event => resizeDirectorParts(Number(event.target.value))} className="w-full rounded-lg border bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"/><p className="text-[10px] text-slate-500">Quantidade dinâmica, sem limite artificial. A duração da cena será distribuída entre todas as imagens.</p><label className="block pt-2 text-xs font-bold">Comando geral ao diretor (opcional)</label><textarea rows={2} value={directorCommand} onChange={event => {setDirectorCommand(event.target.value);setDirectorPrepared(false);}} placeholder="Ex.: dividir em quatro imagens e manter a mesma personagem e continuidade visual…" className="w-full rounded-lg border bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"/><button type="button" onClick={startVoiceDirectorCommand} disabled={voicePromptSceneId!==null} className="flex w-full items-center justify-center gap-2 rounded-lg border px-2 py-2 text-[10px] font-bold disabled:opacity-50 dark:border-slate-700"><Mic className="h-3.5 w-3.5"/>{voicePromptSceneId==="director-command"?"A ouvir o comando…":"Dar comando geral por voz"}</button><p className="text-[10px] text-slate-500">O diretor preserva a narração e escolhe os movimentos de câmara e efeitos de cada imagem.</p></div>
              </div>
              <div className="space-y-3"><div><h3 className="text-sm font-black">Descreve cada imagem individualmente</h3><p className="text-[10px] text-slate-500">Tu defines o conteúdo visual. O diretor decide a animação cinematográfica mais adequada.</p></div>
                <div className="grid gap-3 md:grid-cols-2">{directorParts.map((part,index)=><article key={part.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center justify-between"><h4 className="text-xs font-black">Imagem {index+1}</h4><span className="text-[10px] font-mono text-slate-500">{stamp(part.startTime)}–{stamp(part.endTime)}</span></div><div className="grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold">Início (s)<input type="number" step="0.1" value={part.startTime.toFixed(2)} onChange={event=>{setDirectorParts(current=>current.map((item,i)=>i===index?{...item,startTime:Number(event.target.value)}:item));setDirectorPrepared(false);}} className="mt-1 w-full rounded border bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"/></label><label className="text-[10px] font-semibold">Fim (s)<input type="number" step="0.1" value={part.endTime.toFixed(2)} onChange={event=>{setDirectorParts(current=>current.map((item,i)=>i===index?{...item,endTime:Number(event.target.value)}:item));setDirectorPrepared(false);}} className="mt-1 w-full rounded border bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"/></label></div>
                  <textarea rows={4} value={part.description} onChange={event=>{setDirectorParts(current=>current.map((item,i)=>i===index?{...item,description:event.target.value,imagePrompt:undefined}:item));setDirectorPrepared(false);}} placeholder="Descreve personagens, cenário, ambiente, enquadramento, expressões e detalhes visuais…" className="w-full rounded-lg border bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"/>
                  <button type="button" onClick={()=>startVoiceDirectorDescription(index)} disabled={voicePromptSceneId!==null} className="flex w-full items-center justify-center gap-2 rounded-lg border px-2 py-2 text-[10px] font-bold disabled:opacity-50 dark:border-slate-700"><Mic className="h-3.5 w-3.5"/>{voicePromptSceneId===`director-${index}`?"A ouvir… fale agora":"Descrever esta imagem por voz"}</button>
                  {directorPrepared && <div className="space-y-2 rounded-lg bg-violet-50 p-2 dark:bg-violet-950/30"><p className="text-[10px] font-bold text-violet-700 dark:text-violet-300">Direção cinematográfica escolhida: {part.cameraMotion} · {part.cameraDirection} · intensidade {Number(part.cameraIntensity||0).toFixed(2)}</p><p className="text-[10px] text-slate-500">Efeito: {part.environmentEffect||"none"} · {part.reason||"Escolha baseada na composição e na narração."}</p><label className="block text-[10px] font-bold">Prompt visual preparado (podes ajustar)</label><textarea rows={3} value={part.imagePrompt||""} onChange={event=>setDirectorParts(current=>current.map((item,i)=>i===index?{...item,imagePrompt:event.target.value}:item))} className="w-full rounded border bg-white p-2 text-[10px] dark:border-slate-700 dark:bg-slate-900"/></div>}
                </article>)}</div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t pt-3 dark:border-slate-800"><button type="button" onClick={()=>void prepareDirectedScene()} disabled={directorBusy||directorParts.length===0||directorParts.some(part=>!part.description.trim())} className="rounded-lg border border-violet-300 px-3 py-2 text-xs font-bold text-violet-700 disabled:opacity-40 dark:text-violet-300">{directorBusy?"A preparar…":directorPrepared?"Atualizar plano do diretor":"Pedir ao diretor para preparar"}</button><button type="button" onClick={()=>void generateDirectedSceneParts()} disabled={directorBusy||!directorPrepared||directorParts.some(part=>!part.imagePrompt?.trim())} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40">{directorBusy?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>}Aprovar e gerar {directorParts.length} imagens</button></div>
            </section>
          </div>
        );
      })()}

      {scenes.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist" aria-label="Painéis visuais">
            <button type="button" role="tab" aria-selected={visualTab === "preview"} onClick={() => setVisualTab("preview")} className={visualTab === "preview" ? "rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white" : "rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300"}>Pré-visualização do vídeo</button>
            <button type="button" role="tab" aria-selected={visualTab === "library"} onClick={() => setVisualTab("library")} className={visualTab === "library" ? "flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white" : "flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300"}><ImageIcon className="h-4 w-4"/> Biblioteca de imagens ({scenes.filter(scene => scene.imagePrompt).length})</button>
          </div>
          {visualTab === "library" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-900">
                <div><b>Verificação dos recursos visuais</b><p className="mt-1 text-slate-500">Confirma se a API devolveu uma imagem e se o navegador conseguiu carregá-la para a composição.</p></div>
                <span className="rounded-full bg-violet-100 px-3 py-1 font-bold text-violet-800 dark:bg-violet-950 dark:text-violet-200">{imageProgress.done}/{imageProgress.total} processadas</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {scenes.filter(scene => scene.imagePrompt || scene.imageStatus).map((scene, index) => (
                  <article key={scene.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                    <div className={`relative ${canvasDims.aspectClass} bg-slate-950`}>
                      {scene.imageUrl ? <img src={scene.imageUrl} alt={"Imagem da cena " + (index + 1)} className="h-full w-full object-cover" /> : (
                        <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-slate-400">
                          {scene.imageStatus === "generating" ? <Loader2 className="h-6 w-6 animate-spin"/> : <ImageIcon className="h-7 w-7"/>}
                          <span>{scene.imageStatus === "error" ? "Falha na geração/carregamento" : scene.imageStatus === "generating" ? "A gerar imagem…" : "Aguardando na fila"}</span>
                        </div>
                      )}
                      <span className={"absolute left-2 top-2 rounded-full px-2 py-1 text-[9px] font-black uppercase " + (scene.imageStatus === "ready" ? "bg-emerald-500 text-white" : scene.imageStatus === "error" ? "bg-red-600 text-white" : "bg-amber-400 text-black")}>{scene.imageStatus === "ready" ? "Imagem carregada" : scene.imageStatus === "error" ? "Erro" : scene.imageStatus === "generating" ? "Gerando" : "Na fila"}</span>
                    </div>
                    <div className="space-y-1 p-2">
                      <p className="text-[10px] font-bold">Cena {index + 1} · {stamp(scene.startTime)}–{stamp(scene.endTime)}</p>
                      <p className="line-clamp-3 text-[10px] text-slate-500">{scene.imagePrompt || scene.visualGoal}</p>
                      <div className="flex flex-wrap gap-1 pt-1">
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300">{scene.cameraMotion || "zoom"}</span>
                        {(scene.environmentEffect && scene.environmentEffect !== "none") && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:bg-amber-950 dark:text-amber-300">{scene.environmentEffect}</span>}
                      </div>
                      {scene.imageStatus === "error" && <p className="text-[10px] font-semibold text-red-500">Verifique a resposta da API ou o carregamento da imagem.</p>}
                      <label className="mt-2 block text-[10px] font-semibold text-slate-600 dark:text-slate-300">Como quer esta imagem?
                        <textarea
                          value={scene.imagePrompt || ""}
                          onChange={event => setScenes(currentList => currentList.map(item => item.id === scene.id ? { ...item, imagePrompt: event.target.value } : item))}
                          rows={3}
                          placeholder="Descreva o que pretende alterar ou como a imagem deve ser…"
                          className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-white p-2 text-[11px] font-normal text-slate-800 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => startVoiceImagePrompt(scene.id)}
                        disabled={voicePromptSceneId !== null}
                        className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-2 py-2 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                      >
                        <Mic className="h-3.5 w-3.5" />
                        {voicePromptSceneId === scene.id ? "A ouvir… fale agora" : "Descrever por voz"}
                      </button>
                      <button type="button" onClick={() => openSceneDirector(scene)} disabled={busy || exporting || imageQueueBusy || scene.imageStatus === "generating"} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-2 py-2 text-[10px] font-bold text-fuchsia-700 hover:bg-fuchsia-100 disabled:opacity-50 dark:border-fuchsia-900 dark:bg-fuchsia-950/40 dark:text-fuchsia-300"><Sparkles className="h-3.5 w-3.5"/> Dividir / reimaginar com o diretor</button>
                      <button
                        type="button"
                        onClick={() => void regenerateSceneImage(scene)}
                        disabled={imageQueueBusy || busy || exporting || scene.imageStatus === "generating"}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-2 py-2 text-[10px] font-bold text-violet-700 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300 dark:hover:bg-violet-900"
                        title={scene.imageUrl ? "Gerar uma nova versão e substituir a imagem atual" : "Tentar gerar esta imagem novamente"}
                      >
                        {scene.imageStatus === "generating" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        {scene.imageStatus === "generating" ? "A gerar…" : scene.imageUrl ? "Gerar novamente" : "Tentar novamente"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {!scenes.some(scene => scene.imagePrompt || scene.imageStatus) && <p className="rounded-xl border border-dashed p-6 text-center text-xs text-slate-500">O Diretor Visual não selecionou cenas que precisem de imagens. Este vídeo utiliza tipografia de impacto.</p>}
            </div>
          ) : (
        <div className="grid items-start gap-3">
          <div className="space-y-2">
            <div className="overflow-hidden rounded-xl border border-[#31456e] bg-black p-1 shadow-2xl shadow-black/30">
              <canvas ref={canvasRef} width={canvasDims.W} height={canvasDims.H} className="mx-auto h-auto max-h-[48dvh] w-auto max-w-full" />
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#263354] bg-[#111a34] p-2.5">
              <button type="button" onClick={()=>void togglePlayback()} className="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white dark:bg-white dark:text-black">{playing?<Pause className="h-4 w-4"/>:<Play className="h-4 w-4"/>}{playing?"Pausar":"Pré-visualizar"}</button>
              <span className="font-mono text-[11px] text-slate-500">{stamp(current)} / {stamp(duration)}</span>
              <input aria-label="Posição do vídeo" type="range" min="0" max={Math.max(.1,duration)} step=".05" value={current} onChange={e=>{const t=Number(e.target.value);if(audioRef.current)audioRef.current.currentTime=t;if(bgmRef.current&&Number.isFinite(bgmRef.current.duration)&&bgmRef.current.duration>0)bgmRef.current.currentTime=t%bgmRef.current.duration;setCurrent(t);renderFrame(t);}} className="min-w-[120px] flex-1"/>
              <button type="button" onClick={()=>void exportVideo()} disabled={exporting || busy} className="flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40">{exporting?<Loader2 className="h-4 w-4 animate-spin"/>:<Video className="h-4 w-4"/>}{exporting?"A exportar…":"Exportar vídeo"}</button>
            </div>
            {videoUrl && <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"><div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200"><Film className="h-4 w-4"/> Vídeo final pronto</div><video controls playsInline src={videoUrl} className="max-h-[420px] w-full rounded-lg bg-black"/><a href={videoUrl} download={`ohona-video.${videoMime.includes("mp4")?"mp4":"webm"}`} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white"><Download className="h-4 w-4"/> Descarregar vídeo final</a></div>}{(youtubeMetadata || youtubeAssetsBusy) && <section className="space-y-3 rounded-xl border border-violet-200 bg-violet-50 p-3 dark:border-violet-900 dark:bg-violet-950/20">
              <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black">Pacote de publicação para YouTube</h3>{youtubeAssetsBusy && <span className="text-[10px] font-bold text-violet-600">A preparar…</span>}</div>
              {youtubeMetadata && <>
                <div className="space-y-1"><div className="flex items-center justify-between gap-2"><label className="text-xs font-bold">Título</label><button type="button" onClick={() => void copyYoutubeText("title",youtubeMetadata.title)} className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-700"><Clipboard className="h-3 w-3"/>{youtubeCopied==="title"?"Copiado":"Copiar"}</button></div><textarea readOnly value={youtubeMetadata.title} rows={2} className="w-full rounded-lg border bg-white p-2 text-xs dark:bg-slate-950"/></div>
                <div className="space-y-1"><div className="flex items-center justify-between gap-2"><label className="text-xs font-bold">Descrição</label><button type="button" onClick={() => void copyYoutubeText("description",youtubeMetadata.description)} className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-700"><Clipboard className="h-3 w-3"/>{youtubeCopied==="description"?"Copiado":"Copiar"}</button></div><textarea readOnly value={youtubeMetadata.description} rows={6} className="w-full rounded-lg border bg-white p-2 text-xs dark:bg-slate-950"/></div>
                <div className="space-y-1"><div className="flex items-center justify-between gap-2"><label className="text-xs font-bold">Tags</label><button type="button" onClick={() => void copyYoutubeText("tags",youtubeMetadata.tags.join(", "))} className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-700"><Clipboard className="h-3 w-3"/>{youtubeCopied==="tags"?"Copiado":"Copiar todas"}</button></div><textarea readOnly value={youtubeMetadata.tags.join(", ")} rows={3} className="w-full rounded-lg border bg-white p-2 text-xs dark:bg-slate-950"/></div>
              </>}
              {youtubeThumbnail && <div className="space-y-2"><p className="text-xs font-bold">Thumbnail 16:9</p><img src={youtubeThumbnail} alt="Thumbnail gerada para o YouTube" className="w-full rounded-lg border"/><a href={youtubeThumbnail} target="_blank" rel="noreferrer" className="inline-flex rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white">Abrir thumbnail</a></div>}
              <button type="button" onClick={() => void generateYoutubeAssets()} disabled={youtubeAssetsBusy || busy} className="inline-flex items-center gap-2 rounded-lg border border-violet-300 px-3 py-2 text-xs font-bold text-violet-700 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${youtubeAssetsBusy?"animate-spin":""}`}/>{youtubeAssetsBusy?"A gerar…":"Gerar novamente título, descrição, tags e thumbnail"}</button>
            </section>}
          </div>
          <section className="overflow-hidden rounded-xl border border-[#29395d] bg-[#101a34] p-2.5">
            <div className="mb-2 flex items-center justify-between text-[10px] font-semibold text-slate-400"><span>Linha do tempo</span><span>{stamp(duration)} · {scenes.length} cenas</span></div>
            <div className="mb-1 flex justify-between pl-24 pr-2 text-[9px] text-slate-500"><span>0s</span><span>{stamp(duration/3)}</span><span>{stamp(duration*2/3)}</span><span>{stamp(duration)}</span></div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2"><span className="w-20 shrink-0 text-[10px] text-slate-300"><ImageIcon className="mr-1 inline h-3.5 w-3.5"/>Imagens</span><div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-md bg-[#0a1124] p-1">{scenes.map((scene,index)=><div key={scene.id} title={scene.narration} className="h-10 min-w-[72px] flex-1 overflow-hidden rounded border border-blue-400/40 bg-[#26395f]">{scene.imageUrl?<img src={scene.imageUrl} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full items-center justify-center text-[9px] text-slate-400">{scene.engine==="kinetic"?"Texto":"Cena "+(index+1)}</div>}</div>)}</div></div>
              <div className="flex items-center gap-2"><span className="w-20 shrink-0 text-[10px] text-slate-300"><AudioLines className="mr-1 inline h-3.5 w-3.5"/>Áudio</span><div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden rounded-md border border-blue-400/30 bg-blue-950/60 px-2">{timelineWaveform.map((height,i)=><i key={i} className="min-w-[2px] flex-1 rounded-full bg-sky-400/80" style={{height:height+"%"}}/>)}</div></div>
              <div className="flex items-center gap-2"><span className="w-20 shrink-0 text-[10px] text-slate-300"><Clipboard className="mr-1 inline h-3.5 w-3.5"/>Legendas</span><div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">{words.slice(0,8).map((word,index)=><span key={index} className="shrink-0 rounded bg-violet-700/80 px-2 py-1 text-[9px] font-semibold text-white">{word.w}</span>)}</div></div>
            </div>
          </section>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-extrabold">Storyboard</h3><span className="rounded-full bg-violet-100 px-2.5 py-1 text-[10px] font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-200">{scenes.length} cenas</span></div>
            {imageProgress.total > 0 && <p className="text-[10px] text-slate-500">Imagens prontas: {scenes.filter(s => s.engine === "image" && s.imageStatus === "ready").length}/{scenes.filter(s => s.engine === "image").length}</p>}
            {scenes.some(s => s.engine === "image" && (!s.imageUrl || s.imageStatus === "error" || s.imageStatus === "queued" || s.imageStatus === "generating")) && <button type="button" onClick={() => void continueImageGeneration()} disabled={imageQueueBusy || busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${imageQueueBusy ? "animate-spin" : ""}`}/>{imageQueueBusy ? "A continuar geração…" : "Continuar todas as imagens pendentes"}</button>}
            {scenes.map((scene,index)=><article key={scene.id} className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-1 text-[10px] text-slate-500"><Clock3 className="h-3 w-3"/>{stamp(scene.startTime)}–{stamp(scene.endTime)}</span><select aria-label={`Motor da cena ${index+1}`} value={scene.engine} onChange={e=>updateScene(index,{engine:e.target.value as Scene["engine"]})} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold dark:border-slate-700 dark:bg-slate-900"><option value="kinetic">Impacto tipográfico</option><option value="image">Imagem dinâmica</option></select></div>
              <p className="mt-2 text-xs font-semibold">{scene.narration}</p><p className="mt-1 text-[10px] text-slate-500">{scene.visualGoal}</p><p className="mt-1 text-[10px] text-slate-400">{scene.engine === "image" ? (scene.imageStatus === "ready" ? "Imagem pronta" : scene.imageStatus === "error" ? "Falha na imagem" : scene.imageStatus === "generating" ? "A gerar imagem…" : "Na fila") : "Fundo preto + tipografia"}</p>
              {scene.engine === "image" && scene.imageStatus !== "ready" && <button type="button" onClick={() => void continueImageGeneration(scene.id)} disabled={imageQueueBusy || busy} className="mt-2 inline-flex items-center gap-1 rounded-md border border-violet-300 px-2 py-1 text-[10px] font-bold text-violet-700 disabled:opacity-50 dark:border-violet-800 dark:text-violet-300"><RefreshCw className="h-3 w-3"/> {scene.imageStatus === "error" ? "Tentar esta imagem novamente" : "Gerar esta imagem"}</button>}
            </article>)}
          </div>
        </div>
          )}
        </div>
      )}

      {audioUrl && <audio ref={audioRef} src={audioUrl} onTimeUpdate={e=>{ if (!playingRef.current) setCurrent(e.currentTarget.currentTime); }} onEnded={()=>{ playingRef.current = false; bgmRef.current?.pause(); setPlaying(false); }} className="hidden"/>}
      {activeBgmUrl && <audio ref={bgmRef} src={activeBgmUrl} loop className="hidden"/>}
      <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-3 py-2.5 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-[#111827]"><Film className="h-3.5 w-3.5 text-violet-500"/> Saída sincronizada no Ohóna vídeo: vídeo único com áudio original{activeBgmUrl ? " + trilha sonora" : ""} e alternância entre imagens dinâmicas e tipografia de impacto.</div>
    </section>
  );
}
