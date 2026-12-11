"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download, FileArchive, FileAudio, FileText, Loader2, Mic, Pause, Play,
  Sparkles, Square, Upload, Video,
} from "lucide-react";
import { IDIOMAS } from "@/lib/types";
import {
  extractAudioAndSrtFromZip,
  getWavDurationSeconds,
  inferAudioMimeType,
  parseSrtToWords,
  WHITEBOARD_AUDIO_EXTENSIONS,
  wordsToSrt,
  type WhiteboardWord,
} from "@/lib/whiteboard/srt";
import { audioBufferToCompactWavBytes } from "@/lib/whiteboard/trilhas-synth";

type SourceMode = "zip" | "audio" | "mic";
type Word = WhiteboardWord;

async function decodeAudio(bytes: Uint8Array): Promise<AudioBuffer> {
  const AudioCtx = window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(bytes.slice().buffer);
  } finally {
    void ctx.close().catch(() => {});
  }
}

function downloadFile(name: string, value: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
}

function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

export default function KineticTypographyWorkspace() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const wordsRef = useRef<Word[]>([]);

  const [sourceMode, setSourceMode] = useState<SourceMode>("zip");
  const [idioma, setIdioma] = useState("Português (Brasil)");
  const [audioUrl, setAudioUrl] = useState("");
  const [audioName, setAudioName] = useState("");
  const [audioMime, setAudioMime] = useState("");
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [srtName, setSrtName] = useState("");
  const [srtText, setSrtText] = useState("");
  const [words, setWords] = useState<Word[]>([]);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [colorOne, setColorOne] = useState("#A78BFA");
  const [colorTwo, setColorTwo] = useState("#22D3EE");
  const [colorThree, setColorThree] = useState("#F9A8D4");
  const [useGradient, setUseGradient] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { wordsRef.current = words; }, [words]);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [audioUrl]);

  const render = useCallback((time: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const W = canvas.width, H = canvas.height;
    const activeIndex = wordsRef.current.findIndex((word) => time >= word.ini && time < word.fim);
    const active = activeIndex >= 0 ? wordsRef.current[activeIndex] : undefined;
    const previous = wordsRef.current.filter((word) => word.fim <= time).slice(-3).map((word) => word.w).join(" ");
    const progress = active ? Math.min(1, Math.max(0, (time - active.ini) / Math.max(.08, active.fim - active.ini))) : 0;
    const palette = [colorOne, colorTwo, colorThree];
    ctx.fillStyle = "#050505";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#F2F2F2";
    ctx.font = "700 30px monospace";
    ctx.fillText("IDEIA / EM MOVIMENTO", 76, 110);
    ctx.fillText(String(Math.floor(time)).padStart(2, "0") + "s", W - 150, 110);
    ctx.fillStyle = colorTwo;
    ctx.fillRect(76, 145, Math.max(0, (W - 152) * (duration ? time / duration : 0)), 9);
    ctx.fillStyle = "#777777";
    ctx.font = "500 46px Arial";
    ctx.fillText(previous.toUpperCase().slice(-34), 76, H * .36);
    if (active) {
      const word = active.w.toUpperCase();
      const maxWidth = W - 110;
      let size = 300;
      ctx.font = `900 ${size}px "Arial Black", "Helvetica Neue", sans-serif`;
      while (ctx.measureText(word).width > maxWidth && size > 100) {
        size -= 8;
        ctx.font = `900 ${size}px "Arial Black", "Helvetica Neue", sans-serif`;
      }
      ctx.save();
      ctx.translate(W / 2, H * .53);
      ctx.scale(.78 + .22 * Math.min(1, progress * 2.5), .78 + .22 * Math.min(1, progress * 2.5));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (useGradient) {
        const gradient = ctx.createLinearGradient(-maxWidth * .42, 0, maxWidth * .42, 0);
        gradient.addColorStop(0, colorOne);
        gradient.addColorStop(.5, colorTwo);
        gradient.addColorStop(1, colorThree);
        ctx.fillStyle = gradient;
      } else {
        ctx.fillStyle = palette[Math.max(0, activeIndex) % palette.length];
      }
      ctx.fillText(word, 0, 0);
      ctx.restore();
    }
    if (captions && active) {
      ctx.fillStyle = "#F2F2F2";
      ctx.font = "700 42px Arial";
      ctx.textAlign = "center";
      ctx.fillText(active.w, W / 2, H - 170);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = "#FF3B30";
    ctx.fillRect(76, H - 105, 110, 8);
    ctx.fillStyle = "#F2F2F2";
    ctx.font = "700 28px monospace";
    ctx.fillText("KINETIC TYPE / ARTIGOAI", 76, H - 48);
  }, [captions, duration, colorOne, colorTwo, colorThree, useGradient]);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const t = audioRef.current?.currentTime ?? current;
      render(t);
      if (playing) rafRef.current = requestAnimationFrame(tick);
    };
    tick();
    return () => { alive = false; if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [render, playing, current]);

  const transcribe = useCallback(async (
    bytes: Uint8Array,
    filename: string,
    mime: string,
    knownDuration: number,
    decodedBuffer: AudioBuffer | null,
  ) => {
    setBusy(true);
    setError("");
    setStatus("A gerar legendas e tempos por palavra...");
    try {
      let uploadBytes = bytes;
      let uploadFilename = filename;
      let uploadMime = mime;
      if (bytes.length > 1_200_000 && decodedBuffer) {
        try {
          uploadBytes = audioBufferToCompactWavBytes(decodedBuffer, 16000);
          uploadFilename = "locucao-16k.wav";
          uploadMime = "audio/wav";
        } catch { /* envia o original se a compressão local falhar */ }
      }
      const file = new File([new Uint8Array(uploadBytes)], uploadFilename, { type: uploadMime });
      const form = new FormData();
      form.append("file", file);
      form.append("idioma", idioma);
      if (knownDuration > 0) form.append("durationSeconds", String(knownDuration));
      const response = await fetch("/api/whiteboard/transcribe", {
        method: "POST", body: form, signal: AbortSignal.timeout(55000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erro || "Não foi possível transcrever o áudio.");
      const nextWords = Array.isArray(data.words) ? data.words as Word[] : [];
      if (!nextWords.length) throw new Error("A transcrição não retornou tempos por palavra. Verifique se o áudio contém fala.");
      const nextSrt = typeof data.srtText === "string" ? data.srtText : wordsToSrt(nextWords);
      setWords(nextWords);
      setSrtText(nextSrt);
      setSrtName("legendas-ia.srt");
      const nextDuration = knownDuration > 0 ? knownDuration : Number(data.duration) || nextWords[nextWords.length - 1].fim;
      setDuration(nextDuration);
      setStatus(`Legendas sincronizadas: ${nextWords.length} palavras · ${nextDuration.toFixed(1)}s.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao gerar legendas.");
      setStatus("");
    } finally { setBusy(false); }
  }, [idioma]);

  const loadAudioPayload = useCallback(async (params: {
    bytes: Uint8Array; filename: string; mime: string;
    srtContent?: string | null; srtFilename?: string | null;
  }) => {
    setError("");
    setStatus("A preparar áudio...");
    if (!params.bytes.length) { setError("O arquivo de áudio está vazio."); return; }
    if (params.bytes.length > 24 * 1024 * 1024) { setError("O áudio excede o limite de 24 MB."); return; }

    const bytes = new Uint8Array(params.bytes);
    const mime = params.mime || inferAudioMimeType(params.filename);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setAudioUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
    setAudioName(params.filename);
    setAudioMime(mime);
    setAudioBytes(bytes);
    setCurrent(0);
    setPlaying(false);

    let detectedDuration = getWavDurationSeconds(bytes) ?? 0;
    let decoded: AudioBuffer | null = null;
    try {
      decoded = await decodeAudio(bytes);
      if (decoded.duration > 0) detectedDuration = decoded.duration;
    } catch { /* alguns formatos não são descodificáveis pelo navegador */ }
    setDuration(detectedDuration);

    if (params.srtContent?.trim()) {
      const parsed = parseSrtToWords(params.srtContent, detectedDuration || undefined);
      if (!parsed.length) { setError("O ZIP contém um .srt sem timestamps válidos."); setStatus(""); return; }
      setWords(parsed);
      setSrtText(params.srtContent);
      setSrtName(params.srtFilename || "legendas.srt");
      const finalDuration = detectedDuration || parsed[parsed.length - 1].fim;
      setDuration(finalDuration);
      setStatus(`Pacote carregado: áudio + ${parsed.length} palavras sincronizadas.`);
      return;
    }

    setWords([]);
    setSrtText("");
    setSrtName("");
    await transcribe(bytes, params.filename, mime, detectedDuration, decoded);
  }, [transcribe]);

  const handleZipUpload = async (file?: File) => {
    if (!file) return;
    setError("");
    setStatus("A extrair áudio e legendas do ZIP...");
    try {
      const extracted = extractAudioAndSrtFromZip(new Uint8Array(await file.arrayBuffer()));
      await loadAudioPayload({
        bytes: extracted.audioBytes,
        filename: extracted.audioFilename,
        mime: extracted.audioMime,
        srtContent: extracted.srtText,
        srtFilename: extracted.srtFilename,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível abrir o ZIP.");
      setStatus("");
    }
  };

  const handleAudioUpload = async (file?: File) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!WHITEBOARD_AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith("audio/")) {
      setError("Formato não suportado. Use MP3, WAV, M4A, OGG, OPUS, AAC, FLAC ou WEBM.");
      return;
    }
    await loadAudioPayload({
      bytes: new Uint8Array(await file.arrayBuffer()),
      filename: file.name,
      mime: file.type || inferAudioMimeType(file.name),
    });
  };

  const startRecording = async () => {
    if (recording) return;
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("A gravação não é suportada neste navegador.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      setRecordingSec(0);
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        if (recTimerRef.current) window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecording(false);
        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const ext = actualMime.includes("mp4") ? "m4a" : actualMime.includes("ogg") ? "ogg" : "webm";
        void new Blob(chunksRef.current, { type: actualMime }).arrayBuffer().then((buffer) =>
          loadAudioPayload({
            bytes: new Uint8Array(buffer),
            filename: `locucao-microfone.${ext}`,
            mime: actualMime,
          })
        );
      };
      recorder.start(250);
      setRecording(true);
      recTimerRef.current = window.setInterval(() => setRecordingSec((value) => value + 1), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível aceder ao microfone. Verifique as permissões.");
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  };

  const loadSrt = async (file?: File) => {
    if (!file) return;
    const value = await file.text();
    const parsed = parseSrtToWords(value, duration || undefined);
    if (!parsed.length) { setError("O SRT não contém timestamps válidos."); return; }
    setSrtText(value);
    setSrtName(file.name);
    setWords(parsed);
    setError("");
    setStatus(`Legenda carregada: ${parsed.length} palavras.`);
  };

  const downloadSrt = () => {
    if (words.length) downloadFile(srtName || "legendas-kinetic.srt", srtText || wordsToSrt(words), "text/plain;charset=utf-8");
  };

  const exportVideo = async () => {
    const canvas = canvasRef.current, audio = audioRef.current;
    if (!canvas || !audio || !audioUrl) return;
    const audioWithCapture = audio as HTMLAudioElement & { captureStream?: () => MediaStream };
    if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined" || typeof audioWithCapture.captureStream !== "function") {
      setError("Este navegador não oferece gravação sincronizada. Use Chrome atualizado.");
      return;
    }
    setExporting(true); setError("");
    try {
      audio.pause(); audio.currentTime = 0;
      const canvasStream = canvas.captureStream(30);
      const audioStream = audioWithCapture.captureStream();
      const stream = new MediaStream([...canvasStream.getVideoTracks(), ...audioStream.getAudioTracks()]);
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((x) => MediaRecorder.isTypeSupported(x));
      if (!mime) throw new Error("Formato WebM não suportado neste navegador.");
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("Falha ao gravar o vídeo."));
      });
      render(0);
      recorder.start(500);
      await audio.play();
      await new Promise<void>((resolve) => { audio.onended = () => resolve(); });
      recorder.stop();
      await finished;
      downloadFile("kinetic-typography.webm", new Blob(chunks, { type: mime }), "video/webm");
      audio.currentTime = 0; setCurrent(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível exportar.");
    } finally { setExporting(false); }
  };

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl || !words.length) return;
    if (audio.paused) { if (audio.ended) audio.currentTime = 0; await audio.play(); setPlaying(true); }
    else { audio.pause(); setPlaying(false); }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-lime-500" /><h2 className="text-lg font-black">Kinetic Typography</h2></div>
          <p className="mt-1 text-xs text-slate-500">Palavras em movimento sincronizadas com a locução.</p>
        </div>
        <span className="rounded-full bg-lime-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-lime-900">Motor 02</span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex justify-center rounded-xl bg-[#171717] p-3">
          <canvas ref={canvasRef} width={1080} height={1920} className="max-h-[620px] w-auto max-w-full rounded-lg" />
        </div>

        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <h3 className="text-sm font-bold">1. Locução & legendas</h3>
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {([
                { id: "zip", label: "ZIP", icon: FileArchive },
                { id: "audio", label: "Áudio", icon: FileAudio },
                { id: "mic", label: "Falar", icon: Mic },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                return <button key={tab.id} type="button" onClick={() => setSourceMode(tab.id)} className={`flex flex-col items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-semibold ${sourceMode === tab.id ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300" : "text-slate-600 dark:text-slate-300"}`}><Icon className="h-4 w-4" />{tab.label}</button>;
              })}
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Idioma da locução</label>
              <select value={idioma} onChange={(e) => setIdioma(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900">
                {IDIOMAS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            {sourceMode === "zip" && (
              <label className="mt-3 flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900/60">
                <Upload className="h-6 w-6 text-indigo-600" />
                <b className="mt-2 text-xs">Enviar pacote ZIP</b>
                <span className="mt-1 text-[10px] text-slate-500">Áudio + SRT opcional. Se não houver SRT, a IA cria as legendas e os tempos.</span>
                <input type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void handleZipUpload(file); }} />
              </label>
            )}
            {sourceMode === "audio" && (
              <div className="mt-3 space-y-2">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs dark:border-slate-700">
                  <span className="flex min-w-0 items-center gap-2"><FileAudio className="h-4 w-4 shrink-0 text-indigo-600" /><span className="truncate">{audioName || "Selecionar áudio MP3/WAV/M4A..."}</span></span>
                  <span className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white">Escolher</span>
                  <input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void handleAudioUpload(file); }} />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                  <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0" /><span className="truncate">{srtName || "Enviar SRT (opcional)"}</span></span>
                  <span className="shrink-0 font-semibold text-indigo-600">Carregar SRT</span>
                  <input type="file" accept=".srt,text/plain" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void loadSrt(file); }} />
                </label>
                {audioBytes && <button type="button" disabled={busy} onClick={() => { void transcribe(audioBytes, audioName, audioMime, duration, null); }} className="w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300">{busy ? "A transcrever..." : "Gerar / atualizar legendas com IA"}</button>}
              </div>
            )}
            {sourceMode === "mic" && (
              <div className="mt-3 flex flex-col items-center gap-3 rounded-xl bg-slate-50 p-4 text-center dark:bg-slate-900/60">
                <p className="text-xs text-slate-600 dark:text-slate-300">{recording ? `Gravando... ${formatTime(recordingSec)}` : "Fale diretamente no microfone. Ao parar, a IA gera a legenda sincronizada."}</p>
                {!recording ? <button type="button" onClick={() => void startRecording()} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white"><Mic className="h-4 w-4" />Iniciar gravação</button> : <button type="button" onClick={stopRecording} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white dark:bg-white dark:text-slate-900"><Square className="h-3.5 w-3.5 fill-current" />Parar e transcrever</button>}
              </div>
            )}
            {audioUrl && (
              <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] dark:bg-slate-900/70">
                <div className="flex flex-wrap justify-between gap-2"><b className="max-w-[65%] truncate">{audioName}</b><span>{duration.toFixed(1)}s · {words.length} palavras</span></div>
                {words.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{words.slice(0, 10).map((word, i) => <span key={i} className="rounded bg-white px-1.5 py-1 text-[10px] dark:bg-slate-800">{word.w}</span>)}{words.length > 10 && <span className="px-1 text-slate-500">+{words.length - 10}</span>}</div>}
                <div className="mt-2 flex flex-wrap gap-3">
                  {words.length > 0 && <button type="button" onClick={downloadSrt} className="font-semibold text-indigo-600 dark:text-indigo-400">Baixar SRT</button>}
                  <button type="button" onClick={() => downloadFile(audioName || "locucao", new Uint8Array(audioBytes || []).buffer, audioMime || "audio/mpeg")} className="font-semibold text-slate-600 dark:text-slate-300">Baixar áudio</button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">2. Cores da tipografia</h3>
              <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={useGradient} onChange={(e) => setUseGradient(e.target.checked)} />Gradiente</label>
            </div>
            <p className="mt-1 text-[10px] text-slate-500">A tela permanece preta. Escolha três cores para alternar entre palavras ou criar um gradiente.</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { label: "Cor 1", value: colorOne, set: setColorOne },
                { label: "Cor 2", value: colorTwo, set: setColorTwo },
                { label: "Cor 3", value: colorThree, set: setColorThree },
              ].map((color) => (
                <label key={color.label} className="flex min-w-0 flex-col items-center gap-1 rounded-lg bg-slate-50 p-2 text-[10px] font-semibold dark:bg-slate-900">
                  <input aria-label={color.label} type="color" value={color.value} onChange={(e) => color.set(e.target.value)} className="h-9 w-full cursor-pointer rounded border-0 bg-transparent" />
                  {color.label}
                </label>
              ))}
            </div>
            <div className="mt-2 h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${colorOne}, ${colorTwo}, ${colorThree})` }} />
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />Mostrar legenda no vídeo</label>
          <button onClick={() => void exportVideo()} disabled={!audioUrl || !words.length || exporting || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-400 px-3 py-3 text-sm font-black text-black disabled:opacity-40">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}Exportar vídeo WebM</button>
          {status && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{status}</p>}
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
          <p className="text-[10px] leading-relaxed text-slate-500">A exportação gera WebM no navegador. A conversão para MP4 exige uma etapa adicional com FFmpeg.</p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void togglePlay()} disabled={!audioUrl || !words.length} className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{playing ? "Pausar" : "Reproduzir"}</button>
          <span className="font-mono text-xs text-slate-500">{formatTime(current)} / {formatTime(duration)}</span>
          <input aria-label="Posição da reprodução" type="range" min="0" max={Math.max(duration, .1)} step=".05" value={current} onChange={(e) => { const t = Number(e.target.value); if (audioRef.current) audioRef.current.currentTime = t; setCurrent(t); render(t); }} className="min-w-[130px] flex-1" />
        </div>
      </div>
      {audioUrl && <audio ref={audioRef} src={audioUrl} onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)} onEnded={() => setPlaying(false)} className="hidden" />}
    </section>
  );
}
