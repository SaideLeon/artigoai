"use client";

import Link from "next/link";
import BrandLogo from "@/components/BrandLogo";
import {
  Home,
  AudioWaveform,
  FileText,
  Heart,
  BarChart3,
  Settings,
  Crown,
  HelpCircle,
  Info,
  X,
  ArrowLeft,
  Bot,
  Mail,
  Radar,
  ShieldCheck,
  ArrowUpRight,
  Clapperboard,
  BrainCircuit,
  LayoutDashboard,
  Palette,
  UserCheck,
} from "lucide-react";
import type { NavTab, PlanoGeracao } from "@/lib/types";
import { FREE_PLAN, getPlanDisplayName } from "@/lib/pricing";

type SidebarProps = {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  totalArtigos: number;
  totalFavoritos: number;
  onOpenModal: (tipo: "upgrade" | "ajuda" | "sobre") => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  ocupado?: boolean;
  planoGeracao?: PlanoGeracao;
  activePlanId?: string;
  monthlyLimit?: number;
  monthlyUsed?: number;
  monthlyImagesLimit?: number;
  monthlyImagesUsed?: number;
  isAdmin?: boolean;
  isUnlimited?: boolean;
  unlimitedSource?: "admin" | "granted" | null;
  unreadInboxCount?: number;
};

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof Home }[] = [
  { id: "hybrid", label: "Ohona Vídeo", icon: BrainCircuit },
  { id: "audio", label: "Estúdio de Áudio", icon: AudioWaveform },
  { id: "inicio", label: "Criar artigo", icon: FileText },
  { id: "artigos", label: "Meus Artigos", icon: FileText },
  { id: "favoritos", label: "Favoritos", icon: Heart },
  { id: "estatisticas", label: "Estatísticas", icon: BarChart3 },
  { id: "configuracoes", label: "Configurações", icon: Settings },
];

export default function Sidebar({
  activeTab,
  onSelectTab,
  totalArtigos,
  totalFavoritos,
  onOpenModal,
  mobileOpen,
  onCloseMobile,
  ocupado = false,
  planoGeracao = "free",
  activePlanId = "free",
  monthlyLimit = FREE_PLAN.artigosMes,
  monthlyUsed = 0,
  monthlyImagesLimit = FREE_PLAN.imagensMes,
  monthlyImagesUsed = 0,
  isAdmin = false,
  isUnlimited = false,
  unlimitedSource = null,
  unreadInboxCount = 0,
}: SidebarProps) {
  const content = (
    <aside className="relative flex h-full min-h-0 w-[252px] shrink-0 flex-col overflow-hidden bg-gradient-to-b from-[#0E162E] via-[#121C3A] to-[#111936] px-4 py-5 text-slate-200 select-none dark:border-r dark:border-slate-800/80">
      {/* Subtle atmospheric glow at bottom matching the design */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-indigo-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 right-0 h-40 w-40 rounded-full bg-blue-500/15 blur-2xl"
      />

      {/* Brand Block (pinned) */}
      <div className="relative z-10 flex shrink-0 items-start justify-between px-2 pb-5">
        <Link
          href="/"
          className={activeTab === "hybrid" ? "group flex w-full flex-row items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-400 rounded-xl" : "group flex w-full flex-col items-center text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-400 rounded-xl"}
        >
          <div className={activeTab === "hybrid" ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B4AF4] via-[#4F46E5] to-[#2563EB] p-2 shadow-lg shadow-indigo-950/50 transition-transform duration-200 group-hover:scale-105" : "mb-3 flex h-15 w-15 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-[#5B4AF4] via-[#4F46E5] to-[#2563EB] p-2.5 shadow-lg shadow-indigo-950/50 transition-transform duration-200 group-hover:scale-105"}>
            <BrandLogo
              variant={ocupado ? "write" : "static"}
              className={activeTab === "hybrid" ? "size-7 text-white" : "size-10 text-white"}
              ariaLabel="Logotipo Ohona"
            />
          </div>
          <div className={activeTab === "hybrid" ? "min-w-0" : "flex flex-col items-center"}><span className="text-[19px] font-bold leading-tight tracking-tight text-white">
            Ohona{activeTab === "hybrid" ? " Vídeo" : ""}
          </span>
          <p className="mt-1.5 text-xs leading-snug text-slate-400">
            {activeTab === "hybrid" ? "Criação audiovisual com IA" : "Estúdio de criação com IA"}
          </p></div>
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Independent internal scroll area for Sidebar nav & actions */}
      <div className="studio-scroll-dark relative z-10 flex min-h-0 flex-1 flex-col justify-between gap-6 overflow-y-auto pr-1">
        {/* Navigation Links */}
        <nav aria-label="Navegação principal" className="flex flex-col gap-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const count =
              item.id === "artigos"
                ? totalArtigos
                : item.id === "favoritos"
                ? totalFavoritos
                : undefined;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 ${
                  isActive
                    ? "bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] text-white shadow-md shadow-indigo-950/40"
                    : "text-slate-300 hover:bg-white/8 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      isActive
                        ? "text-white"
                        : "text-slate-400 group-hover:text-slate-200"
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {typeof count === "number" && count > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? "text-white/90" : "text-slate-400"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          <Link
            href="/mail"
            onClick={onCloseMobile}
            className="group mt-2 flex w-full items-center gap-3 rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3.5 py-2.5 text-sm font-semibold text-indigo-100 transition hover:border-indigo-400/40 hover:bg-indigo-500/20"
          >
            <Mail className="h-[18px] w-[18px] shrink-0 text-indigo-300" />
            <span>Artificializar Mail</span>
            <ArrowUpRight className="ml-auto h-3.5 w-3.5 text-indigo-300" />
          </Link>

          {isAdmin && (
            <div className="mt-3 border-t border-white/10 pt-3 space-y-1.5">
              <p className="px-3.5 text-[10px] font-bold uppercase tracking-wider text-indigo-300/80">
                Administração
              </p>

              <Link
                href="/admin"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl border border-indigo-400/25 bg-indigo-500/12 px-3.5 py-2.5 text-left text-sm font-semibold text-indigo-100 transition-all duration-150 hover:bg-indigo-500/25 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <LayoutDashboard className="h-[18px] w-[18px] shrink-0 text-amber-300" />
                  <span>Painel Admin</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-indigo-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>

              <button
                type="button"
                onClick={() => {
                  onSelectTab("emails");
                  onCloseMobile();
                }}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 ${
                  activeTab === "emails"
                    ? "bg-gradient-to-r from-[#5B4AF4] to-[#3B82F6] text-white shadow-md shadow-indigo-950/40"
                    : "text-slate-200 hover:bg-white/8 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Mail
                    className={`h-[18px] w-[18px] shrink-0 ${
                      activeTab === "emails"
                        ? "text-white"
                        : "text-indigo-300 group-hover:text-white"
                    }`}
                  />
                  <span>E-mails</span>
                </span>
                {unreadInboxCount > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white tabular-nums">
                    {unreadInboxCount}
                  </span>
                )}
              </button>

              <Link
                href="/admin/prospeccao"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-200 transition-all duration-150 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Radar className="h-[18px] w-[18px] shrink-0 text-emerald-300 group-hover:text-white" />
                  <span>Prospecção</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
              </Link>

              <Link
                href="/admin/roteiros"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-200 transition-all duration-150 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Clapperboard className="h-[18px] w-[18px] shrink-0 text-sky-300 group-hover:text-white" />
                  <span>Roteiros YouTube</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
              </Link>

              <Link
                href="/admin/parceiros"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-200 transition-all duration-150 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <ShieldCheck className="h-[18px] w-[18px] shrink-0 text-amber-300 group-hover:text-white" />
                  <span>Parceiros</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
              </Link>

              <Link
                href="/admin/usuarios"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-200 transition-all duration-150 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <UserCheck className="h-[18px] w-[18px] shrink-0 text-violet-300 group-hover:text-white" />
                  <span>Usuários & Acesso</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
              </Link>

              <Link
                href="/admin/estilos"
                onClick={onCloseMobile}
                className="group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-slate-200 transition-all duration-150 hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Palette className="h-[18px] w-[18px] shrink-0 text-cyan-300 group-hover:text-white" />
                  <span>Estilos Visuais</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
              </Link>
            </div>
          )}
        </nav>

        {/* Bottom Plan Card + Support Links */}
        <div className="flex shrink-0 flex-col gap-4">
          {activeTab !== "hybrid" && (
          <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 text-center backdrop-blur-sm">
            <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
              <Crown className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-white">
              {isUnlimited
                ? unlimitedSource === "admin"
                  ? "Admin · Uso Ilimitado"
                  : "Uso Ilimitado"
                : planoGeracao === "paid"
                ? `Plano ${getPlanDisplayName(activePlanId)}`
                : "Plano Grátis"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {isUnlimited
                ? "Todos os planos liberados · Gemini"
                : planoGeracao === "paid"
                ? "Google Gemini · Cancele quando quiser"
                : "Qualidade padrão"}
            </p>
            {isUnlimited ? (
              <div className="mt-2 space-y-1 text-[11px] font-semibold text-emerald-300 tabular-nums">
                <p>
                  {monthlyUsed} artigos · {monthlyImagesUsed} imagens
                </p>
                <p className="text-[10px] font-normal text-slate-300">
                  ∞ Artigos e imagens ilimitados
                </p>
              </div>
            ) : (
              <div className="mt-2 space-y-1 text-[11px] font-semibold text-amber-300 tabular-nums">
                <p>
                  {monthlyUsed}/{monthlyLimit} artigos · {monthlyImagesUsed}/
                  {monthlyImagesLimit} imagens
                </p>
                <p className="text-[10px] font-normal text-slate-300">
                  Até 7 imagens por artigo · não acumula
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => onOpenModal("upgrade")}
              className="mt-3 w-full rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-transform duration-150 hover:brightness-105 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 whitespace-nowrap"
            >
              {isUnlimited
                ? "Acesso Ilimitado"
                : planoGeracao === "paid"
                ? "Gerenciar Plano"
                : "Ver Planos"}
            </button>
          </div>
          )}

          <div className="flex flex-col gap-1 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => onOpenModal("ajuda")}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400"
            >
              <HelpCircle className="h-4 w-4 text-slate-400" />
              <span>Ajuda</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenModal("sobre")}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400"
            >
              <Info className="h-4 w-4 text-slate-400" />
              <span>Sobre</span>
            </button>
            <Link
              href="/mascote"
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-cyan-300 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400"
            >
              <Bot className="h-4 w-4 text-cyan-400" />
              <span>Assistente 3D Ohona</span>
            </Link>
            <Link
              href="/"
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400"
            >
              <ArrowLeft className="h-4 w-4 text-slate-400" />
              <span>Página inicial</span>
            </Link>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
