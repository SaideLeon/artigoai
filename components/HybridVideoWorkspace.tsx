"use client";

import { useState } from "react";
import { AudioLines, BrainCircuit, Check, Clock3, Film, Loader2, Sparkles, Upload } from "lucide-react";
import { parseApiJsonResponse } from "@/lib/http-json";
import { IDIOMAS } from "@/lib/types";
import { extractAudioAndSrtFromZip, inferAudioMimeType, parseSrtToWords, WHITEBOARD_AUDIO_EXTENSIONS, type WhiteboardWord } from "@/lib/whiteboard/srt";

type Scene = {
  id: string; startTime: number; endTime: number; engine: "kinetic" | "whiteboard";
  narration: string; visualGoal: string; kineticText: string; whiteboardVisual: string;
  transition: "cut" | "fade" | "wipe"; reason: string;
};
type Transcription = { words?: WhiteboardWord[]; duration?: number; srtText?: string; text?: string };
type PlanResponse = { scenes?: Scene[]; durationSeconds?: number; provider?: string; model?: string };

const stamp = (value: number) => {
  const m = Math.floor(value / 60);
  return `${m}:${(value % 60).toFixed(1).padStart(4, "0")}`;
};

export default function HybridVideoWorkspace({ idiomaPadrao = "Português (Brasil)" }: { idiomaPadrao?: string }) {
  const [idioma, setIdioma] = useState(idiomaPadrao);
  const [audio, setAudio] = useState<File | null>(null);
  const [words, setWords] = useState<WhiteboardWord[]>([]);
  const [duration, setDuration] = useState(0);
  const [notes, setNotes] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("");

  async function loadAudio(file: File, suppliedSrt?: string) {
    setError(""); setStatus("A preparar áudio…"); setAudio(file);
    try {
      if (suppliedSrt?.trim()) {
        const parsed = parseSrtToWords(suppliedSrt);
        if (!parsed.length) throw new Error("O SRT não contém timestamps válidos.");
        setWords(parsed);
        setDuration(parsed[parsed.length - 1].fim);
        setStatus(`Áudio e legenda carregados: ${parsed.length} palavras.`);
        return;
      }
      const form = new FormData();
      form.append("file", file);
      form.append("idioma", idioma);
      const response = await fetch("/api/whiteboard/transcribe", { method: "POST", body: form, signal: AbortSignal.timeout(55000) });
      const parsed = await parseApiJsonResponse<Transcription>(response);
      if (!parsed.ok || !parsed.data?.words?.length) throw new Error(parsed.errorMessage || "Não foi possível transcrever o áudio.");
      setWords(parsed.data.words);
      setDuration(Number(parsed.data.duration) || parsed.data.words[parsed.data.words.length - 1].fim);
      setStatus(`Transcrição concluída: ${parsed.data.words.length} palavras sincronizadas.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao carregar o áudio."); setStatus(""); }
  }

  async function onFile(file?: File, mode: "audio" | "zip" = "audio") {
    if (!file) return;
    try {
      if (mode === "zip") {
        const pkg = extractAudioAndSrtFromZip(new Uint8Array(await file.arrayBuffer()));
        const audioFile = new File([new Uint8Array(pkg.audioBytes)], pkg.audioFilename, { type: pkg.audioMime || inferAudioMimeType(pkg.audioFilename) });
        await loadAudio(audioFile, pkg.srtText || undefined);
        return;
      }
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!WHITEBOARD_AUDIO_EXTENSIONS.has(ext) && !file.type.startsWith("audio/")) throw new Error("Formato de áudio não suportado.");
      if (file.size > 24 * 1024 * 1024) throw new Error("O áudio excede o limite de 24 MB.");
      await loadAudio(file);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível abrir o arquivo."); }
  }

  async function createPlan() {
    if (!words.length || duration <= 0) return;
    setBusy(true); setError(""); setStatus("A IA está a analisar a narração e a distribuir as cenas pelos dois motores…");
    try {
      const response = await fetch("/api/hybrid/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ words, durationSeconds: duration, idioma, styleNotes: notes }), signal: AbortSignal.timeout(40000) });
      const parsed = await parseApiJsonResponse<PlanResponse>(response);
      if (!parsed.ok || !parsed.data?.scenes?.length) throw new Error(parsed.errorMessage || "Não foi possível gerar o plano.");
      setScenes(parsed.data.scenes);
      setProvider([parsed.data.provider, parsed.data.model].filter(Boolean).join(" · "));
      setStatus(`Plano criado com ${parsed.data.scenes.length} cenas. Revê e ajusta o motor de cada trecho.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao analisar a narração."); setStatus(""); }
    finally { setBusy(false); }
  }

  function updateScene(index: number, patch: Partial<Scene>) {
    setScenes(current => current.map((scene, i) => i === index ? { ...scene, ...patch } : scene));
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-800 dark:bg-slate-950 dark:text-white">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2"><BrainCircuit className="h-6 w-6 text-violet-500" /><div><h2 className="text-lg font-black">Hybrid Video Engine</h2><p className="text-xs text-slate-500">Direção visual inteligente entre Kinetic Typography e Whiteboard.</p></div></div>
        <span className="rounded-full bg-violet-100 px-3 py-1 text-[10px] font-bold uppercase text-violet-800 dark:bg-violet-950 dark:text-violet-200">Motor 03 · Beta</span>
      </header>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm font-bold"><AudioLines className="h-4 w-4 text-indigo-500" /> 1. Narração e sincronização</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><Upload className="h-4 w-4" /> Enviar áudio<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.flac,.webm" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f); }} /></label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs font-semibold dark:border-slate-700"><Upload className="h-4 w-4" /> Enviar ZIP<input type="file" accept=".zip,application/zip" className="hidden" onChange={e => { const f=e.target.files?.[0]; e.target.value=""; void onFile(f,"zip"); }} /></label>
          </div>
          <label className="block text-[11px] text-slate-500">Idioma da locução<select value={idioma} onChange={e=>setIdioma(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900">{IDIOMAS.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
          {audio && <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900"><b>{audio.name}</b><span className="ml-2 text-slate-500">{stamp(duration)} · {words.length} palavras</span></div>}
          {words.length>0 && <div className="max-h-24 overflow-y-auto rounded-lg bg-slate-50 p-2 text-xs leading-relaxed dark:bg-slate-900">{words.map((w,i)=><span key={i} className="mr-1">{w.w}</span>)}</div>}
          <label className="block text-[11px] text-slate-500">Direção visual adicional<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} placeholder="Ex.: visual mais cinematográfico, menos cortes, cores fortes…" className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-900" /></label>
          <button type="button" onClick={()=>void createPlan()} disabled={!words.length || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-black text-white disabled:opacity-40">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>} Analisar narração e criar sequência híbrida</button>
        </div>

        <aside className="space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-900/70">
          <h3 className="text-sm font-bold">Como a IA decide</h3>
          <div className="rounded-lg border border-violet-200 bg-white p-3 dark:border-violet-900 dark:bg-slate-950"><b className="text-xs text-violet-700 dark:text-violet-300">Kinetic Typography</b><p className="mt-1 text-[11px] text-slate-500">Impacto, frases fortes, números, perguntas e conclusões.</p></div>
          <div className="rounded-lg border border-sky-200 bg-white p-3 dark:border-sky-900 dark:bg-slate-950"><b className="text-xs text-sky-700 dark:text-sky-300">Whiteboard</b><p className="mt-1 text-[11px] text-slate-500">Explicações, processos, etapas, comparações e relações.</p></div>
          <p className="text-[10px] leading-relaxed text-slate-500">A IA cria primeiro um plano determinístico por cenas. Assim, a decisão visual não muda durante a reprodução.</p>
        </aside>
      </div>

      {status && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{status}{provider ? ` · ${provider}` : ""}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {scenes.length>0 && <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">2. Linha temporal híbrida · {scenes.length} cenas</h3><button type="button" onClick={()=>{const blob=new Blob([JSON.stringify({durationSeconds:duration,scenes},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="hybrid-video-plan.json";a.click();URL.revokeObjectURL(url);}} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700">Exportar plano JSON</button></div>
        <div className="space-y-2">
          {scenes.map((scene,index)=><article key={scene.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold dark:bg-slate-800">CENA {index+1}</span><span className="flex items-center gap-1 text-[10px] text-slate-500"><Clock3 className="h-3 w-3"/>{stamp(scene.startTime)}–{stamp(scene.endTime)}</span></div>
            <select aria-label={`Motor da cena ${index+1}`} value={scene.engine} onChange={e=>updateScene(index,{engine:e.target.value as Scene["engine"]})} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"><option value="kinetic">Kinetic Typography</option><option value="whiteboard">Whiteboard</option></select></div>
            <p className="mt-2 text-sm font-semibold">{scene.narration}</p><p className="mt-1 text-[11px] text-slate-500">{scene.visualGoal}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2"><div className="rounded-lg bg-violet-50 p-2 dark:bg-violet-950/30"><b className="text-[10px] text-violet-700 dark:text-violet-300">Tipografia</b><p className="mt-1 text-xs">{scene.kineticText || "—"}</p></div><div className="rounded-lg bg-sky-50 p-2 dark:bg-sky-950/30"><b className="text-[10px] text-sky-700 dark:text-sky-300">Ilustração Whiteboard</b><p className="mt-1 text-xs">{scene.whiteboardVisual || "—"}</p></div></div>
            <p className="mt-2 text-[10px] text-slate-500">Decisão: {scene.reason} · Transição: {scene.transition}</p>
          </article>)}
        </div>
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Nesta primeira integração, o motor híbrido já faz transcrição, direção semântica, distribuição por cenas e edição/exportação do plano. A composição e exportação de um único vídeo contínuo, alternando os dois renderizadores reais, ainda requer a etapa seguinte de renderização unificada; os motores Whiteboard e Kinetic permanecem intactos.</p>
      </div>}
      <div className="flex items-center gap-2 text-[10px] text-slate-500"><Film className="h-3.5 w-3.5"/> Os motores originais não são modificados por este planeador.</div>
    </section>
  );
}
