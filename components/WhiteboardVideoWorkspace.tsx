"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileAudio,
  FileText,
  Film,
  Loader2,
  Mic,
  Music,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { GEMINI_TTS_VOICES, type GeminiTtsVoiceName } from "@/lib/admin-scripts-shared";
import { parseApiJsonResponse } from "@/lib/http-json";
import { IDIOMAS, type PlanoGeracao } from "@/lib/types";
import {
  startSoundtrackPreview,
  type SoundtrackPreviewController,
} from "@/lib/whiteboard/audio-preview";
import {
  DEFAULT_WHITEBOARD_TRACK,
  TRANSITION_LABELS,
  TRILHAS_CATALOG,
  type WhiteboardTransition,
} from "@/lib/whiteboard/catalog";
import {
  buildWhiteboardPlayerHtml,
  bytesToBase64,
} from "@/lib/whiteboard/engine";
import {
  compileWhiteboardScenesToJs,
  type WhiteboardScenePlan,
} from "@/lib/whiteboard/scenes";
import {
  extractAudioAndSrtFromZip,
  findSpeechPauses,
  getWavDurationSeconds,
  inferAudioMimeType,
  parseSrtToWords,
  WHITEBOARD_AUDIO_EXTENSIONS,
  wordsToSrt,
  type WhiteboardWord,
} from "@/lib/whiteboard/srt";
import { audioBufferToCompactWavBytes } from "@/lib/whiteboard/trilhas-synth";

type InputSourceMode = "zip" | "audio" | "mic" | "text";

export type ExternalWhiteboardPackage = {
  id: string;
  bytes: Uint8Array;
  filename: string;
  mime: string;
  srtContent: string;
  srtName: string;
  topicHint?: string;
};

type WhiteboardVideoWorkspaceProps = {
  planoGeracao: PlanoGeracao;
  idiomaPadrao?: string;
  currentArticleTitle?: string;
  currentArticleExcerpt?: string;
  onQuotaSync?: (snapshot: unknown) => void;
  onOpenUpgrade?: () => void;
  onNotify?: (titulo: string, detalhe: string) => void;
  pendingExternalPackage?: ExternalWhiteboardPackage | null;
  onConsumeExternalPackage?: (id: string) => void;
};

type TranscribeResponse = {
  text?: string;
  words?: WhiteboardWord[];
  srtText?: string;
  duration?: number;
  language?: string | null;
  provider?: string;
  usedOwnKey?: boolean;
};

type GenerateScenesResponse = {
  plan?: WhiteboardScenePlan;
  scenesCode?: string;
  provedor?: string;
  modelo?: string;
  usedOwnKey?: boolean;
  review?: { sceneReviews: Array<{ sceneIndex: number; status: "approved" | "corrected" | "warning"; summary: string }>; correctedItems: number; appliedChanges: number; provider?: string; model?: string; status: "completed" | "skipped"; note?: string };
  quota?: unknown;
};

type TtsResponse = {
  audioBase64?: string;
  mimeType?: string;
  duration?: number;
  words?: WhiteboardWord[];
  srtText?: string;
  voiceName?: string;
};

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

async function decodeBrowserAudioBuffer(bytes: Uint8Array): Promise<AudioBuffer> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    // Always slice() so decodeAudioData never detaches the caller's Uint8Array buffer
    const decoded = await ctx.decodeAudioData(bytes.slice().buffer);
    return decoded;
  } finally {
    void ctx.close().catch(() => {});
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.className = "fixed -left-[9999px] top-0 opacity-0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function WhiteboardVideoWorkspace({
  planoGeracao,
  idiomaPadrao = "Português (Brasil)",
  currentArticleTitle = "",
  currentArticleExcerpt = "",
  onQuotaSync,
  onOpenUpgrade,
  onNotify,
  pendingExternalPackage = null,
  onConsumeExternalPackage,
}: WhiteboardVideoWorkspaceProps) {
  const { theme } = useTheme();

  // Source mode
  const [sourceMode, setSourceMode] = useState<InputSourceMode>("zip");
  const [idiomaOverride, setIdiomaOverride] = useState<string | null>(null);
  const idioma = idiomaOverride ?? idiomaPadrao;
  const [topicHint, setTopicHint] = useState("");
  const [styleNotes, setStyleNotes] = useState("");

  // Loaded audio & subtitles
  const [audioFilename, setAudioFilename] = useState("");
  const [audioMime, setAudioMime] = useState("");
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [audioBase64, setAudioBase64] = useState("");
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);

  const [srtFilename, setSrtFilename] = useState("");
  const [srtText, setSrtText] = useState("");
  const [words, setWords] = useState<WhiteboardWord[]>([]);
  const [showSrtEditor, setShowSrtEditor] = useState(false);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  // Text-to-speech script input
  const [scriptText, setScriptText] = useState("");
  const [ttsVoice, setTtsVoice] = useState<GeminiTtsVoiceName>("Kore");
  const [isSynthesizingTts, setIsSynthesizingTts] = useState(false);

  // Soundtrack preview state
  const [selectedTrack, setSelectedTrack] = useState<number>(DEFAULT_WHITEBOARD_TRACK);
  const [previewTrackId, setPreviewTrackId] = useState<number | null>(null);
  const [previewWithVoice, setPreviewWithVoice] = useState(true);
  const previewCtrlRef = useRef<SoundtrackPreviewController | null>(null);

  // Generation & player state
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [scenePlan, setScenePlan] = useState<WhiteboardScenePlan | null>(null);
  const [scenesCode, setScenesCode] = useState("");
  const [sceneReview, setSceneReview] = useState<NonNullable<GenerateScenesResponse["review"]> | null>(null);
  const [generationMeta, setGenerationMeta] = useState<{
    provedor: string;
    modelo: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<"titulo" | "descricao" | "hashtags" | null>(
    null
  );

  // Editable social post text (populated by AI, editable by user)
  const [postTitulo, setPostTitulo] = useState("");
  const [postDescricao, setPostDescricao] = useState("");
  const [postHashtags, setPostHashtags] = useState("");

  const stopPreview = useCallback(() => {
    if (previewCtrlRef.current) {
      previewCtrlRef.current.stop();
      previewCtrlRef.current = null;
    }
    setPreviewTrackId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [stopPreview]);

  const pauses = useMemo(() => findSpeechPauses(words, 0.28), [words]);

  const playerHtml = useMemo(() => {
    if (!audioBase64 || !scenesCode || words.length === 0 || durationSeconds <= 0) {
      return "";
    }
    return buildWhiteboardPlayerHtml({
      title: postTitulo || topicHint || "Vídeo Whiteboard Mulebi",
      slug: postTitulo || topicHint || "video-whiteboard",
      durationSeconds,
      words,
      audioBase64,
      scenesCode,
      trackNumber: selectedTrack,
      theme: theme === "dark" ? "dark" : "light",
    });
  }, [
    audioBase64,
    durationSeconds,
    postTitulo,
    scenesCode,
    selectedTrack,
    theme,
    topicHint,
    words,
  ]);

  const playerRenderKey = useMemo(() => {
    if (!playerHtml) return "empty";
    return `${selectedTrack}-${theme}-${scenesCode.length}-${durationSeconds}-${postTitulo}`;
  }, [durationSeconds, playerHtml, postTitulo, scenesCode.length, selectedTrack, theme]);

  const resetProject = useCallback(() => {
    stopPreview();
    setAudioFilename("");
    setAudioMime("");
    setAudioBytes(null);
    setAudioBase64("");
    setAudioBuffer(null);
    setDurationSeconds(0);
    setSrtFilename("");
    setSrtText("");
    setWords([]);
    setScenePlan(null);
    setScenesCode("");
    setGenerationMeta(null);
    setPostTitulo("");
    setPostDescricao("");
    setPostHashtags("");
    setStatusMessage("");
    setErrorMessage("");
  }, [stopPreview]);

  const transcribeAudioBytes = useCallback(
    async (
      bytes: Uint8Array,
      filename: string,
      mime: string,
      knownDuration?: number,
      decodedBuffer?: AudioBuffer | null
    ) => {
      setIsTranscribing(true);
      setErrorMessage("");
      setStatusMessage("A transcrever locução e marcar tempos exatos por palavra...");

      try {
        // Compress large raw audio (>1.2 MB) to lightweight 16 kHz mono WAV for fast transcription
        let uploadBytes = bytes;
        let uploadFilename = filename;
        let uploadMime = mime;
        if (bytes.length > 1_200_000 && decodedBuffer) {
          try {
            uploadBytes = audioBufferToCompactWavBytes(decodedBuffer, 16000);
            uploadFilename = "locucao-16k.wav";
            uploadMime = "audio/wav";
          } catch {
            uploadBytes = bytes;
          }
        }

        const blobBytes = new Uint8Array(uploadBytes);
        const file = new File([blobBytes], uploadFilename, { type: uploadMime });
        const form = new FormData();
        form.append("file", file);
        form.append("idioma", idioma);
        if (knownDuration && Number.isFinite(knownDuration) && knownDuration > 0) {
          form.append("durationSeconds", String(knownDuration));
        }

        const res = await fetch("/api/whiteboard/transcribe", {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(55_000),
        });
        const parsed = await parseApiJsonResponse<TranscribeResponse>(res);
        if (!parsed.ok || !parsed.data) {
          throw new Error(
            parsed.errorMessage || "Não foi possível transcrever o áudio."
          );
        }

        const nextWords = Array.isArray(parsed.data.words) ? parsed.data.words : [];
        if (nextWords.length === 0) {
          throw new Error(
            "A transcrição não retornou palavras com tempo. Verifique se o áudio tem fala clara."
          );
        }

        const nextSrt = parsed.data.srtText || wordsToSrt(nextWords);
        const nextDur =
          knownDuration && knownDuration > 0
            ? knownDuration
            : Number(parsed.data.duration ?? 0) || nextWords[nextWords.length - 1].fim;

        setWords(nextWords);
        setSrtText(nextSrt);
        setSrtFilename("legendas-ia.srt");
        setDurationSeconds(Math.round(nextDur * 1000) / 1000);
        setStatusMessage(
          `Legendas sincronizadas automaticamente (${nextWords.length} palavras · ${nextDur.toFixed(
            1
          )}s).`
        );
      } catch (err) {
        const isAbort =
          err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError");
        setErrorMessage(
          isAbort
            ? "O servidor demorou além do esperado ao transcrever o áudio. Tente novamente em instantes."
            : err instanceof Error
            ? err.message
            : "Erro ao gerar legendas SRT do áudio."
        );
        setStatusMessage("");
      } finally {
        setIsTranscribing(false);
      }
    },
    [idioma]
  );

  const loadAudioPayload = useCallback(
    async (params: {
      bytes: Uint8Array;
      filename: string;
      mime: string;
      srtContent?: string | null;
      srtName?: string | null;
      autoTranscribeIfNoSrt?: boolean;
    }) => {
      stopPreview();
      setErrorMessage("");
      setScenePlan(null);
      setScenesCode("");
      setSceneReview(null);
      setGenerationMeta(null);

      const { bytes, filename, mime } = params;
      if (bytes.length > 24 * 1024 * 1024) {
        setErrorMessage("O áudio excede o limite de 24 MB.");
        return;
      }

      setAudioFilename(filename);
      setAudioMime(mime);
      setAudioBytes(bytes);
      setAudioBase64(bytesToBase64(bytes));

      let detectedDuration = getWavDurationSeconds(bytes) ?? 0;
      let decodedBuffer: AudioBuffer | null = null;
      try {
        decodedBuffer = await decodeBrowserAudioBuffer(bytes);
        setAudioBuffer(decodedBuffer);
        if (Number.isFinite(decodedBuffer.duration) && decodedBuffer.duration > 0) {
          detectedDuration = Math.round(decodedBuffer.duration * 1000) / 1000;
        }
      } catch {
        setAudioBuffer(null);
      }

      if (params.srtContent && params.srtContent.trim()) {
        const parsedWords = parseSrtToWords(
          params.srtContent,
          detectedDuration > 0 ? detectedDuration : undefined
        );
        if (parsedWords.length === 0) {
          setErrorMessage(
            "O arquivo .srt não contém legendas válidas com timestamps (HH:MM:SS,mmm --> ...)."
          );
          return;
        }
        const finalDur =
          detectedDuration > 0
            ? detectedDuration
            : Math.round(parsedWords[parsedWords.length - 1].fim * 1000) / 1000;
        setDurationSeconds(finalDur);
        setWords(parsedWords);
        setSrtText(params.srtContent);
        setSrtFilename(params.srtName || "legendas.srt");
        setStatusMessage(
          `Pronto: ${filename} (${finalDur.toFixed(1)}s) + ${
            parsedWords.length
          } palavras do SRT.`
        );
        return;
      }

      if (detectedDuration > 0) {
        setDurationSeconds(detectedDuration);
      }
      setWords([]);
      setSrtText("");
      setSrtFilename("");

      if (params.autoTranscribeIfNoSrt) {
        await transcribeAudioBytes(
          bytes,
          filename,
          mime,
          detectedDuration > 0 ? detectedDuration : undefined,
          decodedBuffer
        );
      }
    },
    [stopPreview, transcribeAudioBytes]
  );

  const lastConsumedPackageIdRef = useRef<string | null>(null);

  useEffect(() => {
    const pkg = pendingExternalPackage;
    if (!pkg) return;
    if (lastConsumedPackageIdRef.current === pkg.id) return;

    lastConsumedPackageIdRef.current = pkg.id;
    const timer = window.setTimeout(() => {
      setSourceMode("zip");
      if (pkg.topicHint) {
        setTopicHint(pkg.topicHint);
      }
      void loadAudioPayload({
        bytes: pkg.bytes,
        filename: pkg.filename,
        mime: pkg.mime,
        srtContent: pkg.srtContent,
        srtName: pkg.srtName,
        autoTranscribeIfNoSrt: false,
      }).finally(() => {
        onConsumeExternalPackage?.(pkg.id);
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [pendingExternalPackage, loadAudioPayload, onConsumeExternalPackage]);

  const handleZipUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage("");
    setStatusMessage("A extrair pacote ZIP...");

    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const extracted = extractAudioAndSrtFromZip(buf);
      await loadAudioPayload({
        bytes: extracted.audioBytes,
        filename: extracted.audioFilename,
        mime: extracted.audioMime,
        srtContent: extracted.srtText,
        srtName: extracted.srtFilename,
        autoTranscribeIfNoSrt: true,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Erro ao abrir o arquivo ZIP."
      );
      setStatusMessage("");
    }
  };

  const handleSingleAudioUpload = async (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!WHITEBOARD_AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith("audio/")) {
      setErrorMessage(
        "Selecione um áudio válido (.wav, .mp3, .m4a, .ogg, .opus, .aac, .flac ou .webm)."
      );
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    await loadAudioPayload({
      bytes: buf,
      filename: file.name,
      mime: file.type || inferAudioMimeType(file.name),
      srtContent: srtText || null,
      srtName: srtFilename || null,
      autoTranscribeIfNoSrt: !srtText.trim(),
    });
  };

  const handleSrtUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const txt = await file.text();
      const parsedWords = parseSrtToWords(
        txt,
        durationSeconds > 0 ? durationSeconds : undefined
      );
      if (parsedWords.length === 0) {
        setErrorMessage("Não foi possível ler palavras com timestamps neste arquivo .srt.");
        return;
      }
      setSrtText(txt);
      setSrtFilename(file.name);
      setWords(parsedWords);
      setErrorMessage("");
      setStatusMessage(
        `SRT atualizado (${file.name} · ${parsedWords.length} palavras).`
      );
    } catch {
      setErrorMessage("Erro ao ler o arquivo .srt.");
    }
  };

  const handleApplyEditedSrt = () => {
    const parsedWords = parseSrtToWords(
      srtText,
      durationSeconds > 0 ? durationSeconds : undefined
    );
    if (parsedWords.length === 0) {
      setErrorMessage(
        "O texto SRT editado não tem timestamps válidos (ex: 00:00:00,000 --> 00:00:01,500)."
      );
      return;
    }
    setWords(parsedWords);
    setErrorMessage("");
    setShowSrtEditor(false);
    setStatusMessage(`SRT aplicado manualmente (${parsedWords.length} palavras).`);
  };

  const startMicRecording = async () => {
    if (isRecording) return;
    setErrorMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ].find((m) => MediaRecorder.isTypeSupported(m));

      const rec = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );
      recorderRef.current = rec;
      recChunksRef.current = [];
      setRecordingSec(0);

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) {
          recChunksRef.current.push(e.data);
        }
      };

      rec.onstop = () => {
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setIsRecording(false);

        const actualMime = rec.mimeType || mimeType || "audio/webm";
        const ext = actualMime.includes("mp4")
          ? "m4a"
          : actualMime.includes("ogg")
          ? "ogg"
          : "webm";
        const blob = new Blob(recChunksRef.current, { type: actualMime });
        void blob.arrayBuffer().then((ab) =>
          loadAudioPayload({
            bytes: new Uint8Array(ab),
            filename: `locucao-microfone.${ext}`,
            mime: actualMime,
            autoTranscribeIfNoSrt: true,
          })
        );
      };

      rec.start(250);
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMessage(
        "Não foi possível aceder ao microfone. Verifique a permissão no navegador."
      );
    }
  };

  const stopMicRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleSynthesizeTts = async () => {
    const cleanText = scriptText.trim();
    if (cleanText.length < 10) {
      setErrorMessage("Escreva pelo menos 10 caracteres de texto para narrar.");
      return;
    }

    setIsSynthesizingTts(true);
    setErrorMessage("");
    setStatusMessage("A gerar locução natural com voz IA...");

    try {
      const res = await fetch("/api/whiteboard/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: cleanText,
          voiceName: ttsVoice,
          plano: planoGeracao,
        }),
        signal: AbortSignal.timeout(55_000),
      });
      const parsed = await parseApiJsonResponse<TtsResponse>(res);
      if (!parsed.ok || !parsed.data?.audioBase64) {
        if (parsed.status === 401 || parsed.status === 403) {
          onOpenUpgrade?.();
        }
        throw new Error(
          parsed.errorMessage || "Não foi possível sintetizar a narração."
        );
      }

      const rawBin = atob(parsed.data.audioBase64);
      const bytes = new Uint8Array(rawBin.length);
      for (let i = 0; i < rawBin.length; i++) {
        bytes[i] = rawBin.charCodeAt(i);
      }

      const nextWords = Array.isArray(parsed.data.words) ? parsed.data.words : [];
      const nextSrt = parsed.data.srtText || wordsToSrt(nextWords);
      const nextDur = Number(parsed.data.duration ?? 0) || 10;

      setAudioBytes(bytes);
      setAudioBase64(parsed.data.audioBase64);
      setAudioFilename(`locucao-${ttsVoice.toLowerCase()}.wav`);
      setAudioMime("audio/wav");
      setDurationSeconds(nextDur);
      setWords(nextWords);
      setSrtText(nextSrt);
      setSrtFilename("legendas-tts.srt");
      setScenePlan(null);
      setScenesCode("");

      try {
        const decoded = await decodeBrowserAudioBuffer(bytes);
        setAudioBuffer(decoded);
        if (decoded.duration > 0) {
          setDurationSeconds(Math.round(decoded.duration * 1000) / 1000);
        }
      } catch {
        setAudioBuffer(null);
      }

      setStatusMessage(
        `Locução IA gerada (${ttsVoice} · ${nextDur.toFixed(1)}s · ${
          nextWords.length
        } palavras).`
      );
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      setErrorMessage(
        isAbort
          ? "A geração de voz demorou além do esperado. Tente um roteiro mais curto."
          : err instanceof Error
          ? err.message
          : "Erro ao sintetizar narração por IA."
      );
      setStatusMessage("");
    } finally {
      setIsSynthesizingTts(false);
    }
  };

  const handleToggleTrackPreview = async (trackId: number) => {
    if (previewTrackId === trackId) {
      stopPreview();
      return;
    }

    stopPreview();
    if (trackId === 0) return;

    setErrorMessage("");
    setPreviewTrackId(trackId);
    try {
      const ctrl = await startSoundtrackPreview({
        trackNumber: trackId,
        withVoiceover: Boolean(previewWithVoice && audioBuffer),
        voiceAudioBuffer: audioBuffer,
        words,
        durationSeconds: Math.min(24, Math.max(8, durationSeconds || 16)),
        onEnded: () => setPreviewTrackId(null),
      });
      previewCtrlRef.current = ctrl;
    } catch (err) {
      setPreviewTrackId(null);
      const isAutoplayBlocked =
        err instanceof Error && err.name === "NotAllowedError";
      setErrorMessage(
        isAutoplayBlocked
          ? "O navegador bloqueou o áudio automático. Toque no ícone de reproduzir novamente para liberar o som."
          : "Não foi possível reproduzir a prévia da trilha neste navegador."
      );
    }
  };

  const handleGenerateVideo = async () => {
    if (!audioBase64 || words.length === 0 || durationSeconds <= 0) {
      setErrorMessage(
        "Carregue ou grave um áudio com legendas sincronizadas antes de gerar o vídeo."
      );
      return;
    }

    stopPreview();
    setIsGenerating(true);
    setErrorMessage("");
    setStatusMessage(
      "A coreografar cenas whiteboard, ícones, personagens e cortes nas pausas..."
    );

    try {
      const res = await fetch("/api/whiteboard/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          words,
          durationSeconds,
          topicHint: topicHint.trim() || postTitulo.trim() || undefined,
          idioma,
          styleNotes: styleNotes.trim() || undefined,
          plano: planoGeracao,
        }),
        signal: AbortSignal.timeout(55_000),
      });

      const parsed = await parseApiJsonResponse<GenerateScenesResponse>(res);
      if (!parsed.ok || !parsed.data?.plan || !parsed.data?.scenesCode) {
        if (parsed.status === 401 || parsed.status === 403) {
          onOpenUpgrade?.();
        }
        throw new Error(
          parsed.errorMessage || "Não foi possível gerar as cenas do vídeo."
        );
      }

      const plan = parsed.data.plan;
      setScenePlan(plan);
      setScenesCode(parsed.data.scenesCode);
      setSceneReview(parsed.data.review ?? null);
      setPostTitulo(plan.post.titulo);
      setPostDescricao(plan.post.descricao);
      setPostHashtags(plan.post.hashtags.join(" "));
      setGenerationMeta({
        provedor: parsed.data.provedor || "gemini",
        modelo: parsed.data.modelo || "",
      });

      if (parsed.data.quota) {
        onQuotaSync?.(parsed.data.quota);
      }

      setStatusMessage(
        `Vídeo montado com ${plan.scenes.length} cenas e ${words.length} palavras sincronizadas!`
      );
      onNotify?.(
        "Vídeo Whiteboard pronto",
        `${plan.scenes.length} cenas sincronizadas (${durationSeconds.toFixed(1)}s)`
      );
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      setErrorMessage(
        isAbort
          ? "O servidor demorou além do esperado para montar as cenas. Tente novamente agora."
          : err instanceof Error
          ? err.message
          : "Erro ao gerar as cenas do vídeo whiteboard."
      );
      setStatusMessage("");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleChangeTransition = (idx: number, nextTr: WhiteboardTransition) => {
    if (!scenePlan) return;
    const nextTransitions = [...scenePlan.transitions];
    nextTransitions[idx] = nextTr;
    const updatedPlan: WhiteboardScenePlan = {
      ...scenePlan,
      transitions: nextTransitions,
    };
    setScenePlan(updatedPlan);
    setScenesCode(compileWhiteboardScenesToJs(updatedPlan));
  };

  const handleDownloadHtml = () => {
    if (!playerHtml) return;
    const slug = (postTitulo || topicHint || "video-whiteboard")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "video-whiteboard";
    const url = URL.createObjectURL(
      new Blob([playerHtml], { type: "text/html;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleDownloadSrt = () => {
    if (!words.length) return;
    const content = srtText.trim() ? srtText : wordsToSrt(words);
    const url = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = srtFilename || "legendas-whiteboard.srt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleDownloadAudio = () => {
    if (!audioBytes) return;
    const cleanBytes = new Uint8Array(audioBytes);
    const url = URL.createObjectURL(
      new Blob([cleanBytes], { type: audioMime || "audio/wav" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = audioFilename || "locucao.wav";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleCopyPostField = async (
    field: "titulo" | "descricao" | "hashtags",
    value: string
  ) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    }
  };

  const canGenerate =
    Boolean(audioBase64) &&
    words.length > 0 &&
    durationSeconds > 0 &&
    !isTranscribing &&
    !isGenerating &&
    !isSynthesizingTts;

  return (
    <div className="flex flex-col gap-5 pb-6">
      {/* Studio Banner for Whiteboard Video */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm">
            <Film className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Gerador de Vídeo Whiteboard (9:16)
              </h1>
              <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                1080×1920 · 30 fps
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Transforme sua locução (ZIP, áudio, microfone ou roteiro em texto) em vídeo
              animado desenhado à mão com legendas sincronizadas, trilha musical e exportação MP4/WebM.
            </p>
          </div>
        </div>

        {audioBase64 && (
          <button
            type="button"
            onClick={resetProject}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Limpar projeto</span>
          </button>
        )}
      </div>

      {/* Status / Error Alerts */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMessage}
        </div>
      )}
      {statusMessage && !errorMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          {(isTranscribing || isGenerating || isSynthesizingTts) && (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          )}
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Main 2-Column Builder */}
      <div className="grid grid-cols-1 gap-4 xl:h-[calc(100dvh-230px)] xl:min-h-[480px] xl:grid-cols-[minmax(380px,0.82fr)_minmax(0,1.18fr)] xl:gap-4">
        {/* LEFT COLUMN: Audio/SRT + Soundtrack + Generate */}
        <div className="flex min-h-0 flex-col gap-3 xl:overflow-y-auto xl:overscroll-contain xl:pr-1 studio-scroll">
          {/* Step 1: Source Input */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              1. Locução & Legendas
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Envie seu pacote ZIP, um áudio solto, grave agora ou gere voz por IA.
            </p>

            {/* 4 Source Tabs */}
            <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
              {[
                { id: "zip" as const, label: "ZIP", icon: FileArchive },
                { id: "audio" as const, label: "Áudio", icon: FileAudio },
                { id: "mic" as const, label: "Gravar", icon: Mic },
                { id: "text" as const, label: "Texto→Voz", icon: Wand2 },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = sourceMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceMode(tab.id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold transition-all ${
                      active
                        ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Idioma selector */}
            <div className="mt-3 flex items-center justify-between gap-2">
              <label
                htmlFor="wb-idioma"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Idioma da locução
              </label>
              <select
                id="wb-idioma"
                value={idioma}
                onChange={(e) => setIdiomaOverride(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {IDIOMAS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Source Body */}
            <div className="mt-3">
              {sourceMode === "zip" && (
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-4 text-center transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-indigo-500">
                  <Upload className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                  <span className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Clique para enviar arquivo .zip (máx. 25 MB)
                  </span>
                  <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Contendo áudio (.wav/.mp3/.m4a) e .srt opcional — se não tiver .srt, criamos os tempos via Whisper!
                  </span>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      void handleZipUpload(f);
                    }}
                  />
                </label>
              )}

              {sourceMode === "audio" && (
                <div className="flex flex-col gap-2.5">
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3.5 py-3 text-xs transition-colors hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/40">
                    <span className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                      <FileAudio className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      {audioFilename || "Selecionar áudio (.mp3, .wav, .m4a...)"}
                    </span>
                    <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white">
                      Escolher
                    </span>
                    <input
                      type="file"
                      accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        void handleSingleAudioUpload(f);
                      }}
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs transition-colors hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/60">
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                      <FileText className="h-4 w-4 text-slate-500" />
                      {srtFilename || "Enviar .srt (opcional — geramos se omitido)"}
                    </span>
                    <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                      Carregar SRT
                    </span>
                    <input
                      type="file"
                      accept=".srt,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        void handleSrtUpload(f);
                      }}
                    />
                  </label>

                  {audioBytes && (
                    <button
                      type="button"
                      disabled={isTranscribing}
                      onClick={() =>
                        void transcribeAudioBytes(
                          audioBytes,
                          audioFilename || "locucao.mp3",
                          audioMime || "audio/mpeg",
                          durationSeconds || undefined,
                          audioBuffer
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isTranscribing ? "animate-spin" : ""}`}
                      />
                      <span>
                        {words.length > 0
                          ? "Re-gerar tempos das palavras com IA"
                          : "Gerar legendas com tempos agora"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {sourceMode === "mic" && (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {isRecording
                      ? `Gravando narração ao vivo... ${formatSec(recordingSec)}`
                      : "Grave sua voz diretamente; ao parar, os tempos de cada palavra são marcados automaticamente."}
                  </p>
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={() => void startMicRecording()}
                      className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-rose-700"
                    >
                      <Mic className="h-4 w-4" />
                      <span>Iniciar gravação</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopMicRecording}
                      className="inline-flex animate-pulse items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white dark:bg-white dark:text-slate-900"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Parar e transcrever ({recordingSec}s)</span>
                    </button>
                  )}
                </div>
              )}

              {sourceMode === "text" && (
                <div className="flex flex-col gap-2.5">
                  {currentArticleTitle && (
                    <button
                      type="button"
                      onClick={() => {
                        const draft = currentArticleExcerpt
                          ? `${currentArticleTitle}. ${currentArticleExcerpt}`
                          : currentArticleTitle;
                        setScriptText(draft.slice(0, 1200));
                        if (!topicHint) setTopicHint(currentArticleTitle);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Usar resumo do artigo aberto no Studio</span>
                    </button>
                  )}

                  <textarea
                    rows={4}
                    value={scriptText}
                    onChange={(e) => setScriptText(e.target.value)}
                    placeholder="Escreva ou cole aqui o roteiro falado (10 a 3.600 caracteres). Ideal para vídeos curtos de 30s a 90s..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />

                  <div className="flex items-center gap-2">
                    <select
                      value={ttsVoice}
                      onChange={(e) =>
                        setTtsVoice(e.target.value as GeminiTtsVoiceName)
                      }
                      aria-label="Voz da locução"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {GEMINI_TTS_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isSynthesizingTts || scriptText.trim().length < 10}
                      onClick={() => void handleSynthesizeTts()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {isSynthesizingTts ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      <span>Gerar Voz</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Audio / SRT Inspection Card */}
            {audioBase64 && (
              <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700/80 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {audioFilename}
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {durationSeconds.toFixed(2)}s · {words.length} palavras · {pauses.length} pausas
                  </span>
                </div>

                {words.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {words.slice(0, 12).map((w, idx) => (
                      <span
                        key={`${w.w}-${idx}`}
                        className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 shadow-2xs dark:bg-slate-900 dark:text-slate-200"
                        title={`${w.ini.toFixed(2)}s → ${w.fim.toFixed(2)}s`}
                      >
                        {w.w} <span className="text-indigo-500">{w.ini.toFixed(1)}s</span>
                      </span>
                    ))}
                    {words.length > 12 && (
                      <span className="px-1 text-[10px] text-slate-500">
                        +{words.length - 12} palavras
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSrtEditor((v) => !v)}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {showSrtEditor ? "Ocultar SRT" : "Ver / editar SRT"}
                  </button>
                  {words.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadSrt}
                      className="text-[11px] font-semibold text-slate-600 hover:underline dark:text-slate-300"
                    >
                      Baixar .srt
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadAudio}
                    className="text-[11px] font-semibold text-slate-600 hover:underline dark:text-slate-300"
                  >
                    Baixar áudio
                  </button>
                </div>

                {showSrtEditor && (
                  <div className="mt-2 flex flex-col gap-2">
                    <textarea
                      rows={5}
                      value={srtText}
                      onChange={(e) => setSrtText(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleApplyEditedSrt}
                      className="self-end rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                    >
                      Aplicar SRT editado
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Step 2: Soundtrack Selector */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                  <Music className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>2. Trilha Sonora</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  A música abaixa automaticamente quando a voz fala.
                </p>
              </div>
              {audioBuffer && (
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

            <div className="mt-3 flex max-h-44 flex-col gap-1.5 overflow-y-auto pr-1 studio-scroll">
              {TRILHAS_CATALOG.map((track) => {
                const isSelected = selectedTrack === track.id;
                const isPlayingPreview = previewTrackId === track.id;
                return (
                  <div
                    key={track.id}
                    onClick={() => setSelectedTrack(track.id)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-all ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {track.id === 0 ? "0" : `#${track.id}`} {track.nome}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                          {track.mood}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {track.desc}
                      </p>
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
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                          isPlayingPreview
                            ? "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-700 dark:bg-rose-900/50 dark:text-rose-200"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-600 hover:text-white dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
                        }`}
                      >
                        {isPlayingPreview ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Play className="h-3 w-3 fill-current" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 3: Direction & Generate CTA */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              3. Direção Visual & Montagem
            </h2>
            <div className="mt-2.5 flex flex-col gap-2.5">
              <input
                type="text"
                value={topicHint}
                onChange={(e) => setTopicHint(e.target.value)}
                placeholder="Assunto / título guia (opcional)"
                maxLength={140}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                value={styleNotes}
                onChange={(e) => setStyleNotes(e.target.value)}
                placeholder="Preferência visual (ex: destaque moedas no início, tom didático)"
                maxLength={240}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!canGenerate}
                onClick={() => void handleGenerateVideo()}
                className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-3 text-sm font-bold text-white shadow-md shadow-indigo-950/20 transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Montando cenas whiteboard...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>
                      {scenePlan
                        ? "Regerar Cenas com IA"
                        : "Gerar Vídeo Whiteboard"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: 9:16 Player + Timeline + Ready-to-Post Text */}
        <div className="flex min-h-0 min-w-0 flex-col gap-4 xl:overflow-y-auto xl:overscroll-contain xl:pr-1 studio-scroll">
          {!playerHtml ? (
            <div className="flex min-h-[min(62dvh,520px)] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-700 dark:bg-slate-900/60">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                <Film className="h-8 w-8" />
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
                Pré-visualização 9:16 (1080×1920)
              </h3>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Carregue seu pacote <strong>.zip</strong> ou áudio na coluna à esquerda,
                escolha a trilha musical de sua preferência e clique em{" "}
                <strong>Gerar Vídeo Whiteboard</strong> para assistir, ajustar as cenas e exportar em MP4/WebM ou HTML autônomo.
              </p>
            </div>
          ) : (
            <>
              {/* Player Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      Player Whiteboard Interativo
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {scenePlan?.scenes.length ?? 0} cenas · {durationSeconds.toFixed(1)}s
                      {generationMeta?.modelo ? ` · ${generationMeta.modelo}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadSrt}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Baixar SRT</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadHtml}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Baixar HTML Autônomo</span>
                    </button>
                  </div>
                </div>

                {/* Sandboxed Player Iframe */}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
                  <iframe
                    key={playerRenderKey}
                    title="Player de Vídeo Whiteboard 9:16"
                    srcDoc={playerHtml}
                    sandbox="allow-scripts allow-downloads"
                    className="h-[min(68dvh,660px)] min-h-[420px] w-full border-0"
                  />
                </div>
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Para gravar o vídeo final em MP4 ou WebM (1080×1920 @ 30 fps), use o botão{" "}
                  <strong>Exportar MP4 / .webm</strong> dentro do player acima.
                </p>
              </div>

              {scenePlan && sceneReview && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-xs dark:border-indigo-900/70 dark:bg-indigo-950/25">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-300" /><h3 className="text-sm font-bold text-slate-900 dark:text-white">Supervisor Inteligente de Cenas</h3></div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${sceneReview.status === "completed" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300" : "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300"}`}>{sceneReview.status === "completed" ? "Revisão concluída" : "Revisão não concluída"}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300"><span>{sceneReview.sceneReviews.length} cenas avaliadas</span><span>{sceneReview.sceneReviews.filter(x => x.status === "approved").length} aprovadas</span><span>{sceneReview.sceneReviews.filter(x => x.status === "corrected").length} corrigidas</span><span>{sceneReview.sceneReviews.filter(x => x.status === "warning").length} com atenção</span><span>{sceneReview.correctedItems} ajustes aplicados</span></div>
                  {sceneReview.note && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{sceneReview.note}</p>}
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">{sceneReview.sceneReviews.map(item => (
                    <div key={item.sceneIndex} className="rounded-lg border border-white/80 bg-white/80 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900/70">
                      <div className="flex items-center gap-1.5">{item.status === "approved" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : item.status === "corrected" ? <RefreshCw className="h-3.5 w-3.5 text-indigo-600" /> : <Sparkles className="h-3.5 w-3.5 text-amber-600" />}<span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">Cena {item.sceneIndex + 1}</span><span className="text-[10px] text-slate-500">{item.status === "approved" ? "Aprovada" : item.status === "corrected" ? "Corrigida" : "Atenção"}</span></div>
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">{item.summary}</p>
                    </div>
                  ))}</div>
                  {sceneReview.model && <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">Supervisor: {sceneReview.provider || "IA"} · {sceneReview.model}</p>}
                </div>
              )}

              {/* Scene Timeline & Transitions */}
              {scenePlan && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Cenas & Transições ({scenePlan.scenes.length})
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Trocas de trilha ou transição atualizam o player na hora
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {scenePlan.scenes.map((scene, idx) => {
                      const hasNext = idx < scenePlan.scenes.length - 1;
                      const endTime = hasNext
                        ? scenePlan.scenes[idx + 1].startTime
                        : durationSeconds;
                      const currentTr = scenePlan.transitions[idx] ?? "w";

                      return (
                        <div
                          key={scene.id}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/50"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                #{idx + 1} {scene.label}
                              </span>
                              <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                                {scene.startTime.toFixed(2)}s – {endTime.toFixed(2)}s
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {scene.elements.length} elementos visuais
                            </p>
                          </div>

                          {hasNext && (
                            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
                              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                Transição após cena:
                              </span>
                              <select
                                value={currentTr}
                                onChange={(e) =>
                                  handleChangeTransition(
                                    idx,
                                    e.target.value as WhiteboardTransition
                                  )
                                }
                                aria-label={`Transição após cena ${idx + 1}`}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                              >
                                {(["w", "z", "p"] as const).map((code) => (
                                  <option key={code} value={code}>
                                    {TRANSITION_LABELS[code].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Ready-to-copy Social Post Metadata (Reels / TikTok / Shorts) */}
              {scenePlan && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Texto Pronto para Publicar (Reels, TikTok e Shorts)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Gerado diretamente da sua narração para copiar e colar em segundos.
                  </p>

                  <div className="mt-3 flex flex-col gap-3">
                    {/* Título */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/50">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Título
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyPostField("titulo", postTitulo)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedField === "titulo" ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={postTitulo}
                        onChange={(e) => setPostTitulo(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    {/* Descrição */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/50">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Descrição
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPostField("descricao", postDescricao)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedField === "descricao" ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={postDescricao}
                        onChange={(e) => setPostDescricao(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    {/* Hashtags */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/50">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          Hashtags
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPostField("hashtags", postHashtags)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copiedField === "hashtags" ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={postHashtags}
                        onChange={(e) => setPostHashtags(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300"
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
