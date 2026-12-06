"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ESTILOS_IMAGEM, type EstiloImagemId } from "@/lib/types";
import { parseApiJsonResponse } from "@/lib/http-json";

type ShowcaseItemDto = {
  styleId: EstiloImagemId;
  imageUrl: string;
  storagePath: string | null;
  promptUsed: string;
  width: number;
  height: number;
  modelo: string;
  generatedBy: string | null;
  updatedAt: string;
};

type AdminShowcaseResponse = {
  items?: ShowcaseItemDto[];
  savedCount?: number;
  totalStyles?: number;
  migrationPending?: boolean;
  defaultPrompts?: Record<EstiloImagemId, string>;
  erro?: string;
  message?: string;
  item?: ShowcaseItemDto;
};

const FALLBACK_DEFAULT_PROMPTS: Record<EstiloImagemId, string> = {
  "editorial-flat":
    "A bright creative studio desk with an open digital notebook, botanical houseplant, stylized globe, and floating analytical cards symbolizing modern editorial writing and research",
  "fotografia-realista":
    "Editorial blogger and writer working on a sleek laptop beside an open ceramic coffee cup on a warm oak desk near a sunlit studio window, natural shallow depth of field",
  "realismo-cinematografico":
    "Writer working in a calm architectural studio overlooking a city skyline at golden hour, dramatic warm sunlight rays across an oak desk and open notebook, anamorphic depth",
  "render-3d-moderno":
    "A sculptural minimalist 3D composition of floating translucent glass cards, glossy geometric spheres, a sleek stylus, and glowing abstract article blocks on a clean studio plinth",
  "aquarela-editorial":
    "An expressive botanical conservatory study with an open watercolor journal, ceramic teapot, sunlit olive branches, and gentle pigment washes creating a serene creative retreat",
  "minimalista-geometrico":
    "Architectural geometric composition of balanced arches, stairs, circles, and abstract editorial columns casting crisp directional shadows in a refined modern gallery space",
};

function formatUpdatedAt(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Atualizado recentemente";
  return parsed.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export default function AdminStyleShowcaseWorkspace({
  onSavedCountChange,
}: {
  onSavedCountChange?: (count: number) => void;
}) {
  const [itemsByStyle, setItemsByStyle] = useState<
    Partial<Record<EstiloImagemId, ShowcaseItemDto>>
  >({});
  const [promptsByStyle, setPromptsByStyle] = useState<
    Record<EstiloImagemId, string>
  >({ ...FALLBACK_DEFAULT_PROMPTS });
  const [defaultPrompts, setDefaultPrompts] = useState<
    Record<EstiloImagemId, string>
  >({ ...FALLBACK_DEFAULT_PROMPTS });
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [generatingStyleId, setGeneratingStyleId] =
    useState<EstiloImagemId | null>(null);
  const [removingStyleId, setRemovingStyleId] =
    useState<EstiloImagemId | null>(null);
  const [batchStatus, setBatchStatus] = useState<{
    running: boolean;
    currentIndex: number;
    total: number;
    currentLabel: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const applyItems = useCallback(
    (items: ShowcaseItemDto[], defaults?: Record<EstiloImagemId, string>) => {
      const nextMap: Partial<Record<EstiloImagemId, ShowcaseItemDto>> = {};
      for (const item of items) {
        nextMap[item.styleId] = item;
      }
      setItemsByStyle(nextMap);

      const resolvedDefaults = defaults ?? defaultPrompts;
      if (defaults) {
        setDefaultPrompts(defaults);
      }

      setPromptsByStyle((prev) => {
        const updated = { ...prev };
        for (const style of ESTILOS_IMAGEM) {
          const saved = nextMap[style.id];
          updated[style.id] =
            saved?.promptUsed ||
            resolvedDefaults[style.id] ||
            FALLBACK_DEFAULT_PROMPTS[style.id];
        }
        return updated;
      });

      onSavedCountChange?.(items.length);
    },
    [defaultPrompts, onSavedCountChange]
  );

  const loadShowcase = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/style-showcase", {
        cache: "no-store",
      });
      const parsed = await parseApiJsonResponse<AdminShowcaseResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setFeedback({
          type: "error",
          text:
            parsed.errorMessage ||
            "Não foi possível carregar as imagens dos estilos visuais.",
        });
        return;
      }
      const data = parsed.data;
      setMigrationPending(Boolean(data.migrationPending));
      applyItems(data.items ?? [], data.defaultPrompts);
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error && err.message
            ? `Erro de rede ao consultar vitrine de estilos: ${err.message}`
            : "Erro de rede ao consultar vitrine de estilos.",
      });
    } finally {
      setLoading(false);
    }
  }, [applyItems]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadShowcase();
    });
    return () => {
      active = false;
    };
  }, [loadShowcase]);

  const savedCount = useMemo(
    () => ESTILOS_IMAGEM.filter((s) => Boolean(itemsByStyle[s.id])).length,
    [itemsByStyle]
  );

  const pendingStyles = useMemo(
    () => ESTILOS_IMAGEM.filter((s) => !itemsByStyle[s.id]),
    [itemsByStyle]
  );

  async function generateSingleStyle(styleId: EstiloImagemId): Promise<boolean> {
    setGeneratingStyleId(styleId);
    try {
      const res = await fetch("/api/admin/style-showcase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          styleId,
          customPrompt: promptsByStyle[styleId],
        }),
      });
      const parsed = await parseApiJsonResponse<AdminShowcaseResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setFeedback({
          type: "error",
          text:
            parsed.errorMessage ||
            "Falha ao gerar e salvar a imagem deste estilo visual.",
        });
        return false;
      }
      const data = parsed.data;
      setMigrationPending(Boolean(data.migrationPending));
      if (data.items) {
        applyItems(data.items);
      } else if (data.item) {
        setItemsByStyle((prev) => {
          const next = { ...prev, [styleId]: data.item };
          onSavedCountChange?.(Object.values(next).filter(Boolean).length);
          return next;
        });
      }
      setFeedback({
        type: "ok",
        text: data.message ?? "Imagem gerada e salva no banco com sucesso.",
      });
      return true;
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error && err.message
            ? `Falha de comunicação ao gerar imagem do estilo (${err.message}).`
            : "Falha de comunicação ao gerar imagem do estilo.",
      });
      return false;
    } finally {
      setGeneratingStyleId(null);
    }
  }

  async function handleGenerateBatch(onlyMissing: boolean) {
    const queue = onlyMissing ? pendingStyles : ESTILOS_IMAGEM;
    if (queue.length === 0) return;

    setFeedback(null);
    let generatedOk = 0;

    for (let i = 0; i < queue.length; i++) {
      const style = queue[i];
      setBatchStatus({
        running: true,
        currentIndex: i + 1,
        total: queue.length,
        currentLabel: style.label,
      });

      const ok = await generateSingleStyle(style.id);
      if (!ok) {
        setBatchStatus(null);
        return;
      }
      generatedOk += 1;
    }

    setBatchStatus(null);
    setFeedback({
      type: "ok",
      text: `${generatedOk} ${
        generatedOk === 1 ? "imagem gerada e salva" : "imagens geradas e salvas"
      } no banco e prontas na Landing Page.`,
    });
  }

  async function handleRemoveStyleImage(styleId: EstiloImagemId) {
    setFeedback(null);
    setRemovingStyleId(styleId);
    try {
      const res = await fetch(
        `/api/admin/style-showcase?styleId=${encodeURIComponent(styleId)}`,
        { method: "DELETE" }
      );
      const parsed = await parseApiJsonResponse<AdminShowcaseResponse>(res);
      if (!parsed.ok || !parsed.data) {
        setFeedback({
          type: "error",
          text: parsed.errorMessage || "Não foi possível remover a imagem.",
        });
        return;
      }
      const data = parsed.data;
      if (data.items) {
        applyItems(data.items);
      } else {
        setItemsByStyle((prev) => {
          const next = { ...prev };
          delete next[styleId];
          onSavedCountChange?.(Object.values(next).filter(Boolean).length);
          return next;
        });
      }
      setFeedback({
        type: "ok",
        text: data.message ?? "Imagem removida da vitrine.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de rede ao remover imagem do banco.",
      });
    } finally {
      setRemovingStyleId(null);
    }
  }

  const isBusy =
    Boolean(generatingStyleId) ||
    Boolean(removingStyleId) ||
    Boolean(batchStatus?.running);

  return (
    <div className="space-y-5">
      {/* Top Control Header */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
                <Palette className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Vitrine dos 6 Estilos Visuais
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Gere e guarde no banco as imagens 16:9 (1344×768) que aparecem na secção de 6 estilos visuais da página inicial.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/#estilos"
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <span>Ver na Landing</span>
              <ExternalLink className="h-3.5 w-3.5 opacity-70" />
            </Link>

            <button
              type="button"
              onClick={() => void loadShowcase()}
              disabled={loading || isBusy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Atualizar</span>
            </button>

            {pendingStyles.length > 0 && (
              <button
                type="button"
                onClick={() => void handleGenerateBatch(true)}
                disabled={loading || isBusy || migrationPending}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  Gerar {pendingStyles.length}{" "}
                  {pendingStyles.length === 1 ? "pendente" : "pendentes"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleGenerateBatch(false)}
              disabled={loading || isBusy || migrationPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:brightness-110 disabled:opacity-50 whitespace-nowrap"
            >
              {batchStatus?.running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    Gerando {batchStatus.currentIndex}/{batchStatus.total}…
                  </span>
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>
                    {savedCount === 0
                      ? "Gerar todos (6)"
                      : "Regenerar todos (6)"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Imagens salvas na vitrine
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {savedCount} / {ESTILOS_IMAGEM.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Formato oficial gerado
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              16:9 · 1344×768 px
            </p>
          </div>
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Estado na Landing Page
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
              {savedCount === ESTILOS_IMAGEM.length
                ? "Vitrine completa publicada"
                : savedCount > 0
                ? `${savedCount} imagens reais + paletas nos restantes`
                : "A exibir paletas até gerar as imagens"}
            </p>
          </div>
        </div>
      </div>

      {migrationPending && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <p className="font-bold">
              Tabela public.style_showcase_images ainda não criada no Supabase
            </p>
            <p className="leading-relaxed">
              Execute o ficheiro{" "}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-amber-900/60">
                supabase/22_style_showcase_images.sql
              </code>{" "}
              no SQL Editor do Supabase e clique em Atualizar para guardar as imagens geradas no banco.
            </p>
          </div>
        </div>
      )}

      {batchStatus?.running && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-200"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
          <span>
            A gerar estilo {batchStatus.currentIndex} de {batchStatus.total}:{" "}
            <strong>{batchStatus.currentLabel}</strong>…
          </span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 6 Styles Grid */}
      {loading && savedCount === 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {ESTILOS_IMAGEM.map((style) => (
            <div
              key={style.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]"
            >
              <div className="aspect-[16/9] w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              <div className="mt-4 h-4 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {ESTILOS_IMAGEM.map((style) => {
            const saved = itemsByStyle[style.id];
            const isGeneratingThis = generatingStyleId === style.id;
            const isRemovingThis = removingStyleId === style.id;
            const scenePrompt =
              promptsByStyle[style.id] ??
              defaultPrompts[style.id] ??
              FALLBACK_DEFAULT_PROMPTS[style.id];
            const defaultPromptForStyle =
              defaultPrompts[style.id] ?? FALLBACK_DEFAULT_PROMPTS[style.id];
            const isModifiedPrompt =
              scenePrompt.trim() !== defaultPromptForStyle.trim();

            return (
              <article
                key={style.id}
                className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0F172A]"
              >
                {/* 16:9 Image Preview */}
                <div
                  className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-slate-200/70 dark:border-slate-800"
                  style={{
                    background: `linear-gradient(135deg, ${style.swatches[0]}, ${style.swatches[1]} 60%, ${style.swatches[2]})`,
                  }}
                >
                  {saved?.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={saved.imageUrl}
                      alt={`Prévia gerada para ${style.label}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-slate-950/35 px-4 text-center text-white backdrop-blur-[1px]">
                      <ImagePlus className="mb-1.5 h-6 w-6 opacity-90" />
                      <span className="text-xs font-semibold">
                        Sem imagem gerada no banco
                      </span>
                      <span className="mt-0.5 text-[11px] text-white/80">
                        Clique abaixo para gerar a prévia 16:9
                      </span>
                    </div>
                  )}

                  {isGeneratingThis && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/70 text-white backdrop-blur-xs">
                      <Loader2 className="h-6 w-6 animate-spin text-indigo-300" />
                      <span className="mt-2 text-xs font-semibold">
                        Gerando imagem 1344×768…
                      </span>
                    </div>
                  )}
                </div>

                {/* Title & Unboxed Metadata */}
                <div className="mt-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {style.label}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {style.descricao}
                    </p>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1 pt-0.5"
                    aria-label="Paleta do estilo"
                  >
                    {style.swatches.map((hex) => (
                      <span
                        key={hex}
                        className="h-3.5 w-3.5 rounded-full border border-white/60 shadow-2xs dark:border-slate-700"
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {saved ? (
                    <>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Salva no banco
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {saved.width}×{saved.height}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatUpdatedAt(saved.updatedAt)}</span>
                    </>
                  ) : (
                    <span>Pendente · 1344×768 px (16:9)</span>
                  )}
                </div>

                {/* Scene Prompt Editor */}
                <div className="mt-3 flex-1">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor={`prompt-${style.id}`}
                      className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Cena da vitrine (em inglês)
                    </label>
                    {isModifiedPrompt && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setPromptsByStyle((prev) => ({
                            ...prev,
                            [style.id]: defaultPromptForStyle,
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restaurar padrão</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    id={`prompt-${style.id}`}
                    rows={3}
                    value={scenePrompt}
                    disabled={isBusy}
                    onChange={(e) =>
                      setPromptsByStyle((prev) => ({
                        ...prev,
                        [style.id]: e.target.value,
                      }))
                    }
                    className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>

                {/* Card Actions */}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy || migrationPending}
                    onClick={() => {
                      setFeedback(null);
                      void generateSingleStyle(style.id);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs hover:brightness-110 disabled:opacity-50 whitespace-nowrap"
                  >
                    {isGeneratingThis ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Gerando…</span>
                      </>
                    ) : saved ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Regenerar</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Gerar e salvar</span>
                      </>
                    )}
                  </button>

                  {saved && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemoveStyleImage(style.id)}
                      title="Remover imagem salva da vitrine"
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      {isRemovingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>Remover</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
