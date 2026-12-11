"use client";

import { useState } from "react";
import { Film, Sparkles } from "lucide-react";
import WhiteboardVideoWorkspace, { type ExternalWhiteboardPackage } from "@/components/WhiteboardVideoWorkspace";
import KineticTypographyWorkspace from "@/components/KineticTypographyWorkspace";
import type { PlanoGeracao } from "@/lib/types";

type Props = {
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

export default function VideoEnginesWorkspace(props: Props) {
  const [engine, setEngine] = useState<"whiteboard" | "kinetic">("whiteboard");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
        <div><p className="text-sm font-bold text-slate-900 dark:text-white">Motor de vídeo</p><p className="text-[11px] text-slate-500">Escolha o estilo de animação para esta produção.</p></div>
        <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          <button type="button" onClick={() => setEngine("whiteboard")} aria-pressed={engine === "whiteboard"} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${engine === "whiteboard" ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-800 dark:text-indigo-300" : "text-slate-500"}`}><Film className="h-4 w-4" /> Whiteboard</button>
          <button type="button" onClick={() => setEngine("kinetic")} aria-pressed={engine === "kinetic"} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${engine === "kinetic" ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-800 dark:text-indigo-300" : "text-slate-500"}`}><Sparkles className="h-4 w-4" /> Kinetic Type</button>
        </div>
      </div>
      {engine === "whiteboard" ? <WhiteboardVideoWorkspace {...props} /> : <KineticTypographyWorkspace />}
    </div>
  );
}
