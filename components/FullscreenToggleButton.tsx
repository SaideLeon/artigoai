"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useFullscreen } from "@/components/FullscreenProvider";

type FullscreenToggleButtonProps = {
  variant?: "compact" | "labeled";
  className?: string;
};

export default function FullscreenToggleButton({
  variant = "compact",
  className = "",
}: FullscreenToggleButtonProps) {
  const { isMaximized, toggleMaximize } = useFullscreen();

  const label = isMaximized ? "Restaurar tela" : "Tela cheia";
  const ariaLabel = isMaximized
    ? "Restaurar tamanho normal da tela"
    : "Maximizar para ocupar a tela toda";

  if (variant === "labeled") {
    return (
      <button
        type="button"
        onClick={() => void toggleMaximize()}
        aria-pressed={isMaximized}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-indigo-600 ${
          isMaximized
            ? "border-indigo-500/70 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/60 dark:bg-indigo-950/70 dark:text-indigo-200 dark:hover:bg-indigo-900/70"
            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
        } ${className}`}
      >
        {isMaximized ? (
          <Minimize2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" />
        ) : (
          <Maximize2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
        )}
        <span>{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void toggleMaximize()}
      aria-pressed={isMaximized}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-indigo-600 ${
        isMaximized
          ? "border-indigo-500/70 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/60 dark:bg-indigo-950/70 dark:text-indigo-200 dark:hover:bg-indigo-900/70"
          : "border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
      } ${className}`}
    >
      {isMaximized ? (
        <Minimize2 className="h-[17px] w-[17px]" />
      ) : (
        <Maximize2 className="h-[17px] w-[17px]" />
      )}
    </button>
  );
}
