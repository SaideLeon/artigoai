"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileAudio, FileText, Loader2, Pause, Play, Sparkles, Upload, Video } from "lucide-react";

type Word = { w: string; ini: number; fim: number };

function parseSrt(value: string): Word[] {
  const blocks = value.replace(/\r/g, "").trim().split(/\n\s*\n/);
  const out: Word[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const time = lines.find((line) => line.includes("-->"));
    if (!time) continue;
    const [start, end] = time.split("-->").map((part) => {
      const match = part.trim().match(/(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{1,3})/);
      return match ? Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number((match[4] + "00").slice(0, 3)) / 1000 : 0;
    });
    const text = lines.slice(lines.indexOf(time) + 1).join(" ").replace(/<[^>]+>/g, "").trim();
    const tokens = text.split(/\s+/).filter(Boolean);
    tokens.forEach((w, index) => out.push({ w, ini: start + (end - start) * index / tokens.length, fim: start + (end - start) * (index + 1) / tokens.length }));
  }
  return out;
}

function makeSrt(words: Word[]) {
  const stamp = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const hours = String(Math.floor(ms / 3600000)).padStart(2, "0");
    const minutes = String(Math.floor(ms / 60000) % 60).padStart(2, "0");
    const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
    const millis = String(ms % 1000).padStart(3, "0");
    return `${hours}:${minutes}:${seconds},${millis}`;
  };
  return words.map((w, i) => `${i + 1}\n${stamp(w.ini)} --> ${stamp(w.fim)}\n${w.w}`).join("\n\n");
}

export default function KineticTypographyWorkspace() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number | null>(null);
  const wordsRef = useRef<Word[]>([]);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioName, setAudioName] = useState("");
  const [srtText, setSrtText] = useState("");
  const [words, setWords] = useState<Word[]>([]);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => { wordsRef.current = words; }, [words]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); if (rafRef.current) cancelAnimationFrame(rafRef.current); }, [audioUrl]);

  const render = useCallback((time: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const W = canvas.width, H = canvas.height;
    const active = wordsRef.current.find((word) => time >= word.ini && time < word.fim);
    const previous = wordsRef.current.filter((word) => word.fim <= time).slice(-3).map((word) => word.w).join(" ");
    const progress = active ? Math.min(1, Math.max(0, (time - active.ini) / Math.max(.08, active.fim - active.ini))) : 0;
    const light = Math.floor(time / 5) % 2 === 1;
    ctx.fillStyle = light ? "#F2F0EA" : "#0B0B0C";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = light ? "#0B0B0C" : "#F2F0EA";
    ctx.font = "700 30px monospace";
    ctx.fillText("IDEIA / EM MOVIMENTO", 76, 110);
    ctx.fillText(String(Math.floor(time)).padStart(2, "0") + "s", W - 150, 110);
    ctx.fillStyle = "#E4FF3A";
    ctx.fillRect(76, 145, Math.max(0, (W - 152) * (duration ? time / duration : 0)), 9);
    ctx.fillStyle = light ? "#77736A" : "#777777";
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
      ctx.fillStyle = "#E4FF3A";
      ctx.fillText(word, 0, 0);
      ctx.restore();
    }
    if (captions && active) {
      ctx.fillStyle = light ? "#0B0B0C" : "#F2F0EA";
      ctx.font = "700 42px Arial";
      ctx.textAlign = "center";
      ctx.fillText(active.w, W / 2, H - 170);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = "#FF3B30";
    ctx.fillRect(76, H - 105, 110, 8);
    ctx.fillStyle = light ? "#0B0B0C" : "#F2F0EA";
    ctx.font = "700 28px monospace";
    ctx.fillText("KINETIC TYPE / ARTIGOAI", 76, H - 48);
  }, [captions, duration]);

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

  const loadAudio = (file?: File) => {
    if (!file) return;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);
    setAudioUrl(url); setAudioName(file.name); setError(""); setWords([]);
    const audio = new Audio(url);
    audio.onloadedmetadata = () => setDuration(audio.duration || 0);
  };

  const loadSrt = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || "");
      const parsed = parseSrt(value);
      setSrtText(value); setWords(parsed); setError(parsed.length ? "" : "Não encontrei marcações de tempo válidas no SRT.");
    };
    reader.readAsText(file);
  };

  const transcribe = async () => {
    const fileInput = document.getElementById("kinetic-audio-file") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!file) { setError("Carregue primeiro a locução."); return; }
    setBusy(true); setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("idioma", "Português (Brasil)");
      const response = await fetch("/api/whiteboard/transcribe", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erro || "Falha na transcrição.");
      const nextWords = Array.isArray(data.words) ? data.words as Word[] : [];
      if (!nextWords.length) throw new Error("A transcrição não retornou timestamps por palavra.");
      setWords(nextWords);
      const nextSrt = typeof data.srtText === "string" ? data.srtText : makeSrt(nextWords);
      setSrtText(nextSrt);
      if (Number(data.duration) > 0) setDuration(Number(data.duration));
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao transcrever."); }
    finally { setBusy(false); }
  };

  const download = (name: string, value: BlobPart, type: string) => {
    const url = URL.createObjectURL(new Blob([value], { type }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const exportVideo = async () => {
    const canvas = canvasRef.current, audio = audioRef.current;
    if (!canvas || !audio || !audioUrl) return;
    const audioWithCapture = audio as HTMLAudioElement & { captureStream?: () => MediaStream };
    if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined" || typeof audioWithCapture.captureStream !== "function") {
      setError("Este navegador não oferece gravação sincronizada. Use Chrome atualizado ou exporte no computador.");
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
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const finished = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("Falha ao gravar o vídeo."));
      });
      render(0); recorder.start(500); await audio.play();
      await new Promise<void>((resolve) => { audio.onended = () => resolve(); });
      recorder.stop(); await finished;
      download("kinetic-typography.webm", new Blob(chunks, { type: mime }), "video/webm");
      audio.currentTime = 0; setCurrent(0);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível exportar."); }
    finally { setExporting(false); }
  };

  const togglePlay = async () => {
    const audio = audioRef.current; if (!audio || !audioUrl) return;
    if (audio.paused) { if (audio.ended) audio.currentTime = 0; await audio.play(); setPlaying(true); }
    else { audio.pause(); setPlaying(false); }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-lime-500" /><h2 className="text-lg font-black">Kinetic Typography</h2></div><p className="mt-1 text-xs text-slate-500">Palavras em movimento sincronizadas com a locução.</p></div>
        <span className="rounded-full bg-lime-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-lime-900">Motor 02</span>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_300px]">
        <div className="flex justify-center rounded-xl bg-[#171717] p-3">
          <canvas ref={canvasRef} width={1080} height={1920} className="max-h-[620px] w-auto max-w-full rounded-lg" />
        </div>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm dark:border-slate-700"><FileAudio className="h-5 w-5" /><span className="min-w-0 flex-1"><b className="block">Locução MP3/WAV</b><small className="block truncate text-slate-500">{audioName || "Carregar áudio"}</small></span><Upload className="h-4 w-4" /><input id="kinetic-audio-file" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" className="sr-only" onChange={(e) => loadAudio(e.target.files?.[0])} /></label>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm dark:border-slate-700"><FileText className="h-5 w-5" /><span className="flex-1"><b className="block">Legendas SRT</b><small className="text-slate-500">{words.length ? `${words.length} palavras sincronizadas` : "Carregar ou transcrever"}</small></span><Upload className="h-4 w-4" /><input type="file" accept=".srt,text/plain" className="sr-only" onChange={(e) => loadSrt(e.target.files?.[0])} /></label>
          <button onClick={() => void transcribe()} disabled={busy || !audioUrl} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Gerar timestamps com IA</button>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> Mostrar legenda no vídeo</label>
          <button onClick={() => download("legendas-kinetic.srt", srtText || makeSrt(words), "text/plain;charset=utf-8")} disabled={!words.length} className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40 dark:border-slate-700"><Download className="h-4 w-4" /> Baixar SRT</button>
          <button onClick={() => void exportVideo()} disabled={!audioUrl || !words.length || exporting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-400 px-3 py-3 text-sm font-black text-black disabled:opacity-40">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />} Exportar vídeo WebM</button>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
          <p className="text-[10px] leading-relaxed text-slate-500">A exportação acontece no navegador e gera WebM. MP4 não é garantido pelo MediaRecorder; conversão MP4 exige etapa adicional com FFmpeg.</p>
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void togglePlay()} disabled={!audioUrl || !words.length} className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black">{playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{playing ? "Pausar" : "Reproduzir"}</button>
          <span className="font-mono text-xs text-slate-500">{current.toFixed(1)}s / {duration.toFixed(1)}s</span>
          <input aria-label="Posição da reprodução" type="range" min="0" max={Math.max(duration, .1)} step=".05" value={current} onChange={(e) => { const t = Number(e.target.value); if (audioRef.current) audioRef.current.currentTime = t; setCurrent(t); render(t); }} className="min-w-[130px] flex-1" />
        </div>
      </div>
      {audioUrl && <audio ref={audioRef} src={audioUrl} onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)} onEnded={() => setPlaying(false)} className="hidden" />}
    </section>
  );
}
