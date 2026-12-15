"use client";

import {
  AlertCircle,
  AudioLines,
  Check,
  CheckCircle2,
  Clock3,
  Clapperboard,
  Images,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";

export type HybridProcessingStage =
  | "idle"
  | "saving"
  | "planning"
  | "images"
  | "finalizing"
  | "completed";

type Props = {
  stage: HybridProcessingStage;
  imageProgress: { done: number; total: number };
  chunkProgress: { completed: number; total: number; current: number };
  busy: boolean;
  hasError: boolean;
  audioName: string;
  durationLabel: string;
  formatLabel: string;
  exportQuality: string;
  onStart: () => void;
  onRestore: () => void;
};

const STEPS = [
  { title: "Áudio e sincronização", description: "Narração e legendas recebidas", icon: AudioLines },
  { title: "Guardar projeto", description: "Preparar os dados para processamento", icon: CheckCircle2 },
  { title: "Direção visual da IA", description: "Analisar a narração e dividir em cenas", icon: Sparkles },
  { title: "Gerar imagens", description: "Criar os elementos visuais de cada cena", icon: Images },
  { title: "Preparar pré-visualização", description: "Organizar as cenas no editor", icon: Clapperboard },
] as const;

const STAGE_INDEX: Record<HybridProcessingStage, number> = {
  idle: 1,
  saving: 1,
  planning: 2,
  images: 3,
  finalizing: 4,
  completed: 5,
};

export function HybridProcessingRoadmap({
  stage,
  imageProgress,
  chunkProgress,
  busy,
  hasError,
  audioName,
  durationLabel,
  formatLabel,
  exportQuality,
  onStart,
  onRestore,
}: Props) {
  const currentStep = STAGE_INDEX[stage];
  const completedSteps = stage === "completed" ? 5 : stage === "idle" ? 1 : currentStep;
  const imageCount = Math.max(0, imageProgress.total);
  const imagesDone = Math.min(imageCount, Math.max(0, imageProgress.done));

  function getStepState(index: number): "done" | "active" | "pending" | "failed" {
    if (stage === "completed" || index < currentStep + 1) return "done";
    if (index === currentStep + 1) return hasError ? "failed" : busy ? "active" : "pending";
    return "pending";
  }

  return (
    <section
      className="relative flex min-h-[360px] w-full flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#080d1b] p-4 text-white sm:min-h-[430px] sm:p-6"
      aria-label="Acompanhamento dos processos de criação do vídeo"
      aria-live="polite"
    >
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-indigo-600/15 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-200">
            <span className={busy ? "h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-300" : "h-1.5 w-1.5 rounded-full bg-emerald-400"} />
            {busy ? "Processamento em curso" : stage === "completed" ? "Processamento concluído" : hasError ? "Ação necessária" : "Pronto para começar"}
          </div>
          <h3 className="text-xl font-black tracking-tight sm:text-2xl">
            {busy ? "Estamos a construir o teu vídeo" : hasError ? "O processo foi interrompido" : stage === "completed" ? "Tudo preparado" : "A tua produção, etapa por etapa"}
          </h3>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            {busy
              ? "Acompanha o percurso da narração até à pré-visualização. As etapas são atualizadas conforme o trabalho avança."
              : hasError
                ? "Uma etapa encontrou um problema. Consulta a notificação de erro e podes iniciar uma nova tentativa."
                : "O áudio já chegou. Quando iniciares, vais acompanhar cada etapa sem ficar numa tela parada."}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Etapas concluídas</div>
          <div className="mt-0.5 text-2xl font-black tabular-nums">{completedSteps}<span className="text-sm font-semibold text-slate-500"> / 5</span></div>
        </div>
      </div>

      <div className="relative mt-5 grid gap-3 rounded-xl border border-white/10 bg-white/[0.035] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-100">
            <AudioLines className="h-4 w-4 shrink-0 text-indigo-300" />
            <span className="truncate">{audioName}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400">
            <span>Duração: {durationLabel}</span>
            <span>Formato: {formatLabel}</span>
            <span>Qualidade: {exportQuality}</span>
          </div>
        </div>
        <div className="text-[10px] font-semibold text-emerald-300">Áudio recebido ✓</div>
      </div>

      <div className="relative mt-5 space-y-3">
        {STEPS.map((step, index) => {
          const number = index + 1;
          const state = getStepState(number);
          const Icon = step.icon;
          return (
            <div key={step.title} className="relative flex items-center gap-3">
              <div className="relative flex w-7 shrink-0 justify-center">
                {number < STEPS.length && (
                  <span className={`absolute left-1/2 top-7 h-7 w-px -translate-x-1/2 ${state === "done" ? "bg-emerald-400/55" : "bg-white/10"}`} />
                )}
                <span
                  className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full border ${ 
                    state === "done"
                      ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-300"
                      : state === "active"
                        ? "border-indigo-300/70 bg-indigo-400/20 text-indigo-200"
                        : state === "failed"
                          ? "border-rose-400/60 bg-rose-400/15 text-rose-300"
                          : "border-white/10 bg-white/[0.04] text-slate-500"
                  }`}
                >
                  {state === "done" ? <Check className="h-3.5 w-3.5" /> : state === "active" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state === "failed" ? <AlertCircle className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                  <span className={`text-xs font-bold ${state === "active" ? "text-white" : state === "done" ? "text-slate-200" : state === "failed" ? "text-rose-200" : "text-slate-500"}`}>
                    {number}. {step.title}
                  </span>
                  <span className={`text-[10px] font-semibold ${state === "done" ? "text-emerald-300" : state === "active" ? "text-indigo-200" : state === "failed" ? "text-rose-300" : "text-slate-500"}`}>
                    {state === "done" ? "Concluído" : state === "active" ? "Em execução" : state === "failed" ? "Falhou" : "A aguardar"}
                  </span>
                </div>
                <p className="mt-0.5 text-[10px] text-slate-400">{step.description}</p>
                {number === 3 && chunkProgress.total > 0 && (
                  <div className="mt-2 max-w-md">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>Blocos processados</span>
                      <span className="font-mono text-slate-200">{chunkProgress.completed} / {chunkProgress.total}{chunkProgress.current ? " · atual: " + chunkProgress.current : ""}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-sky-300 transition-[width] duration-500" style={{ width: chunkProgress.total ? (chunkProgress.completed / chunkProgress.total * 100) + "%" : "0%" }} />
                    </div>
                  </div>
                )}
                {number === 4 && (stage === "images" || imageCount > 0) && (
                  <div className="mt-2 max-w-md">
                    <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>{stage === "images" ? "Imagens processadas" : "Imagens solicitadas"}</span>
                      <span className="font-mono text-slate-200">{imagesDone} / {imageCount}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-sky-300 transition-[width] duration-500" style={{ width: imageCount ? `${(imagesDone / imageCount) * 100}%` : "0%" }} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="relative mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
        <p className="flex min-w-0 items-center gap-1.5 text-[10px] text-slate-400">
          {busy ? <Clock3 className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
          <span>{busy ? "Podes acompanhar o estado nesta área enquanto o trabalho decorre." : "O progresso apresentado acompanha as etapas reais do editor."}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRestore}
            disabled={busy}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-[10px] font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recuperar imagens
          </button>
          <button
            type="button"
            onClick={onStart}
            disabled={busy}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] px-3.5 py-2 text-[10px] font-extrabold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? "A processar…" : hasError ? "Tentar novamente" : stage === "completed" ? "Gerar novamente" : "Iniciar geração"}
          </button>
        </div>
      </div>
    </section>
  );
}
