"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Clapperboard,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Palette,
  Radar,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import AdminEmailInbox from "@/components/AdminEmailInbox";
import AdminPartnersClient from "@/components/AdminPartnersClient";
import AdminProspectingWorkspace from "@/components/AdminProspectingWorkspace";
import AdminScriptsWorkspace from "@/components/AdminScriptsWorkspace";
import AdminStyleShowcaseWorkspace from "@/components/AdminStyleShowcaseWorkspace";
import AdminUsersAccessWorkspace from "@/components/AdminUsersAccessWorkspace";
import BrandLogo from "@/components/BrandLogo";
import FullscreenToggleButton from "@/components/FullscreenToggleButton";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { useAuth } from "@/components/AuthProvider";

export type AdminHubSection =
  | "prospeccao"
  | "roteiros"
  | "emails"
  | "parceiros"
  | "usuarios"
  | "estilos";

type AdminDashboardProps = {
  initialSection?: AdminHubSection;
};

type HubNavItem = {
  id: AdminHubSection;
  label: string;
  subtitle: string;
  href: string;
  icon: typeof Radar;
  accentClass: string;
  activeBgClass: string;
};

const HUB_SECTIONS: HubNavItem[] = [
  {
    id: "prospeccao",
    label: "Prospecção",
    subtitle: "Busca web & Convite por Print",
    href: "/admin/prospeccao",
    icon: Radar,
    accentClass: "text-emerald-600 dark:text-emerald-400",
    activeBgClass:
      "border-emerald-500/60 bg-emerald-50/70 dark:border-emerald-500/50 dark:bg-emerald-950/35",
  },
  {
    id: "roteiros",
    label: "Roteiros YouTube",
    subtitle: "Cursos, scripts & Google TTS",
    href: "/admin/roteiros",
    icon: Clapperboard,
    accentClass: "text-sky-600 dark:text-sky-400",
    activeBgClass:
      "border-sky-500/60 bg-sky-50/70 dark:border-sky-500/50 dark:bg-sky-950/35",
  },
  {
    id: "emails",
    label: "E-mails",
    subtitle: "Caixa oficial contato@artificializar.site",
    href: "/admin/emails",
    icon: Mail,
    accentClass: "text-indigo-600 dark:text-indigo-400",
    activeBgClass:
      "border-indigo-500/60 bg-indigo-50/70 dark:border-indigo-500/50 dark:bg-indigo-950/35",
  },
  {
    id: "parceiros",
    label: "Parceiros",
    subtitle: "Convites, comissões & saques",
    href: "/admin/parceiros",
    icon: Users,
    accentClass: "text-amber-600 dark:text-amber-400",
    activeBgClass:
      "border-amber-500/60 bg-amber-50/70 dark:border-amber-500/50 dark:bg-amber-950/35",
  },
  {
    id: "usuarios",
    label: "Usuários & Acesso",
    subtitle: "Uso ilimitado para admins e selecionados",
    href: "/admin/usuarios",
    icon: UserCheck,
    accentClass: "text-violet-600 dark:text-violet-400",
    activeBgClass:
      "border-violet-500/60 bg-violet-50/70 dark:border-violet-500/50 dark:bg-violet-950/35",
  },
  {
    id: "estilos",
    label: "Estilos Visuais",
    subtitle: "Gerar vitrine dos 6 estilos na Landing",
    href: "/admin/estilos",
    icon: Palette,
    accentClass: "text-cyan-600 dark:text-cyan-400",
    activeBgClass:
      "border-cyan-500/60 bg-cyan-50/70 dark:border-cyan-500/50 dark:bg-cyan-950/35",
  },
];

function parseSectionParam(raw: string | null): AdminHubSection | null {
  if (
    raw === "prospeccao" ||
    raw === "roteiros" ||
    raw === "emails" ||
    raw === "parceiros" ||
    raw === "usuarios" ||
    raw === "estilos"
  ) {
    return raw;
  }
  return null;
}

export default function AdminDashboard({
  initialSection = "prospeccao",
}: AdminDashboardProps) {
  const { user, loading: authLoading, signInWithGoogle, signOutUser } =
    useAuth();
  const [activeSection, setActiveSection] =
    useState<AdminHubSection>(initialSection);
  const [checking, setChecking] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Live overview counters for the cohesive hub cards
  const [unreadEmails, setUnreadEmails] = useState<number>(0);
  const [prospectsReady, setProspectsReady] = useState<number>(0);
  const [savedScriptsCount, setSavedScriptsCount] = useState<number>(0);
  const [openWithdrawals, setOpenWithdrawals] = useState<number>(0);
  const [unlimitedUsersCount, setUnlimitedUsersCount] = useState<number>(0);
  const [styleShowcaseCount, setStyleShowcaseCount] = useState<number>(0);

  // Sync optional ?tab= query parameter when visiting /admin
  useEffect(() => {
    Promise.resolve().then(() => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      const tabFromQuery = parseSectionParam(params.get("tab"));
      if (tabFromQuery) {
        setActiveSection(tabFromQuery);
      }
      try {
        const raw = localStorage.getItem("mulebi_admin_youtube_scripts_v1");
        if (raw) {
          const parsed = JSON.parse(raw) as unknown[];
          if (Array.isArray(parsed)) {
            setSavedScriptsCount(parsed.length);
          }
        }
      } catch {
        // ignora erro local
      }
    });
  }, []);

  // Verify supreme admin privilege
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      Promise.resolve().then(() => {
        setIsAdmin(false);
        setChecking(false);
      });
      return;
    }

    let active = true;
    fetch("/api/admin/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { isAdmin?: boolean }) => {
        if (!active) return;
        setIsAdmin(Boolean(data.isAdmin));
      })
      .catch(() => {
        if (!active) return;
        setIsAdmin(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user]);

  // Fetch light summary badges for all 4 modules once authenticated as superadmin
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;

    fetch("/api/admin/emails?folder=inbox&limit=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { counts?: { unread?: number } } | null) => {
        if (!active || !data?.counts) return;
        if (typeof data.counts.unread === "number") {
          setUnreadEmails(data.counts.unread);
        }
      })
      .catch(() => {});

    fetch("/api/admin/prospecting", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { counts?: { prontos?: number } } | null) => {
        if (!active || !data?.counts) return;
        if (typeof data.counts.prontos === "number") {
          setProspectsReady(data.counts.prontos);
        }
      })
      .catch(() => {});

    fetch("/api/admin/parceiros", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { summary?: { saquesAbertosCount?: number } } | null) => {
        if (!active || !data?.summary) return;
        if (typeof data.summary.saquesAbertosCount === "number") {
          setOpenWithdrawals(data.summary.saquesAbertosCount);
        }
      })
      .catch(() => {});

    fetch("/api/admin/users", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { summary?: { totalUnlimitedCount?: number } } | null) => {
        if (!active || !data?.summary) return;
        if (typeof data.summary.totalUnlimitedCount === "number") {
          setUnlimitedUsersCount(data.summary.totalUnlimitedCount);
        }
      })
      .catch(() => {});

    fetch("/api/admin/style-showcase", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { savedCount?: number } | null) => {
        if (!active || !data) return;
        if (typeof data.savedCount === "number") {
          setStyleShowcaseCount(data.savedCount);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isAdmin]);

  function handleSelectSection(sectionId: AdminHubSection) {
    setActiveSection(sectionId);
    if (typeof window !== "undefined") {
      const targetHref =
        HUB_SECTIONS.find((s) => s.id === sectionId)?.href ?? "/admin";
      if (window.location.pathname === "/admin") {
        window.history.replaceState(null, "", `/admin?tab=${sectionId}`);
      } else {
        window.history.replaceState(null, "", targetHref);
      }
    }
  }

  function getBadgeCount(sectionId: AdminHubSection): number {
    switch (sectionId) {
      case "prospeccao":
        return prospectsReady;
      case "roteiros":
        return savedScriptsCount;
      case "emails":
        return unreadEmails;
      case "parceiros":
        return openWithdrawals;
      case "usuarios":
        return unlimitedUsersCount;
      case "estilos":
        return styleShowcaseCount;
    }
  }

  const currentMeta =
    HUB_SECTIONS.find((item) => item.id === activeSection) ?? HUB_SECTIONS[0];

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6FB] text-slate-900 transition-colors duration-150 dark:bg-[#070B16] dark:text-slate-100">
      {/* Unified Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B1124]/95">
        <div className="mx-auto flex max-w-[1400px] maximize-container items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/admin"
              onClick={(e) => {
                if (typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) {
                  e.preventDefault();
                  handleSelectSection("prospeccao");
                }
              }}
              className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B4AF4] to-[#2563EB] text-white shadow-xs">
                <BrandLogo className="size-5 text-white" />
              </span>
              <div className="min-w-0">
                <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
                  Mulebi · Painel Administrativo
                </span>
                <span className="hidden text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:block">
                  Gestão unificada · {currentMeta.label}
                </span>
              </div>
            </Link>
          </div>

          {/* Quick External Destinations */}
          <div className="flex items-center gap-2.5 shrink-0">
            <nav
              aria-label="Atalhos externos do painel"
              className="hidden md:flex items-center gap-4 pr-2 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              <Link
                href="/studio"
                className="inline-flex items-center gap-1 hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
              >
                <span>Estúdio</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </Link>
              <Link
                href="/parceiro"
                className="inline-flex items-center gap-1 hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
              >
                <span>Painel Parceiro</span>
              </Link>
              <Link
                href="/"
                className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
              >
                Página Inicial
              </Link>
            </nav>

            <FullscreenToggleButton variant="compact" className="rounded-xl" />
            <ThemeToggleButton />

            {user ? (
              <div className="flex items-center gap-2">
                {user.email && (
                  <span className="hidden xl:inline-block max-w-[190px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    {user.email}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sair</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle(currentMeta.href)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Entrar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] maximize-container flex-1 px-4 py-5 sm:px-6 lg:px-8">
        {authLoading || checking ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs dark:border-slate-800 dark:bg-[#0F172A]">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-indigo-600 dark:text-indigo-400" />
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              A verificar acesso de administrador supremo…
            </p>
          </div>
        ) : !user ? (
          <div className="mx-auto mt-6 max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-5 shadow-xs dark:border-slate-800 dark:bg-[#0F172A]">
            <ShieldCheck className="mx-auto h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Central Administrativa do Mulebi
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Entre com sua conta de administrador supremo para gerenciar
                Prospecção, Roteiros YouTube, E-mails e Parceiros em um único
                painel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signInWithGoogle(currentMeta.href)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-5 py-3 text-sm font-semibold text-white hover:brightness-110"
            >
              <LogIn className="h-4 w-4" />
              <span>Entrar como Administrador Supremo</span>
            </button>
          </div>
        ) : !isAdmin ? (
          <div className="mx-auto mt-6 max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-center space-y-4 shadow-xs dark:border-rose-800/70 dark:bg-[#0F172A]">
            <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Acesso restrito
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Apenas o administrador supremo pode acessar o hub administrativo
              da plataforma.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <Link
                href="/studio"
                className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Voltar para o Estúdio
              </Link>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Trocar conta
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Unified Cohesive Hub Switcher across all admin modules */}
            <nav
              aria-label="Módulos do Painel Administrativo"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            >
              {HUB_SECTIONS.map((section) => {
                const Icon = section.icon;
                const isActive = activeSection === section.id;
                const badgeCount = getBadgeCount(section.id);

                return (
                  <button
                    key={section.id}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => handleSelectSection(section.id)}
                    className={`group flex items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${
                      isActive
                        ? `${section.activeBgClass} shadow-xs`
                        : "border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-[#0F172A] dark:hover:border-slate-700 dark:hover:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          isActive
                            ? "border-white/70 bg-white shadow-2xs dark:border-slate-700 dark:bg-slate-900"
                            : "border-slate-200/80 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
                        }`}
                      >
                        <Icon className={`h-5 w-5 ${section.accentClass}`} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {section.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {section.subtitle}
                        </p>
                      </div>
                    </div>

                    {badgeCount > 0 && (
                      <span
                        className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
                          section.id === "emails" || section.id === "parceiros"
                            ? "bg-rose-500 text-white"
                            : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Active Management Workspace */}
            <section aria-label={`Área ativa: ${currentMeta.label}`}>
              {activeSection === "prospeccao" && <AdminProspectingWorkspace />}
              {activeSection === "roteiros" && <AdminScriptsWorkspace />}
              {activeSection === "emails" && (
                <AdminEmailInbox
                  embeddedInStudio={false}
                  onUnreadCountChange={(count) => setUnreadEmails(count)}
                />
              )}
              {activeSection === "parceiros" && (
                <AdminPartnersClient embeddedInHub />
              )}
              {activeSection === "usuarios" && (
                <AdminUsersAccessWorkspace
                  onUnlimitedCountChange={setUnlimitedUsersCount}
                />
              )}
              {activeSection === "estilos" && (
                <AdminStyleShowcaseWorkspace
                  onSavedCountChange={setStyleShowcaseCount}
                />
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
