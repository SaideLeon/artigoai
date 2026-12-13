"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  AlignLeft,
  AudioWaveform,
  Captions,
  Check,
  CheckCheck,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  FileArchive,
  FilePenLine,
  FileText,
  Film,
  ListChecks,
  Loader2,
  Mic,
  RefreshCw,
  Sliders,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";
import AudioStudioPlayer from "@/components/AudioStudioPlayer";
import {
  AUDIO_NARRATION_STYLES,
  AUDIO_STUDIO_VOICES,
  MAX_AUDIO_STUDIO_TEXT_LENGTH,
  MAX_AUDIO_STUDIO_WORDS,
  countAudioStudioWords,
  resolveAudioLanguageCode,
  SUPPORTED_AUDIO_LANGUAGES,
  type AudioTranscriptionResult,
  type AudioTranscriptionSegment,
  type AudioTranscriptionWord,
} from "@/lib/audio-studio/options";
import { generateAudioSrt } from "@/lib/audio-studio/subtitle-generator";
import {
  createAudioProjectZipBytes,
  MAX_UPLOAD_CHUNK_BYTES,
  splitWavBlobForUpload,
} from "@/lib/audio-studio/wav-utils";
import type { PlanoGeracao } from "@/lib/types";

type PipelineStep =
  | "idle"
  | "generating_audio"
  | "audio_ready"
  | "transcribing"
  | "creating_subtitles"
  | "ready"
  | "error";

type LeftPanelTab = "text" | "mic" | "voice";
type RightPanelTab = "words" | "text" | "srt" | "progress";
type MobilePanelView = "input" | "output";

export type AudioToOhonaTransfer = {
  bytes: Uint8Array;
  filename: string;
  mime: string;
  durationSeconds: number;
  words: AudioTranscriptionWord[];
  srtContent: string;
  srtName: string;
  topicHint: string;
};

type AudioStudioWorkspaceProps = {
  planoGeracao: PlanoGeracao;
  idiomaPadrao?: string;
  currentArticleTitle?: string;
  currentArticleText?: string;
  onQuotaSync?: (snapshot: unknown) => void;
  onOpenUpgrade?: () => void;
  onNotify?: (titulo: string, detalhe: string) => void;
  onSendToOhona?: (payload: AudioToOhonaTransfer) => void;
};

function base64ToBlob(base64: string, mimeType: string): Blob {
  const byteCharacters = atob(base64);
  const byteArrays: Uint8Array<ArrayBuffer>[] = [];
  const sliceSize = 8192;
  for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
    const slice = byteCharacters.slice(offset, offset + sliceSize);
    const byteNumbers = new Array<number>(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    byteArrays.push(new Uint8Array(byteNumbers));
  }
  return new Blob(byteArrays, { type: mimeType });
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatSegmentTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${secs}`;
}

function formatWordTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

async function readApiError(
  res: Response,
  fallback: string
): Promise<{ message: string; code?: string; quota?: unknown }> {
  const rawText = await res.text().catch(() => "");
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as {
        erro?: unknown;
        error?: unknown;
        message?: unknown;
        code?: unknown;
        quota?: unknown;
      };
      const primary =
        typeof parsed.erro === "string" && parsed.erro.trim()
          ? parsed.erro.trim()
          : typeof parsed.error === "string" && parsed.error.trim()
          ? parsed.error.trim()
          : typeof parsed.message === "string" && parsed.message.trim()
          ? parsed.message.trim()
          : "";
      return {
        message: primary || `${fallback} [HTTP ${res.status}]`,
        code: typeof parsed.code === "string" ? parsed.code : undefined,
        quota: parsed.quota,
      };
    } catch {
      const cleanText = rawText
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 280);
      if (cleanText) {
        return { message: `${fallback} [HTTP ${res.status}]: ${cleanText}` };
      }
    }
  }
  return { message: `${fallback} [HTTP ${res.status}]` };
}

export default function AudioStudioWorkspace({
  planoGeracao,
  idiomaPadrao = "Português (Brasil)",
  currentArticleTitle = "",
  currentArticleText = "",
  onQuotaSync,
  onOpenUpgrade,
  onNotify,
  onSendToOhona,
}: AudioStudioWorkspaceProps) {
  const [text, setText] = useState(
    "A inteligência artificial está transformando a forma como criamos narrações, acelerando a produção de conteúdos com clareza e precisão."
  );
  const [language, setLanguage] = useState(() =>
    resolveAudioLanguageCode(idiomaPadrao)
  );
  const [voice, setVoice] = useState("Charon");
  const [stylePreset, setStylePreset] = useState("natural");
  const [customStyle, setCustomStyle] = useState("");

  const [leftTab, setLeftTab] = useState<LeftPanelTab>("text");
  const [rightTab, setRightTab] = useState<RightPanelTab>("progress");
  const [mobilePanel, setMobilePanel] = useState<MobilePanelView>("input");

  const [step, setStep] = useState<PipelineStep>("idle");
  const [transcribeProgress, setTranscribeProgress] = useState<string | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [audioChunkCount, setAudioChunkCount] = useState<number>(0);
  const [audioSizeBytes, setAudioSizeBytes] = useState<number | null>(null);
  const [playbackTime, setPlaybackTime] = useState<number>(0);

  const [transcription, setTranscription] =
    useState<AudioTranscriptionResult | null>(null);
  const [srtWordContent, setSrtWordContent] = useState<string>("");
  const [srtSegmentContent, setSrtSegmentContent] = useState<string>("");
  const [srtMode, setSrtMode] = useState<"word" | "segment">("word");
  const [projectTitle, setProjectTitle] = useState<string>("Meu_Projeto");
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isTransferringToOhona, setIsTransferringToOhona] = useState(false);
  const [copiedSrt, setCopiedSrt] = useState(false);

  const [dictationStatus, setDictationStatus] = useState<
    "idle" | "recording" | "reviewing" | "reviewed"
  >("idle");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [rawDictationText, setRawDictationText] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const srtContent = srtMode === "word" ? srtWordContent : srtSegmentContent;

  const activeWordIndex = useMemo(() => {
    if (!transcription?.words?.length) return -1;
    const t = playbackTime;
    return transcription.words.findIndex((w) => t >= w.start && t <= w.end + 0.08);
  }, [playbackTime, transcription]);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const isDictatingOrReviewing =
    dictationStatus === "recording" || dictationStatus === "reviewing";

  const isProcessing =
    step === "generating_audio" ||
    step === "audio_ready" ||
    step === "transcribing" ||
    step === "creating_subtitles";

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const stopMicrophoneStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  const processDictationAudio = async (
    recordedBlob: Blob,
    targetLanguage: string
  ) => {
    setDictationStatus("reviewing");
    setErrorMessage(null);
    try {
      if (recordedBlob.size > 3.5 * 1024 * 1024) {
        throw new Error(
          "A gravação de microfone excede o limite de 3,5 MB para envio. Grave trechos mais curtos."
        );
      }

      const formData = new FormData();
      formData.append("audio", recordedBlob, "dictation.webm");
      formData.append("language", targetLanguage);

      const res = await fetch("/api/audio-studio/dictate-review", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errInfo = await readApiError(
          res,
          "Não foi possível transcrever e revisar o texto narrado."
        );
        throw new Error(errInfo.message);
      }

      const data = await res.json().catch(() => null);
      if (typeof data?.reviewedText !== "string") {
        throw new Error("Resposta inválida ao revisar o texto narrado.");
      }

      setText(data.reviewedText);
      setRawDictationText(typeof data.rawText === "string" ? data.rawText : null);
      setDictationStatus("reviewed");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erro ao processar e revisar a gravação do microfone.";
      setErrorMessage(msg);
      setDictationStatus("idle");
    }
  };

  const handleToggleMicrophone = async () => {
    if (isProcessing || dictationStatus === "reviewing") return;

    if (dictationStatus === "recording") {
      stopRecordingTimer();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      } else {
        stopMicrophoneStream();
        setDictationStatus("idle");
      }
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setErrorMessage(
        "Seu navegador não suporta captura de áudio pelo microfone."
      );
      return;
    }

    setErrorMessage(null);
    setRawDictationText(null);
    setRecordingSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType =
        preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) || "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopRecordingTimer();
        stopMicrophoneStream();
        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        const recordedBlob = new Blob(recordedChunksRef.current, {
          type: finalMime,
        });
        recordedChunksRef.current = [];

        if (recordedBlob.size === 0) {
          setErrorMessage("Nenhum áudio foi capturado pelo microfone.");
          setDictationStatus("idle");
          return;
        }
        void processDictationAudio(recordedBlob, language);
      };

      recorder.start(250);
      setDictationStatus("recording");
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      stopMicrophoneStream();
      setDictationStatus("idle");
      setErrorMessage(
        "Permissão de microfone negada ou dispositivo indisponível. Verifique as permissões do navegador."
      );
    }
  };

  const runTranscription = async (wavBlob: Blob, targetLanguage: string) => {
    setStep("transcribing");
    setTranscribeProgress(null);
    setErrorMessage(null);

    const chunks = await splitWavBlobForUpload(wavBlob, MAX_UPLOAD_CHUNK_BYTES);

    if (chunks.length <= 1) {
      const formData = new FormData();
      formData.append("audio", chunks[0]?.blob ?? wavBlob, "audio.wav");
      formData.append("language", targetLanguage);

      const transcribeRes = await fetch("/api/audio-studio/transcribe", {
        method: "POST",
        body: formData,
      });

      if (!transcribeRes.ok) {
        const errInfo = await readApiError(
          transcribeRes,
          "Falha ao transcrever o áudio."
        );
        throw new Error(errInfo.message);
      }

      const transcribeData = await transcribeRes.json().catch(() => null);
      if (!transcribeData || typeof transcribeData !== "object") {
        throw new Error(
          "Resposta inválida recebida do servidor de transcrição."
        );
      }

      setStep("creating_subtitles");
      setTranscribeProgress(null);

      const result: AudioTranscriptionResult = {
        text: transcribeData.text || "",
        language: transcribeData.language || targetLanguage,
        duration: Number(transcribeData.duration || 0),
        segments: Array.isArray(transcribeData.segments)
          ? transcribeData.segments
          : [],
        words: Array.isArray(transcribeData.words) ? transcribeData.words : [],
        provider:
          typeof transcribeData.provider === "string"
            ? transcribeData.provider
            : undefined,
      };

      const generatedWordSrt: string =
        typeof transcribeData.srt === "string" ? transcribeData.srt : "";
      const generatedSegmentSrt: string =
        typeof transcribeData.srtSegments === "string"
          ? transcribeData.srtSegments
          : generatedWordSrt;

      setTranscription(result);
      setSrtWordContent(generatedWordSrt);
      setSrtSegmentContent(generatedSegmentSrt);
      setStep("ready");
      return;
    }

    const combinedTextParts: string[] = [];
    const combinedSegments: AudioTranscriptionSegment[] = [];
    const combinedWords: AudioTranscriptionWord[] = [];
    let totalDuration = 0;
    let detectedLanguage = targetLanguage;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      setTranscribeProgress(`parte ${i + 1}/${chunks.length}`);

      const formData = new FormData();
      formData.append("audio", chunk.blob, `audio_part_${i + 1}.wav`);
      formData.append("language", targetLanguage);

      const transcribeRes = await fetch("/api/audio-studio/transcribe", {
        method: "POST",
        body: formData,
      });

      if (!transcribeRes.ok) {
        const errInfo = await readApiError(
          transcribeRes,
          `Falha ao transcrever o áudio (parte ${i + 1}/${chunks.length}).`
        );
        setTranscribeProgress(null);
        throw new Error(errInfo.message);
      }

      const partData = await transcribeRes.json().catch(() => null);
      if (!partData || typeof partData !== "object") {
        setTranscribeProgress(null);
        throw new Error(
          `Resposta inválida recebida do servidor de transcrição (parte ${
            i + 1
          }/${chunks.length}).`
        );
      }

      if (typeof partData.language === "string" && partData.language) {
        detectedLanguage = partData.language;
      }
      if (typeof partData.text === "string" && partData.text.trim()) {
        combinedTextParts.push(partData.text.trim());
      }

      const offset = chunk.offsetSeconds;
      const partSegments = Array.isArray(partData.segments)
        ? partData.segments
        : [];
      for (const seg of partSegments) {
        const cleaned = typeof seg?.text === "string" ? seg.text.trim() : "";
        if (!cleaned) continue;
        combinedSegments.push({
          id: combinedSegments.length + 1,
          start: Number((Number(seg.start || 0) + offset).toFixed(3)),
          end: Number((Number(seg.end || 0) + offset).toFixed(3)),
          text: cleaned,
        });
      }

      const partWords = Array.isArray(partData.words) ? partData.words : [];
      for (const w of partWords) {
        const wordText = typeof w?.word === "string" ? w.word.trim() : "";
        if (!wordText) continue;
        combinedWords.push({
          word: wordText,
          start: Number((Number(w.start || 0) + offset).toFixed(3)),
          end: Number((Number(w.end || 0) + offset).toFixed(3)),
        });
      }

      totalDuration += Number(partData.duration || chunk.durationSeconds || 0);
    }

    setStep("creating_subtitles");
    setTranscribeProgress(null);

    const result: AudioTranscriptionResult = {
      text: combinedTextParts.join(" ").trim(),
      language: detectedLanguage,
      duration: Number(totalDuration.toFixed(2)),
      segments: combinedSegments,
      words: combinedWords,
    };

    const generatedWordSrt = generateAudioSrt(
      combinedSegments,
      combinedWords,
      "word"
    );
    const generatedSegmentSrt = generateAudioSrt(
      combinedSegments,
      combinedWords,
      "segment"
    );

    setTranscription(result);
    setSrtWordContent(generatedWordSrt);
    setSrtSegmentContent(generatedSegmentSrt);
    setStep("ready");
  };

  const handleGenerateAudioAndSubtitles = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isDictatingOrReviewing) {
      setErrorMessage(
        "Aguarde a conclusão da gravação e da revisão pelo modelo revisor antes de gerar o áudio."
      );
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) {
      setErrorMessage("Insira ou narre um texto antes de gerar o áudio.");
      setStep("error");
      return;
    }
    const requestedWordCount = countAudioStudioWords(trimmed);
    if (requestedWordCount > MAX_AUDIO_STUDIO_WORDS) {
      setErrorMessage(
        `O texto tem ${requestedWordCount.toLocaleString("pt-BR")} palavras. O limite atual é ${MAX_AUDIO_STUDIO_WORDS.toLocaleString("pt-BR")} palavras; cada parte é limitada a 700 palavras.`
      );
      setStep("error");
      return;
    }

    setErrorMessage(null);
    setTranscription(null);
    setSrtWordContent("");
    setSrtSegmentContent("");
    setPlaybackTime(0);
    setRightTab("progress");
    setStep("generating_audio");
    setMobilePanel("output");

    try {
      const effectiveStyle =
        stylePreset === "custom" ? customStyle.trim() || "natural" : stylePreset;

      const audioRes = await fetch("/api/audio-studio/generate-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          language,
          voice,
          style: effectiveStyle,
          plano: planoGeracao,
        }),
      });

      if (!audioRes.ok) {
        const errInfo = await readApiError(
          audioRes,
          "Falha ao gerar o áudio com Google Gemini TTS."
        );
        if (errInfo.quota) {
          onQuotaSync?.(errInfo.quota);
        }
        if (
          errInfo.code === "paid_plan_required" ||
          errInfo.code === "article_limit_reached"
        ) {
          onOpenUpgrade?.();
        }
        throw new Error(errInfo.message);
      }

      const audioData = await audioRes.json().catch(() => null);
      if (!audioData?.audioBase64) {
        throw new Error("O servidor não retornou dados de áudio válidos.");
      }

      const wavBlob = base64ToBlob(audioData.audioBase64, "audio/wav");
      const nextUrl = URL.createObjectURL(wavBlob);

      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setAudioBlob(wavBlob);
      setAudioDuration(Number(audioData.durationSeconds || 0));
      setAudioChunkCount(Number(audioData.chunksCount || 1));
      setAudioSizeBytes(Number(audioData.sizeBytes || wavBlob.size));

      const nextTitle =
        typeof audioData.projectTitle === "string" &&
        audioData.projectTitle.trim()
          ? audioData.projectTitle.trim()
          : "Meu_Projeto";
      setProjectTitle(nextTitle);

      setStep("audio_ready");
      await runTranscription(wavBlob, language);
      onNotify?.(
        "Áudio e legendas prontos",
        `${nextTitle} · WAV + SRT gerados no estúdio`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Ocorreu um erro durante o processamento.";
      setErrorMessage(msg);
      setStep("error");
    }
  };

  const handleRetryTranscription = async () => {
    if (!audioBlob || isProcessing) return;
    setRightTab("progress");
    try {
      await runTranscription(audioBlob, language);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Não foi possível refazer a transcrição.";
      setErrorMessage(msg);
      setStep("error");
    }
  };

  const handleDownloadAudio = () => {
    if (!audioBlob) return;
    triggerBlobDownload(audioBlob, "audio.wav");
  };

  const handleDownloadSrt = () => {
    if (!srtContent) return;
    const srtBlob = new Blob([srtContent], { type: "text/plain;charset=utf-8" });
    triggerBlobDownload(srtBlob, "legendas.srt");
  };

  const handleCopySrt = async () => {
    if (!srtContent) return;
    try {
      await navigator.clipboard.writeText(srtContent);
      setCopiedSrt(true);
      setTimeout(() => setCopiedSrt(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadZip = async () => {
    if (!audioBlob || !srtContent || isExportingZip) return;
    setIsExportingZip(true);
    setErrorMessage(null);

    try {
      if (audioBlob.size <= MAX_UPLOAD_CHUNK_BYTES) {
        const formData = new FormData();
        formData.append("audio", audioBlob, "audio.wav");
        formData.append("srt", srtContent);
        formData.append("title", projectTitle);

        const exportRes = await fetch("/api/audio-studio/export", {
          method: "POST",
          body: formData,
        });

        if (exportRes.ok) {
          const disposition = exportRes.headers.get("Content-Disposition") || "";
          const match = disposition.match(/filename="([^"]+)"/);
          const zipFilename =
            match?.[1] || `${projectTitle || "Meu_Projeto"}.zip`;
          const zipBlob = await exportRes.blob();
          triggerBlobDownload(zipBlob, zipFilename);
          return;
        }
        if (exportRes.status !== 413) {
          const errInfo = await readApiError(
            exportRes,
            "Falha ao empacotar arquivo ZIP."
          );
          throw new Error(errInfo.message);
        }
      }

      const wavBytes = new Uint8Array(await audioBlob.arrayBuffer());
      const { zipBytes, filename } = createAudioProjectZipBytes(
        wavBytes,
        srtContent,
        projectTitle
      );
      const copyBuf = new ArrayBuffer(zipBytes.byteLength);
      new Uint8Array(copyBuf).set(zipBytes);
      triggerBlobDownload(new Blob([copyBuf], { type: "application/zip" }), filename);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao descarregar arquivo ZIP.";
      setErrorMessage(msg);
      setStep("error");
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleForwardToOhona = async () => {
    const originalWordSrt = srtWordContent || srtContent;
    if (!audioBlob || !originalWordSrt || !transcription || !onSendToOhona) return;
    setIsTransferringToOhona(true);
    setErrorMessage(null);
    try {
      const bytes = new Uint8Array(await audioBlob.arrayBuffer());
      const durationSeconds = Math.max(
        audioDuration,
        transcription.duration,
        transcription.words.reduce((end, word) => Math.max(end, word.end), 0)
      );
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        throw new Error("Não foi possível determinar a duração real da narração.");
      }
      onSendToOhona({
        bytes,
        filename: `${projectTitle || "naracao"}.wav`,
        mime: audioBlob.type || "audio/wav",
        durationSeconds,
        words: transcription.words.map((word) => ({
          word: word.word,
          start: word.start,
          end: word.end,
        })),
        srtContent: originalWordSrt,
        srtName: "legendas.srt",
        topicHint: projectTitle.replace(/_/g, " ") || currentArticleTitle || "",
      });
      onNotify?.("Transferência concluída", "Áudio, duração, timestamps e SRT enviados ao Ohóna Vídeo sem download manual.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Não foi possível enviar o áudio ao Ohóna Vídeo.");
    } finally {
      setIsTransferringToOhona(false);
    }
  };

  const handleImportOpenArticle = () => {
    const clean = currentArticleText.trim();
    if (!clean) return;
    setText(clean.slice(0, MAX_AUDIO_STUDIO_TEXT_LENGTH));
    setDictationStatus("idle");
    setLeftTab("text");
  };

  const statusIndicator = (() => {
    switch (step) {
      case "generating_audio":
        return {
          label: "Gerando áudio...",
          tone: "text-indigo-700 dark:text-indigo-400",
          icon: (
            <Loader2
              className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
          ),
        };
      case "audio_ready":
        return {
          label: "Áudio gerado com sucesso.",
          tone: "text-emerald-700 dark:text-emerald-400",
          icon: (
            <CheckCircle2
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
          ),
        };
      case "transcribing":
        return {
          label: transcribeProgress
            ? `Transcrevendo áudio (${transcribeProgress})...`
            : "Transcrevendo áudio com timestamps...",
          tone: "text-indigo-700 dark:text-indigo-400",
          icon: (
            <Loader2
              className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
          ),
        };
      case "creating_subtitles":
        return {
          label: "Criando legendas (.srt)...",
          tone: "text-indigo-700 dark:text-indigo-400",
          icon: (
            <Loader2
              className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
          ),
        };
      case "ready":
        return {
          label: "Áudio e legendas prontos.",
          tone: "text-emerald-700 dark:text-emerald-400",
          icon: (
            <CheckCircle2
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
          ),
        };
      case "error":
        return {
          label: "Falha no processamento.",
          tone: "text-red-700 dark:text-red-400",
          icon: (
            <AlertCircle
              className="w-4 h-4 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
          ),
        };
      default:
        return {
          label: "Pronto para gerar",
          tone: "text-slate-500 dark:text-slate-400",
          icon: (
            <Circle
              className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
          ),
        };
    }
  })();

  const selectedLangLabel =
    SUPPORTED_AUDIO_LANGUAGES.find((l) => l.code === language)?.label ??
    language;
  const selectedStyleLabel =
    stylePreset === "custom"
      ? customStyle.trim() || "Personalizado"
      : AUDIO_NARRATION_STYLES.find((s) => s.id === stylePreset)?.label ??
        stylePreset;

  const canExport = Boolean(audioBlob && srtContent && !isProcessing);
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* Compact Workspace Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-5 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 dark:bg-indigo-500 text-white flex items-center justify-center shrink-0">
            <AudioWaveform className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              Estúdio de Áudio &amp; Legendas (SRT)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Síntese de voz com Gemini 3.8 TTS, ditado revisado e legendas sincronizadas por palavra.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Mobile Switcher */}
          <div className="flex lg:hidden items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMobilePanel("input")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mobilePanel === "input"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              1. Criação
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel("output")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mobilePanel === "output"
                  ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              2. Resultado
            </button>
          </div>

          <div
            role="status"
            aria-live="polite"
            className={`flex items-center gap-2 text-xs font-medium whitespace-nowrap shrink-0 ${statusIndicator.tone}`}
          >
            {statusIndicator.icon}
            <span className="hidden sm:inline">{statusIndicator.label}</span>
          </div>
        </div>
      </div>

      {/* Error Strip */}
      {errorMessage && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          role="alert"
          className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle
              className="w-4 h-4 mt-0.5 text-red-600 dark:text-red-400 shrink-0"
              aria-hidden="true"
            />
            <span className="break-words whitespace-pre-wrap">
              {errorMessage}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Fechar aviso"
            className="p-1 text-red-600 dark:text-red-300 hover:text-red-900 dark:hover:text-white rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </motion.div>
      )}

      {/* Dual-Panel Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5">
        {/* PANEL 1: INPUT & VOICE */}
        <form
          onSubmit={handleGenerateAudioAndSubtitles}
          className={`relative lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col h-[calc(100dvh-190px)] min-h-[440px] max-h-[760px] overflow-hidden ${
            mobilePanel === "input" ? "flex" : "hidden lg:flex"
          }`}
        >


          {/* Main Area of Panel 1 */}
          <div className={leftTab !== "text" ? "fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/40 dark:bg-black/60 backdrop-blur-sm p-3 sm:p-5" : "flex-1 min-w-0 min-h-0 p-3 sm:p-5 flex flex-col overflow-y-auto studio-scroll overscroll-contain"}>
            <div className={leftTab !== "text" ? "w-full max-w-[560px] max-h-[min(82dvh,580px)] overflow-y-auto studio-scroll rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-2xl" : "contents"}>
            {leftTab !== "text" && (
              <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Configurações do áudio</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Ajuste a entrada de voz e a narração.</p>
                </div>
                <button type="button" onClick={() => setLeftTab("text")} aria-label="Fechar configurações" className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
            {leftTab !== "text" && (
              <nav className="flex flex-wrap gap-2 mb-4 shrink-0" aria-label="Configurações de entrada e voz">
                <button type="button" onClick={() => setLeftTab("mic")} className={`inline-flex items-center gap-2 px-3 py-2 text-sm rounded-lg border ${leftTab === "mic" ? "bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300" : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"}`}>
                  <Mic className="w-4 h-4" /> Microfone
                </button>
                <button type="button" onClick={() => setLeftTab("voice")} className={`inline-flex items-center gap-2 px-3 py-2 text-sm rounded-lg border ${leftTab === "voice" ? "bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300" : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"}`}>
                  <Sliders className="w-4 h-4" /> Voz e Estilo
                </button>
              </nav>
            )}
            {leftTab === "text" && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                  <div className="flex items-center gap-2">
                    <label htmlFor="audio-studio-narration-text" className="text-sm font-semibold text-slate-900 dark:text-slate-100">Texto para Narração</label>
                    <button type="button" onClick={() => setLeftTab("voice")} className="ml-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700">
                      <Sliders className="w-3.5 h-3.5" /> Configurações
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {currentArticleText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={handleImportOpenArticle}
                        disabled={isProcessing || isDictatingOrReviewing}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Usar artigo aberto</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLeftTab("mic");
                        if (
                          dictationStatus === "idle" ||
                          dictationStatus === "reviewed"
                        ) {
                          void handleToggleMicrophone();
                        }
                      }}
                      disabled={isProcessing || dictationStatus === "reviewing"}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Mic
                        className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400"
                        aria-hidden="true"
                      />
                      <span>Narrar</span>
                    </button>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {wordCount.toLocaleString("pt-BR")} / {MAX_AUDIO_STUDIO_WORDS.toLocaleString("pt-BR")} palavras
                    </span>
                  </div>
                </div>

                <textarea
                  id="audio-studio-narration-text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (dictationStatus === "reviewed") {
                      setDictationStatus("idle");
                    }
                  }}
                  maxLength={MAX_AUDIO_STUDIO_TEXT_LENGTH}
                  disabled={isProcessing || isDictatingOrReviewing}
                  placeholder="Escreva ou cole aqui o texto para narração, importe o artigo aberto ou use a aba Microfone para ditar com revisão automática..."
                  className="w-full flex-1 min-h-[120px] sm:min-h-[180px] p-3.5 text-sm sm:text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 rounded-lg resize-none focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 transition-colors"
                />

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="font-mono tabular-nums">
                    {wordCount.toLocaleString("pt-BR")} palavras · ~{Math.max(1, Math.round((wordCount / 138) * 60))}s estimados · partes automáticas de até 700 palavras
                  </span>
                  {dictationStatus === "reviewed" && (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                      <CheckCheck
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      Texto revisado preservando suas palavras.
                    </span>
                  )}
                </div>
              </div>
            )}

            {leftTab === "mic" && (
              <div className="flex-1 flex flex-col min-h-0 space-y-4">
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Ditado por Microfone e Revisão Automática
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Sua fala é transcrita e pontuada pelo revisor mantendo exatamente suas palavras antes da síntese de voz.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 py-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleMicrophone}
                    disabled={isProcessing || dictationStatus === "reviewing"}
                    className={`h-10 px-4 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
                      dictationStatus === "recording"
                        ? "bg-red-600 hover:bg-red-700 text-white"
                        : "bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white"
                    }`}
                  >
                    {dictationStatus === "recording" ? (
                      <>
                        <Square
                          className="w-3.5 h-3.5 fill-current"
                          aria-hidden="true"
                        />
                        <span className="font-mono tabular-nums">
                          Parar gravação ({Math.floor(recordingSeconds / 60)}:
                          {String(recordingSeconds % 60).padStart(2, "0")})
                        </span>
                      </>
                    ) : dictationStatus === "reviewing" ? (
                      <>
                        <Loader2
                          className="w-4 h-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Transcrevendo e revisando...</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" aria-hidden="true" />
                        <span>Iniciar gravação por voz</span>
                      </>
                    )}
                  </button>

                  {dictationStatus === "reviewed" && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                      <CheckCheck
                        className="w-4 h-4 shrink-0"
                        aria-hidden="true"
                      />
                      Revisado e pronto para gerar áudio
                    </span>
                  )}
                </div>

                <div className="flex-1 min-h-0 flex flex-col gap-3">
                  <div className="flex-1 flex flex-col min-h-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="audio-studio-reviewed-dictation"
                        className="text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        Texto revisado (enviado para narração)
                      </label>
                      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {wordCount.toLocaleString("pt-BR")} / {MAX_AUDIO_STUDIO_WORDS.toLocaleString("pt-BR")} palavras
                      </span>
                    </div>
                    <textarea
                      id="audio-studio-reviewed-dictation"
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        if (dictationStatus === "reviewed") {
                          setDictationStatus("idle");
                        }
                      }}
                      maxLength={MAX_AUDIO_STUDIO_TEXT_LENGTH}
                      disabled={isProcessing || isDictatingOrReviewing}
                      className="w-full flex-1 min-h-[140px] p-3 text-sm leading-relaxed text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-700 rounded-lg resize-none focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60"
                    />
                  </div>

                  {rawDictationText && (
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Fala original reconhecida:
                      </span>{" "}
                      {rawDictationText}
                    </div>
                  )}
                </div>
              </div>
            )}

            {leftTab === "voice" && (
              <div className="space-y-4">
                <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Configurações de Voz (Gemini 3.8 TTS)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Escolha o idioma, uma das 12 vozes de estúdio e o estilo da narração.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="audio-studio-language"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Idioma
                  </label>
                  <select
                    id="audio-studio-language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    disabled={isProcessing || isDictatingOrReviewing}
                    className="w-full h-10 px-3 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60"
                  >
                    {SUPPORTED_AUDIO_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="audio-studio-voice"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Voz ({AUDIO_STUDIO_VOICES.length} disponíveis)
                  </label>
                  <select
                    id="audio-studio-voice"
                    value={voice}
                    onChange={(e) => setVoice(e.target.value)}
                    disabled={isProcessing}
                    className="w-full h-10 px-3 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60"
                  >
                    {AUDIO_STUDIO_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label} — {v.description}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="audio-studio-style"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Estilo de Narração
                  </label>
                  <select
                    id="audio-studio-style"
                    value={stylePreset}
                    onChange={(e) => setStylePreset(e.target.value)}
                    disabled={isProcessing}
                    className="w-full h-10 px-3 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60"
                  >
                    {AUDIO_NARRATION_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                {stylePreset === "custom" && (
                  <div>
                    <label
                      htmlFor="audio-studio-custom-style"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                    >
                      Descreva o estilo desejado
                    </label>
                    <input
                      id="audio-studio-custom-style"
                      type="text"
                      value={customStyle}
                      onChange={(e) => setCustomStyle(e.target.value)}
                      disabled={isProcessing}
                      placeholder="Ex: Tom cinematográfico pausado e inspirador"
                      className="w-full h-10 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60"
                    />
                  </div>
                )}
              </div>
            )}
            </div>
          </div>

          {/* Ação principal fixa: permanece visível sem rolar o conteúdo */}
          {leftTab === "text" && (
            <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 py-3 sm:px-5 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 hidden sm:block">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{voice} · {SUPPORTED_AUDIO_LANGUAGES.find((item) => item.code === language)?.label || language}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{AUDIO_NARRATION_STYLES.find((item) => item.id === stylePreset)?.label || "Estilo personalizado"}</p>
                </div>
                <button
                  type="submit"
                  disabled={isProcessing || isDictatingOrReviewing || text.trim().length === 0}
                  className="w-full sm:w-auto sm:min-w-[220px] h-11 px-5 bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>{step === "generating_audio" ? "Gerando áudio..." : "Criando legendas..."}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Gerar áudio e legendas</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </form>

        {/* PANEL 2: RESULT, TRANSCRIPTION, SRT & EXPORT */}
        <section
          aria-label="Painel de áudio, transcrição e exportação"
          className={`lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col md:flex-row h-[calc(100dvh-190px)] min-h-[440px] max-h-[760px] overflow-hidden ${
            mobilePanel === "output" ? "flex" : "hidden lg:flex"
          }`}
        >
          <aside
            aria-label="Navegação do painel de resultado"
            className="w-full md:w-48 shrink-0 bg-slate-50/70 dark:bg-slate-900/60 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between gap-3"
          >
            <div className="space-y-2">
              <p className="hidden md:block px-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Áudio &amp; Legendas
              </p>
              <nav className="flex md:flex-col gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setRightTab("progress")}
                  className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rightTab === "progress"
                      ? "bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 border border-transparent"
                  }`}
                >
                  <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Progresso</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("words")}
                  className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rightTab === "words"
                      ? "bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 border border-transparent"
                  }`}
                >
                  <AlignLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Palavras</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("text")}
                  className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rightTab === "text"
                      ? "bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 border border-transparent"
                  }`}
                >
                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Texto</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("srt")}
                  className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    rightTab === "srt"
                      ? "bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 border border-transparent"
                  }`}
                >
                  <Captions className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Legendas (.srt)</span>
                </button>

              </nav>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {canExport && (
                <p
                  title={`${projectTitle}.zip`}
                  className="hidden md:block text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate px-1"
                >
                  {projectTitle}.zip
                </p>
              )}

              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={!canExport || isExportingZip}
                className="w-full h-10 px-3 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
              >
                {isExportingZip ? (
                  <>
                    <Loader2
                      className="w-3.5 h-3.5 animate-spin shrink-0"
                      aria-hidden="true"
                    />
                    <span>Empacotando...</span>
                  </>
                ) : (
                  <>
                    <FileArchive
                      className="w-3.5 h-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>BAIXAR PROJETO</span>
                  </>
                )}
              </button>

              {onSendToOhona && (
                <button
                  type="button"
                  onClick={() => void handleForwardToOhona()}
                  disabled={!canExport || !transcription?.words?.length || isTransferringToOhona}
                  aria-live="polite"
                  className="w-full h-9 px-2.5 border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/60 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-300 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                >
                  {isTransferringToOhona ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  <span>{isTransferringToOhona ? "Enviando para Ohóna…" : "Criar vídeo no Ohóna"}</span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadAudio}
                  disabled={!audioBlob || isProcessing}
                  className="h-9 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center justify-center gap-1 disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Áudio</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSrt}
                  disabled={!srtContent || isProcessing}
                  className="h-9 px-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center justify-center gap-1 disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>SRT</span>
                </button>
              </div>
            </div>
          </aside>

          {/* Main Area of Panel 2 */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <AudioStudioPlayer
              key={audioUrl || "empty"}
              audioUrl={audioUrl}
              durationHint={audioDuration}
              sizeBytes={audioSizeBytes}
              onDownloadAudio={handleDownloadAudio}
              disabled={isProcessing}
              embedded
              onTimeUpdateExternal={setPlaybackTime}
            />

            <div className="flex-1 min-h-0 p-4 sm:p-5 flex flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {rightTab === "words"
                    ? "Palavras com Timestamps"
                    : rightTab === "text"
                    ? "Transcrição em Texto"
                    : rightTab === "srt"
                    ? "Arquivo de Legendas (.srt)"
                    : "Etapas do Processamento"}
                </h3>
                {transcription && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {transcription.words.length} palavras ·{" "}
                    {transcription.duration.toFixed(2)}s
                  </span>
                )}
              </div>

              {rightTab === "progress" ? (
                <div className="flex-1 overflow-y-auto studio-scroll pr-1 space-y-2.5">
                  {[
                    {
                      title: "1. Síntese de Voz (Gemini 3.8 TTS)",
                      done: Boolean(audioBlob),
                      active: step === "generating_audio",
                      detail: audioBlob
                        ? `WAV 24 kHz gerado (${audioDuration.toFixed(1)}s); ${audioChunkCount} parte(s) unidas em ordem.`
                        : `Aguardando síntese em partes de até 700 palavras (${audioChunkCount || "calculando"} parte(s)); depois os WAVs serão unidos.`,
                    },
                    {
                      title: "2. Transcrição & Alinhamento Temporal",
                      done: Boolean(transcription),
                      active: step === "transcribing",
                      detail: transcription
                        ? `${transcription.words.length} palavras alinhadas.`
                        : transcribeProgress
                        ? `Transcrevendo (${transcribeProgress})...`
                        : "Extração de timestamps individuais por palavra.",
                    },
                    {
                      title: "3. Geração de Legendas (.srt)",
                      done: Boolean(srtWordContent),
                      active: step === "creating_subtitles",
                      detail: srtWordContent
                        ? "Modos palavra-a-palavra e por frases disponíveis."
                        : "Aguardando conclusão da transcrição.",
                    },
                    {
                      title: "4. Pacote ZIP & Integração Studio",
                      done: canExport,
                      active: isExportingZip,
                      detail: canExport
                        ? `Pronto para baixar ${projectTitle}.zip ou exportar para Ohóna vídeo.`
                        : "Inclui audio.wav + legendas.srt.",
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3"
                    >
                      {item.done ? (
                        <CheckCircle2
                          className="w-4 h-4 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                          aria-hidden="true"
                        />
                      ) : item.active ? (
                        <Loader2
                          className="w-4 h-4 mt-0.5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="w-4 h-4 mt-0.5 text-slate-400 dark:text-slate-600 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : step === "generating_audio" ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
                  <Loader2
                    className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Gerando áudio com Gemini 3.8 TTS...
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                    Sintetizando narração WAV 24 kHz no idioma e estilo selecionados.
                  </p>
                </div>
              ) : step === "transcribing" || step === "creating_subtitles" ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
                  <Loader2
                    className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {statusIndicator.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                    Extraindo timestamps individuais de cada palavra para sincronização precisa.
                  </p>
                </div>
              ) : transcription ? (
                rightTab === "words" ? (
                  <div className="flex-1 overflow-y-auto studio-scroll pr-1 space-y-0.5">
                    {transcription.words.length > 0 ? (
                      transcription.words.map((w, idx) => {
                        const isActiveWord = idx === activeWordIndex;
                        return (
                          <div
                            key={`${idx}-${w.start}-${w.word}`}
                            className={`flex items-baseline gap-4 text-sm py-1.5 px-2 rounded-md border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 transition-colors ${
                              isActiveWord
                                ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                            }`}
                          >
                            <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                              {formatWordTime(w.start)}
                            </span>
                            <span
                              className={`font-medium ${
                                isActiveWord
                                  ? "text-indigo-700 dark:text-indigo-300 font-semibold"
                                  : "text-slate-900 dark:text-slate-100"
                              }`}
                            >
                              {w.word}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                        Nenhuma palavra com timestamp retornada.
                      </p>
                    )}
                  </div>
                ) : rightTab === "text" ? (
                  <div className="flex-1 overflow-y-auto studio-scroll pr-1 space-y-4">
                    <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {transcription.text || "Nenhum texto reconhecido."}
                    </p>
                    {transcription.segments.length > 0 && (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1.5">
                        {transcription.segments.map((seg) => (
                          <div
                            key={seg.id}
                            className="flex items-baseline gap-3 text-xs py-1.5 border-b border-slate-50 dark:border-slate-800/70 last:border-b-0"
                          >
                            <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                              {formatSegmentTime(seg.start)} →{" "}
                              {formatSegmentTime(seg.end)}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                              {seg.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Granularidade SRT:
                        </span>
                        <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                          <button
                            type="button"
                            onClick={() => setSrtMode("word")}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                              srtMode === "word"
                                ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                            }`}
                          >
                            Palavra por palavra
                          </button>
                          <button
                            type="button"
                            onClick={() => setSrtMode("segment")}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                              srtMode === "segment"
                                ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                            }`}
                          >
                            Por frases
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopySrt()}
                        disabled={!srtContent}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                      >
                        {copiedSrt ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar SRT</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="flex-1 min-h-0 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap overflow-y-auto studio-scroll">
                      {srtContent || "Nenhuma legenda gerada."}
                    </pre>
                  </div>
                )
              ) : step === "error" && errorMessage ? (
                <div className="flex-1 flex flex-col items-center justify-center px-4 py-6">
                  <div className="w-full max-w-md rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 p-4 sm:p-5 space-y-3 text-left">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <h4 className="text-sm font-semibold text-red-900 dark:text-red-200">
                          {audioBlob
                            ? "Falha ao transcrever o áudio"
                            : "Erro no processamento"}
                        </h4>
                        <p className="text-xs sm:text-sm text-red-800 dark:text-red-300 break-words whitespace-pre-wrap leading-relaxed">
                          {errorMessage}
                        </p>
                      </div>
                    </div>
                    {audioBlob && (
                      <div className="pt-2 border-t border-red-200/70 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-red-700 dark:text-red-300">
                          O áudio WAV foi gerado e pode ser ouvido ou baixado acima.
                        </span>
                        <button
                          type="button"
                          onClick={handleRetryTranscription}
                          disabled={isProcessing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                          <span>Tentar transcrever novamente</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 px-4">
                  Gere um áudio para visualizar a transcrição palavra por palavra, editar as legendas SRT e baixar o projeto ZIP.
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
