"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines, BrainCircuit, Clock3, Download, FileArchive, FileAudio,
  Film, Loader2, Pause, Play, Sparkles, Upload, Video,
} from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
import { IDIOMAS, type PlanoGeracao } from "@/lib/types";
import {
  buildWhiteboardPlayerHtml,
  bytesToBase64,
} from "@/lib/whiteboard/engine";
import {
  extractAudioAndSrtFromZip, inferAudioMimeType, parseSrtToWords,
  WHITEBOARD_AUDIO_EXTENSIONS, type WhiteboardWord,
} from "@/lib/whiteboard/srt";

type Scene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "whiteboard";
  narration: string;
  visualGoal: string;
  kineticText: string;
  whiteboardVisual: string;
  transition: "cut" | "fade" | "wipe";
  reason: string;
};
type Transcription = { words?: WhiteboardWord[]; duration?: number; srtText?: string };
type PlanResponse = { scenes?: Scene[]; durationSeconds?: number; provider?: string; model?: string };
type WhiteboardResponse = {
  scenesCode?: string;
  plan?: { scenes?: unknown[] };
  provedor?: string;
  modelo?: string;
};
type HybridVideoWorkspaceProps = {
  idiomaPadrao?: string;
  planoGeracao?: PlanoGeracao;
};

const stamp = (value: number) => {
  const m = Math.floor(value / 60);
  return `${m}:${(value % 60).toFixed(1).padStart(4, "0")}`;
};
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export default function HybridVideoWorkspace({
  idiomaPadrao = "Português (Brasil)",
  planoGeracao = "free",
}: HybridVideoWorkspaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const whiteboardFrameRef = useRef<HTMLIFrameElement>(null);
  const animationRef = useRef<number | null>(null);
  const scenesRef = useRef<Scene[]>([]);
  const wordsRef = useRef<WhiteboardWord[]>([]);
  const durationRef = useRef(0);

  const [idioma, setIdioma] = useState(idiomaPadrao);
  const [audio, setAudio] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [audioMime, setAudioMime] = useState("audio/mpeg");
  const [words, setWords] = useState<WhiteboardWord[]>([]);
  const [duration, setDuration] = useState(0);
  const [notes, setNotes] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [whiteboardHtml, setWhiteboardHtml] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoMime, setVideoMime] = useState("");

  useEffect(() => { scenesRef.current = scenes; }, [scenes]);
  useEffect(() => { wordsRef.current = words; }, [words]);
  useEffect(() => { durationRef.current = duration; }, [duration]);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
  }, [audioUrl, videoUrl]);

  const activeSceneAt = useCallback((time: number) => {
    const list = scenesRef.current;
    const index = list.findIndex((scene, i) =>
      time >= scene.startTime && (time < scene.endTime || i === list.length - 1 && time <= scene.endTime)
    );
    return Math.max(0, index);
  }, []);

  const drawKinetic = useCallback((ctx: CanvasRenderingContext2D, time: number, scene: Scene) => {
    const W = 1080, H = 1920;
    const wordIndex = wordsRef.current.findIndex(word => time >= word.ini && time < word.fim);
    const active = wordIndex >= 0 ? wordsRef.current[wordIndex] : undefined;
    const previous = wordsRef.current.filter(word => word.fim <= time).slice(-4).map(word => word.w).join(" ");
    const progress = active ? clamp((time - active.ini) / Math.max(.08, active.fim - active.ini), 0, 1) : 0;
    const colors = ["#A78BFA", "#22D3EE", "#F9A8D4"];

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#09090F");
    bg.addColorStop(.55, "#17132A");
    bg.addColorStop(1, "#050505");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#E5E7EB";
    ctx.font = "700 30px monospace";
    ctx.textAlign = "left";
    ctx.fillText("IDEIA / EM MOVIMENTO", 76, 110);
    ctx.textAlign = "right";
    ctx.fillText(`${Math.floor(time).toString().padStart(2, "0")}s`, W - 76, 110);
    ctx.fillStyle = "#303044";
    ctx.fillRect(76, 145, W - 152, 8);
    ctx.fillStyle = "#22D3EE";
    ctx.fillRect(76, 145, (W - 152) * clamp(time / Math.max(1, durationRef.current), 0, 1), 8);

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(255,255,255,.48)";
    ctx.font = "500 44px Arial";
    ctx.fillText(previous.toUpperCase().slice(-38), 76, H * .34);

    const phrase = (scene.kineticText || scene.narration).trim().toUpperCase();
    const text = phrase.length > 58 ? phrase.slice(0, 55) + "…" : phrase;
    ctx.save();
    ctx.translate(W / 2, H * .51);
    const pop = .92 + .08 * Math.min(1, progress * 2.5);
    ctx.scale(pop, pop);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = text.length > 28 ? 112 : text.length > 17 ? 150 : 205;
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    while (ctx.measureText(text).width > W - 130 && size > 66) {
      size -= 6;
      ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    }
    const gradient = ctx.createLinearGradient(-W * .42, 0, W * .42, 0);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(.5, colors[1]);
    gradient.addColorStop(1, colors[2]);
    ctx.shadowColor = "rgba(34,211,238,.25)";
    ctx.shadowBlur = 32;
    ctx.fillStyle = gradient;
    ctx.fillText(text, 0, 0, W - 120);
    ctx.restore();

    if (active) {
      ctx.fillStyle = "#F8FAFC";
      ctx.font = "700 44px Arial";
      ctx.textAlign = "center";
      ctx.fillText(active.w, W / 2, H - 180);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#22D3EE";
    ctx.fillRect(76, H - 105, 110, 8);
    ctx.fillStyle = "#F2F2F2";
    ctx.font = "700 28px monospace";
    ctx.fillText("KINETIC TYPOGRAPHY", 76, H - 48);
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
      const frame = whiteboardFrameRef.current;
      const frameWindow = frame?.contentWindow as (Window & { render?: (time: number) => void }) | null;
      const sourceCanvas = frame?.contentDocument?.getElementById("cv") as HTMLCanvasElement | null;
      if (frameWindow?.render && sourceCanvas) {
        frameWindow.render(t);
        ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
      } else {
        ctx.fillStyle = "#EAF1FB";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#172554";
        ctx.font = "bold 48px Arial";
        ctx.textAlign = "center";
        ctx.fillText("A preparar o motor Whiteboard…", 540, 960);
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
        if (scene.engine === "kinetic") {
          const previous = list[index - 1];
          if (previous.engine === "whiteboard") {
            const frame = whiteboardFrameRef.current;
            const source = frame?.contentDocument?.getElementById("cv") as HTMLCanvasElement | null;
            const fw = frame?.contentWindow as (Window & { render?: (time: number) => void }) | null;
            if (source && fw?.render) { fw.render(Math.max(0, scene.startTime - .03)); ctx.drawImage(source, 0, 0, canvas.width, canvas.height); }
          } else drawKinetic(ctx, Math.max(0, scene.startTime - .03), previous);
        }
        ctx.restore();
      }
    }
  }, [activeSceneAt, drawKinetic]);

  const loadAudio = useCallback(async (file: File, suppliedSrt?: string) => {
    setError("");
    setStatus("A preparar o áudio e as legendas…");
    setScenes([]);
    setWhiteboardHtml("");
    setVideoUrl(old => { if (old) URL.revokeObjectURL(old); return ""; });
    if (file.size > 24 * 1024 * 1024) throw new Error("O áudio excede o limite de 24 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || inferAudioMimeType(file.name);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setAudioUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
    setAudio(file);
    setAudioBytes(bytes);
    setAudioMime(mime);

    if (suppliedSrt?.trim()) {
      const parsed = parseSrtToWords(suppliedSrt);
      if (!parsed.length) throw new Error("O SRT não contém timestamps válidos.");
      setWords(parsed);
      setDuration(parsed[parsed.length - 1].fim);
      setStatus(`Áudio e legenda carregados: ${parsed.length} palavras sincronizadas.`);
      return;
    }

    const form = new FormData();
    form.append("file", new File([bytes], file.name, { type: mime }));
    form.append("idioma", idioma);
    const response = await fetch("/api/whiteboard/transcribe", {
      method: "POST", body: form, signal: AbortSignal.timeout(55_000),
    });
    const parsed = await parseApiJsonResponse<Transcription>(response);
    if (!parsed.ok || !parsed.data?.words?.length) {
      throw new Error(parsed.errorMessage || "Não foi possível transcrever o áudio.");
    }
    const nextWords = parsed.data.words;
    setWords(nextWords);
    setDuration(Number(parsed.data.duration) || nextWords[nextWords.length - 1].fim);
    setStatus(`Transcrição concluída: ${nextWords.length} palavras sincronizadas.`);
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

  async function createVideo() {
    if (!audio || !audioBytes || !words.length || duration <= 0) return;
    setBusy(true);
    setError("");
    setStatus("A IA está a dirigir as cenas e a preparar os dois renderizadores…");
    try {
      const planResponse = await fetch("/api/hybrid/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ words, durationSeconds: duration, idioma, styleNotes: notes }),
        signal: AbortSignal.timeout(45_000),
      });
      const planParsed = await parseApiJsonResponse<PlanResponse>(planResponse);
      if (!planParsed.ok || !planParsed.data?.scenes?.length) {
        throw new Error(planParsed.errorMessage || "Não foi possível criar a direção visual.");
      }
      const nextScenes = planParsed.data.scenes;
      setScenes(nextScenes);
      setProvider([planParsed.data.provider, planParsed.data.model].filter(Boolean).join(" · "));

      if (nextScenes.some(scene => scene.engine === "whiteboard")) {
        setStatus("A gerar o storyboard Whiteboard com o motor original…");
        const whiteboardResponse = await fetch("/api/whiteboard/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            words, durationSeconds: duration,
            topicHint: audio.name.replace(/\.[^.]+$/, ""),
            idioma, styleNotes: notes, plano: planoGeracao,
          }),
          signal: AbortSignal.timeout(60_000),
        });
        const whiteboardParsed = await parseApiJsonResponse<WhiteboardResponse>(whiteboardResponse);
        if (!whiteboardParsed.ok || !whiteboardParsed.data?.scenesCode) {
          throw new Error(whiteboardParsed.errorMessage || "O motor Whiteboard não conseguiu gerar as cenas.");
        }
        const html = buildWhiteboardPlayerHtml({
          title: audio.name.replace(/\.[^.]+$/, "") || "Vídeo híbrido",
          slug: "video-hibrido",
          durationSeconds: duration,
          words,
          audioBase64: bytesToBase64(audioBytes),
          scenesCode: whiteboardParsed.data.scenesCode,
          trackNumber: 0,
          theme: "dark",
        });
        setWhiteboardHtml(html);
      } else {
        setWhiteboardHtml("");
      }
      setCurrent(0);
      setStatus("Os dois motores foram preparados. A pré-visualização e a exportação estão prontas.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao criar o vídeo híbrido.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!scenes.length) return;
    renderFrame(current);
  }, [scenes, current, renderFrame, whiteboardHtml]);

  useEffect(() => {
    if (!playing) return;
    const tick = () => {
      const time = audioRef.current?.currentTime ?? 0;
      setCurrent(time);
      renderFrame(time);
      if (audioRef.current && !audioRef.current.paused && time < durationRef.current) {
        animationRef.current = requestAnimationFrame(tick);
      } else {
        setPlaying(false);
      }
    };
    animationRef.current = requestAnimationFrame(tick);
    return () => { if (animationRef.current) cancelAnimationFrame(animationRef.current); };
  }, [playing, renderFrame]);

  function updateScene(index: number, patch: Partial<Scene>) {
    setScenes(currentList => currentList.map((scene, i) => i === index ? { ...scene, ...patch } : scene));
  }

  async function togglePlayback() {
    const audioElement = audioRef.current;
    if (!audioElement || !scenes.length) return;
    if (audioElement.paused) {
      if (audioElement.ended) audioElement.currentTime = 0;
      await audioElement.play();
      setPlaying(true);
    } else {
      audioElement.pause();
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
    setExporting(true);
    setError("");
    try {
      audioElement.pause();
      audioElement.currentTime = 0;
      renderFrame(0);
      const videoStream = canvas.captureStream(30);
      const audioStream = audioElement.captureStream();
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
      await audioElement.play();
      setPlaying(true);
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("A exportação excedeu o tempo esperado.")), Math.max(90_000, (duration + 30) * 1000));
        audioElement.onended = () => { window.clearTimeout(timeout); resolve(); };
      });
      recorder.stop();
      await finished;
      const type = mime.includes("mp4") ? "video/mp4" : "video/webm";
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      setVideoUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
      setVideoMime(type);
      setStatus(`Vídeo híbrido exportado: ${duration.toFixed(1)} segundos · ${type.includes("mp4") ? "MP4" : "WebM"}.`);
      audioElement.currentTime = 0;
      setCurrent(0);
      renderFrame(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível exportar o vídeo.");
    } finally {
      setPlaying(false);
      setExporting(false);
      if (audioElement) audioElement.pause();
    }
  }

  const whiteboardFrame = useMemo(() => whiteboardHtml, [whiteboardHtml]);

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-6 w-6 text-violet-500" />
          <div><h2 className="text-lg font-black">Hybrid Video Engine</h2><p className="text-xs text-slate-500">Renderização contínua com Kinetic Typography + Whiteboard.</p></div>
        </div>
        <span className="rounded-full bg-violet-100 px-3 py-1 text-[10px] font-bold uppercase text-violet-800 dark:bg-violet-950 dark:text-violet-200">Motor 03 · Híbrido</span>
      </header>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm font-bold"><AudioLines className="h-4 w-4 text-indigo-500" /> Narração e sincronização</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><FileAudio className="h-4 w-4" /> Enviar áudio<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f); }} /></label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><FileArchive className="h-4 w-4" /> Enviar ZIP<input type="file" accept=".zip,application/zip" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f,"zip"); }} /></label>
          </div>
          <label className="block text-[11px] text-slate-500">Idioma<select value={idioma} onChange={e=>setIdioma(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900">{IDIOMAS.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
          {audio && <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900"><b>{audio.name}</b><span className="ml-2 text-slate-500">{stamp(duration)} · {words.length} palavras</span></div>}
          <label className="block text-[11px] text-slate-500">Orientação visual<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} placeholder="Ex.: cinematográfico, cores fortes, ritmo moderado…" className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900" /></label>
          <button type="button" onClick={()=>void createVideo()} disabled={!words.length || busy || exporting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-black text-white disabled:opacity-40">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>} Gerar vídeo híbrido</button>
        </div>

        <aside className="space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-900/70">
          <h3 className="text-sm font-bold">Renderização por cena</h3>
          <div className="rounded-lg border border-violet-200 bg-white p-3 dark:border-violet-900 dark:bg-slate-950"><b className="text-xs text-violet-700 dark:text-violet-300">Kinetic Typography</b><p className="mt-1 text-[11px] text-slate-500">Tipografia animada, palavras sincronizadas e frases de impacto.</p></div>
          <div className="rounded-lg border border-sky-200 bg-white p-3 dark:border-sky-900 dark:bg-slate-950"><b className="text-xs text-sky-700 dark:text-sky-300">Whiteboard</b><p className="mt-1 text-[11px] text-slate-500">Storyboard desenhado pelo motor Whiteboard original.</p></div>
          <p className="text-[10px] leading-relaxed text-slate-500">A composição mantém uma única linha temporal e uma única faixa de áudio. A exportação grava os dois motores no mesmo vídeo.</p>
        </aside>
      </div>

      {status && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{status}{provider ? ` · Direção IA: ${provider}` : ""}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {scenes.length > 0 && (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-2">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-black dark:border-slate-800">
              <canvas ref={canvasRef} width={1080} height={1920} className="mx-auto max-h-[72dvh] w-auto max-w-full" />
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <button type="button" onClick={()=>void togglePlayback()} className="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white dark:bg-white dark:text-black">{playing?<Pause className="h-4 w-4"/>:<Play className="h-4 w-4"/>}{playing?"Pausar":"Pré-visualizar"}</button>
              <span className="font-mono text-[11px] text-slate-500">{stamp(current)} / {stamp(duration)}</span>
              <input aria-label="Posição do vídeo" type="range" min="0" max={Math.max(.1,duration)} step=".05" value={current} onChange={e=>{const t=Number(e.target.value);if(audioRef.current)audioRef.current.currentTime=t;setCurrent(t);renderFrame(t);}} className="min-w-[120px] flex-1"/>
              <button type="button" onClick={()=>void exportVideo()} disabled={exporting || busy} className="flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40">{exporting?<Loader2 className="h-4 w-4 animate-spin"/>:<Video className="h-4 w-4"/>}{exporting?"A exportar…":"Exportar vídeo"}</button>
            </div>
            {videoUrl && <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"><div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200"><Film className="h-4 w-4"/> Vídeo final pronto</div><video controls playsInline src={videoUrl} className="max-h-[420px] w-full rounded-lg bg-black"/><a href={videoUrl} download={`video-hibrido.${videoMime.includes("mp4")?"mp4":"webm"}`} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white"><Download className="h-4 w-4"/> Descarregar vídeo final</a></div>}
          </div>
          <div className="max-h-[72dvh] space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <h3 className="text-sm font-black">Cenas · {scenes.length}</h3>
            {scenes.map((scene,index)=><article key={scene.id} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-1 text-[10px] text-slate-500"><Clock3 className="h-3 w-3"/>{stamp(scene.startTime)}–{stamp(scene.endTime)}</span><select aria-label={`Motor da cena ${index+1}`} value={scene.engine} onChange={e=>updateScene(index,{engine:e.target.value as Scene["engine"]})} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold dark:border-slate-700 dark:bg-slate-900"><option value="kinetic">Kinetic</option><option value="whiteboard">Whiteboard</option></select></div>
              <p className="mt-2 text-xs font-semibold">{scene.narration}</p><p className="mt-1 text-[10px] text-slate-500">{scene.visualGoal}</p>
            </article>)}
          </div>
        </div>
      )}

      {audioUrl && <audio ref={audioRef} src={audioUrl} onTimeUpdate={e=>setCurrent(e.currentTarget.currentTime)} onEnded={()=>setPlaying(false)} className="hidden"/>}
      {whiteboardFrame && <iframe ref={whiteboardFrameRef} title="Renderizador Whiteboard interno" srcDoc={whiteboardFrame} onLoad={() => renderFrame(current)} sandbox="allow-scripts allow-same-origin" aria-hidden="true" tabIndex={-1} className="pointer-events-none fixed -left-[12000px] top-0 h-px w-px opacity-0"/>}
      <div className="flex items-center gap-2 text-[10px] text-slate-500"><Film className="h-3.5 w-3.5"/> Saída sincronizada: vídeo único com áudio original e alternância dos dois renderizadores.</div>
    </section>
  );
}
