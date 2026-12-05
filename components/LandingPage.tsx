"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  Globe,
  Image as ImageIcon,
  Laptop,
  Link2,
  Loader2,
  LogIn,
  Mail,
  Menu,
  Mic,
  Moon,
  Palette,
  Play,
  Search,
  Sliders,
  Sparkles,
  Sun,
  Target,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import BrandLogo from "@/components/BrandLogo";
import CookieSettingsButton from "@/components/CookieSettingsButton";
import PWAInstallButton from "@/components/PWAInstallButton";
import { useTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/components/AuthProvider";
import type {
  RobotAnimationState,
  RobotExpression,
} from "@/components/mascot/RobotAnimations";

const HeroLaptop3D = dynamic(
  () => import("@/components/mascot/HeroLaptop3D"),
  { ssr: false }
);
const RobotScene = dynamic(
  () => import("@/components/mascot/RobotScene"),
  { ssr: false }
);
import {
  ESTILOS_IMAGEM,
  FAIXAS_PALAVRAS,
  IDIOMAS,
  TONS_TEXTO,
  type EstiloImagemId,
} from "@/lib/types";
import {
  FREE_PLAN,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_FAQS,
  formatBrl,
  type BillingCycle,
} from "@/lib/pricing";
import { LANDING_FAQS } from "@/lib/seo";

type PreviewPresetId = "produtividade" | "voz" | "links" | "noticia";

const PREVIEW_PRESETS: Record<
  PreviewPresetId,
  {
    label: string;
    tema: string;
    tom: string;
    primeiraPessoa: boolean;
    pesquisaWeb: string;
    tituloArtigo: string;
    meta: string;
    secaoTitulo: string;
    secaoParagrafo: string;
    fonte: string;
  }
> = {
  produtividade: {
    label: "Produtividade IA",
    tema: "Guia prático de produtividade com IA no trabalho",
    tom: "Informativo e Didático",
    primeiraPessoa: true,
    pesquisaWeb: "Automática",
    tituloArtigo:
      "Como adotei fluxos de inteligência artificial sem perder minha voz editorial",
    meta: "2.300 palavras · 7 secções · Primeira pessoa · 6 fontes",
    secaoTitulo: "1. O ponto de partida na minha rotina",
    secaoParagrafo:
      "Quando comecei a testar assistentes de escrita em relatórios semanais, percebi rapidamente que o ganho real não está em delegar o pensamento, mas em estruturar melhor a pesquisa inicial e ganhar clareza antes de redigir.",
    fonte: "Harvard Business Review · McKinsey Productivity Report",
  },
  voz: {
    label: "Narração por Voz",
    tema: "Explicação gravada no microfone: bastidores do meu blog",
    tom: "Conversacional e Acessível",
    primeiraPessoa: true,
    pesquisaWeb: "Automática",
    tituloArtigo:
      "Do áudio espontâneo ao artigo publicado: como organizo pautas falando",
    meta: "1.550 palavras · 5 secções · Narração organizada · Estilo 3D",
    secaoTitulo: "1. Por que falar destrava ideias complexas",
    secaoParagrafo:
      "Ao gravar dois minutos explicando um caso real para o Mulébi, a transcrição remove repetições e mantém exatamente os exemplos práticos que vivi em campo antes de redigir cada secção.",
    fonte: "Narração do autor organizada no Estúdio Mulebi",
  },
  links: {
    label: "Links Primários",
    tema: "Análise comparativa baseada em 3 documentações oficiais",
    tom: "Jornalístico e Analítico",
    primeiraPessoa: false,
    pesquisaWeb: "Fonte Primária + Apoio",
    tituloArtigo:
      "O que muda na prática segundo os documentos oficiais analisados",
    meta: "2.300 palavras · 7 secções · 3 fontes primárias · SEO 5/5",
    secaoTitulo: "1. Síntese direta das páginas de referência",
    secaoParagrafo:
      "Partindo das URLs enviadas como fonte primária, cada capítulo preserva os números e critérios publicados originalmente, recorrendo à web apenas para contextualizar datas e termos complementares.",
    fonte: "Fonte primária: documentação oficial enviada · Apoio secundário web",
  },
  noticia: {
    label: "Notícia Tech",
    tema: "Novas diretrizes europeias para modelos abertos de IA",
    tom: "Notícia e Atualidade",
    primeiraPessoa: false,
    pesquisaWeb: "Sempre pesquisar",
    tituloArtigo:
      "O que muda para empresas e desenvolvedores com as novas regras de transparência",
    meta: "1.550 palavras · 5 secções · Terceira pessoa · 8 fontes",
    secaoTitulo: "1. Principais exigências do novo marco regulatório",
    secaoParagrafo:
      "Publicadas nesta semana, as diretrizes estabelecem critérios objetivos de documentação técnica, rastreabilidade de dados de treino e avaliação contínua de riscos para provedores no mercado europeu.",
    fonte: "Comissão Europeia · Reuters Technology",
  },
};

const ENTRY_MODES = [
  {
    num: "01",
    icon: Sparkles,
    titulo: "Comece pelo Título",
    desc: "Digite apenas o tema principal (até 100 caracteres) e clique em Sugerir opções com IA para preencher descrição, palavras-chave, tom e extensão ideais.",
  },
  {
    num: "02",
    icon: Link2,
    titulo: "Cole até 5 Links Primários",
    desc: "Adicione URLs de referência para o estúdio ler o conteúdo real primeiro como Fonte Primária, usando a busca na web apenas como apoio secundário.",
  },
  {
    num: "03",
    icon: Mic,
    titulo: "Explique Falando (Voz)",
    desc: "Grave no microfone com o Mulébi ou envie áudio de até 24 MB. O estúdio transcreve e organiza sua fala em título SEO, tags e roteiro fiel às suas ideias.",
  },
  {
    num: "04",
    icon: Globe,
    titulo: "Sugestões pelo Link do Blog",
    desc: "Informe o endereço do seu blog para descobrir pautas inéditas com histórico anti-repetição e já habilitar o bloco Leia também com links do seu próprio site.",
  },
] as const;

const WORKFLOW_STEPS = [
  {
    num: "01",
    short: "Configure",
    titulo: "Entre por título, links, voz ou link do blog",
    desc: "Escolha o tema, descubra pautas inéditas pelo endereço do seu blog, adicione até 5 links primários ou grave sua explicação no microfone com idioma, tom e estilo visual.",
    detalhe:
      "Ao informar o link do seu blog, o estúdio evita repetir artigos já publicados e prepara referências internas do seu próprio domínio para enriquecer o novo post.",
  },
  {
    num: "02",
    short: "Gere",
    titulo: "Pesquisa, esboço e imagens 1K",
    desc: "O estúdio consulta fontes reais, cria o esboço completo e redige cada secção mantendo continuidade narrativa e gerando uma ilustração exclusiva.",
    detalhe:
      "Acompanhe o Mulébi trabalhando secção a secção, com contexto progressivo anti-repetição e geração de imagens retangulares 1344×768 px (16:9) no design selecionado.",
  },
  {
    num: "03",
    short: "Publique",
    titulo: "Edite, audite SEO e publique direto no Blogger",
    desc: "Alterne entre Prévia, Editor (com pré-visualização e regeneração de imagem) e Auditoria SEO em 5 critérios antes de publicar no Google Blogger ou copiar o HTML.",
    detalhe:
      "Publique direto no Blogger em 1 clique (como rascunho ou na hora) ou ative a publicação automática ao terminar cada geração, com links contextuais discretos, bloco Leia também e 4 opções de saída: baixar ou copiar o HTML completo ou apenas as secções <section>.",
  },
] as const;

const TESTIMONIALS = [
  {
    nome: "Ana Pereira",
    cargo: "Editora de Blog de Tecnologia",
    iniciais: "AP",
    citacao:
      "Antes eu levava quase um dia inteiro para cruzar referências e estruturar guias longos. Agora colo três links oficiais como fonte primária e gero o esboço completo em minutos.",
  },
  {
    nome: "Carlos Mendes",
    cargo: "Estrategista de Conteúdo e SEO",
    iniciais: "CM",
    citacao:
      "A aba de SEO com verificação de título, H2 e densidade, somada à regeneração de imagens direto no Editor, cortou pela metade nosso tempo de revisão antes de publicar.",
  },
  {
    nome: "Mariana Silva",
    cargo: "Criadora de Conteúdo Digital",
    iniciais: "MS",
    citacao:
      "Quando tenho uma ideia na rua, gravo um áudio de dois minutos no estúdio. Ele organiza minha fala em primeira pessoa sem inventar fatos e já entrega o HTML pronto.",
  },
] as const;

const NAV_LINKS = [
  { href: "#inicio", label: "Início" },
  { href: "#recursos", label: "Recursos" },
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#planos", label: "Planos" },
  { href: "#contato", label: "Contato" },
] as const;

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const { user, authError, clearAuthError, signInWithGoogle } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [headerHovered, setHeaderHovered] = useState(false);
  const [laptopHovered, setLaptopHovered] = useState(false);
  const [laptopPinnedOpen, setLaptopPinnedOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [presetId, setPresetId] = useState<PreviewPresetId>("produtividade");
  const [activeImageStyleId, setActiveImageStyleId] =
    useState<EstiloImagemId>("editorial-flat");
  const [activeStep, setActiveStep] = useState<number>(0);
  const [mascotInteractClicks, setMascotInteractClicks] = useState(0);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [loadHero3D, setLoadHero3D] = useState(false);
  const [hero3DReady, setHero3DReady] = useState(false);
  const [loadRobot3D, setLoadRobot3D] = useState(false);
  const robotContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (loadHero3D) return;
    let idleId: number | null = null;
    let timerId: number | null = null;

    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(() => setLoadHero3D(true), {
        timeout: 1200,
      });
    } else if (typeof window !== "undefined") {
      timerId = window.setTimeout(() => setLoadHero3D(true), 650);
    }

    return () => {
      if (
        idleId !== null &&
        typeof window !== "undefined" &&
        typeof window.cancelIdleCallback === "function"
      ) {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null && typeof window !== "undefined") {
        window.clearTimeout(timerId);
      }
    };
  }, [loadHero3D]);

  useEffect(() => {
    if (loadRobot3D) return;
    const node = robotContainerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      const t = window.setTimeout(() => setLoadRobot3D(true), 1200);
      return () => window.clearTimeout(t);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLoadRobot3D(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px 0px", threshold: 0.01 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadRobot3D]);

  // Contact form state
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [assunto, setAssunto] = useState("Dúvida geral");
  const [mensagem, setMensagem] = useState("");
  const [formErro, setFormErro] = useState("");
  const [formEnviado, setFormEnviado] = useState(false);
  const [sendingContact, setSendingContact] = useState(false);

  const preset = PREVIEW_PRESETS[presetId];
  const isLaptopOpen = headerHovered || laptopHovered || laptopPinnedOpen;
  const activeImageStyle =
    ESTILOS_IMAGEM.find((s) => s.id === activeImageStyleId) ??
    ESTILOS_IMAGEM[0];

  async function handleLandingLogin() {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  }

  function handleSelectEnterprise() {
    setAssunto("Plano Personalizado");
    setFormEnviado(false);
    const el = document.getElementById("contato");
    el?.scrollIntoView({ behavior: "smooth" });
  }

  async function handleSubmitContact(e: React.FormEvent) {
    e.preventDefault();
    if (sendingContact) return;
    setFormErro("");

    if (!nome.trim() || nome.trim().length < 2) {
      setFormErro("Informe seu nome para continuarmos.");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setFormErro("Informe um endereço de e-mail válido.");
      return;
    }
    if (!mensagem.trim() || mensagem.trim().length < 10) {
      setFormErro("Escreva uma mensagem com pelo menos 10 caracteres.");
      return;
    }

    setSendingContact(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: nome.trim(),
          email: email.trim(),
          assunto: assunto.trim(),
          mensagem: mensagem.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; erro?: string };
      if (!res.ok || !data.ok) {
        setFormErro(
          data.erro ||
            "Não foi possível enviar sua mensagem agora. Tente novamente."
        );
        return;
      }

      setFormEnviado(true);
      setNome("");
      setEmail("");
      setMensagem("");
    } catch {
      setFormErro("Erro de rede ao enviar mensagem. Tente novamente.");
    } finally {
      setSendingContact(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-150">
      {/* Top Bar — 3-Zone Contract */}
      <header
        onMouseEnter={() => {
          setHeaderHovered(true);
          setLoadHero3D(true);
        }}
        onMouseLeave={() => setHeaderHovered(false)}
        className="sticky top-0 z-40 border-b border-slate-200/80 bg-[#F4F6FB]/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90"
      >
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Zone 1: Brand wordmark (single line) */}
          <a
            href="#inicio"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B4AF4] to-[#2563EB] text-white shadow-sm">
              <BrandLogo className="size-5 text-white" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Mulebi
            </span>
          </a>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Account Sign-In + Primary CTA */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton variant="compact" />
            {user ? (
              <Link
                href="/studio"
                className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {user.photoURL && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.photoURL}
                    alt={user.displayName ?? "Conta"}
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                )}
                <span className="max-w-[110px] truncate">
                  {user.displayName?.split(" ")[0] || "Minha conta"}
                </span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleLandingLogin}
                disabled={signingIn}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-50 disabled:opacity-60 dark:border-indigo-800/60 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/50 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{signingIn ? "A entrar..." : "Entrar"}</span>
              </button>
            )}
            <Link
              href="/studio"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:brightness-110 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <span>{user ? "Abrir Estúdio" : "Começar Grátis"}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label={mobileNavOpen ? "Fechar menu" : "Abrir menu"}
              aria-expanded={mobileNavOpen}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 md:hidden"
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileNavOpen && (
          <nav
            aria-label="Menu móvel"
            className="border-t border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {item.label}
                </a>
              ))}
              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void handleLandingLogin();
                  }}
                  disabled={signingIn}
                  className="mt-1 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2.5 text-sm font-semibold text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{signingIn ? "A entrar..." : "Entrar com Google"}</span>
                </button>
              )}
              <PWAInstallButton
                variant="menu"
                onClickBeforeAction={() => setMobileNavOpen(false)}
              />
            </div>
          </nav>
        )}
      </header>

      {authError && (
        <div
          role="alert"
          className="mx-auto mt-3 flex max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8"
        >
          <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-semibold underline underline-offset-2 shrink-0"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      <main>
        {/* SECTION 1: HERO */}
        <section
          id="inicio"
          className="relative overflow-hidden border-b border-slate-200/70 bg-gradient-to-b from-indigo-50/60 via-[#F4F6FB] to-[#F4F6FB] py-12 sm:py-16 lg:py-20 dark:border-slate-800/70 dark:from-[#0E162E] dark:via-slate-950 dark:to-slate-950"
        >
          <div className="relative mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8">
            {/* Hero Left Copy (immediately visible in SSR HTML) */}
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-[clamp(1.85rem,3.1vw,2.75rem)] font-bold leading-[1.12] tracking-tight text-slate-950 dark:text-white text-balance">
                Explique sua pauta falando no microfone para transformar em post
                para seu blog e{" "}
                <span className="bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] bg-clip-text text-transparent">
                  ganhe dinheiro com AdSense
                </span>
              </h1>

              <p className="max-w-xl text-base sm:text-lg leading-relaxed text-slate-600 dark:text-slate-300">
                Crie artigos completos a partir de um título, cole até 5 links
                como fonte primária, descubra temas inéditos pelo link do seu
                blog ou explique falando no microfone. O estúdio pesquisa na web,
                ilustra cada secção em 6 estilos e publica direto — ou
                automaticamente — no Google Blogger e em HTML limpo.
              </p>

              <ul className="space-y-2.5 text-sm sm:text-[15px] text-slate-700 dark:text-slate-200">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    4 formas de começar: título, até 5 URLs primárias, voz ou link do seu blog
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Links contextuais discretos no texto e bloco &ldquo;Leia também&rdquo; do próprio site
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Até 7 imagens retangulares (16:9) por artigo em 6 estilos com prévia no Editor
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Publicação automática no Google Blogger, auditoria SEO (5 critérios) e HTML em 4 modos
                  </span>
                </li>
              </ul>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  href="/studio"
                  className="inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-6 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition-all duration-150 hover:brightness-110 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <span>Começar Agora Grátis</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#como-funciona"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  <Play className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Ver como funciona</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{FREE_PLAN.artigosMes} artigos grátis/mês</span>
                <span aria-hidden="true">·</span>
                <span>Sem cartão de crédito</span>
                <span aria-hidden="true">·</span>
                <span>{IDIOMAS.length} idiomas</span>
                <span aria-hidden="true">·</span>
                <span>{ESTILOS_IMAGEM.length} estilos visuais</span>
              </div>
            </div>

            {/* Hero Right: Instant SSR Preview + Lazy-Loaded 3D Interactive Laptop */}
            <div className="lg:col-span-6 flex flex-col items-center">
              <div
                onMouseEnter={() => {
                  setLaptopHovered(true);
                  setLoadHero3D(true);
                }}
                onMouseLeave={() => setLaptopHovered(false)}
                className="relative w-full"
              >
                <div className="relative h-[340px] sm:h-[410px] lg:h-[440px] w-full">
                  {/* Instant SSR preview card visible until the 3D laptop paints its first frame */}
                  <div
                    onClick={() => {
                      setLoadHero3D(true);
                      setLaptopPinnedOpen((v) => !v);
                    }}
                    aria-hidden={hero3DReady}
                    className={`absolute inset-0 flex items-center justify-center p-2 sm:p-4 transition-opacity duration-300 ${
                      hero3DReady
                        ? "pointer-events-none opacity-0"
                        : "cursor-pointer opacity-100"
                    }`}
                  >
                    <div className="w-full max-w-[540px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl shadow-indigo-950/10 dark:border-slate-700/80 dark:bg-slate-900">
                      <div className="flex items-center justify-between border-b border-slate-200/80 bg-[#0E162E] px-4 py-2.5 text-white dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#5B4AF4] to-[#2563EB]">
                            <BrandLogo className="size-3.5 text-white" />
                          </span>
                          <span className="text-xs font-bold tracking-tight">
                            Mulebi Studio
                          </span>
                        </div>
                        <span className="text-[11px] font-medium text-indigo-300">
                          {preset.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-12 sm:p-5">
                        <div className="space-y-2 border-b border-slate-100 pb-3 sm:col-span-5 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-4 dark:border-slate-800">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                            Configuração
                          </p>
                          <p className="line-clamp-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {preset.tema}
                          </p>
                          <div className="space-y-1 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <p>Tom: {preset.tom}</p>
                            <p>
                              Voz: {preset.primeiraPessoa ? "1ª Pessoa" : "3ª Pessoa"}
                            </p>
                            <p>Web: {preset.pesquisaWeb}</p>
                          </div>
                        </div>
                        <div className="space-y-2 sm:col-span-7">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            Prévia do Artigo
                          </p>
                          <p className="line-clamp-2 text-sm font-bold leading-snug text-slate-900 dark:text-white">
                            {preset.tituloArtigo}
                          </p>
                          <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            {preset.meta}
                          </p>
                          <p className="line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {preset.secaoParagrafo}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {loadHero3D && (
                    <div
                      className={`h-full w-full transition-opacity duration-300 ${
                        hero3DReady ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      <HeroLaptop3D
                        isOpen={isLaptopOpen}
                        preset={preset}
                        onClickLaptop={() => setLaptopPinnedOpen((v) => !v)}
                        onReady={() => setHero3DReady(true)}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Control Bar below 3D Laptop */}
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-3 py-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => {
                    setLoadHero3D(true);
                    setLaptopPinnedOpen((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isLaptopOpen
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  <Laptop className="h-3.5 w-3.5" />
                  <span>{isLaptopOpen ? "Fechar PC" : "Abrir PC"}</span>
                </button>

                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-slate-700"
                />

                <div
                  role="tablist"
                  aria-label="Exemplos de artigos no estúdio"
                  className="flex flex-wrap items-center gap-1"
                >
                  {(
                    Object.keys(PREVIEW_PRESETS) as PreviewPresetId[]
                  ).map((id) => {
                    const active = presetId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setLoadHero3D(true);
                          setPresetId(id);
                          setLaptopPinnedOpen(true);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        }`}
                      >
                        {PREVIEW_PRESETS[id].label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mt-2 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Passe o cursor no cabeçalho superior ou clique no computador 3D
                para alternar os modos do estúdio
              </p>
            </div>
          </div>
        </section>

        {/* SECTION 2: RECURSOS PODEROSOS & 3 ENTRADAS */}
        <section
          id="recursos"
          className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-[clamp(1.75rem,2.8vw,2.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              Quatro jeitos de começar. Um estúdio completo até a publicação.
            </h2>
            <p className="mt-2.5 text-base text-slate-600 dark:text-slate-400">
              Produza artigos de {FAIXAS_PALAVRAS[0].id.replace("-", " a ")} até{" "}
              {FAIXAS_PALAVRAS[FAIXAS_PALAVRAS.length - 1].id.replace(
                "-",
                " a "
              )}{" "}
              palavras em {TONS_TEXTO.length} tons editoriais com controle total
              de fontes, linkagem interna, imagens e SEO.
            </p>
          </div>

          {/* 4 Creation Modes Strip */}
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {ENTRY_MODES.map((mode) => {
              const Icon = mode.icon;
              return (
                <div
                  key={mode.num}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                        Entrada {mode.num}
                      </span>
                      <Icon className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                    </div>
                    <h3 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
                      {mode.titulo}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      {mode.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Asymmetric Bento Grid of Core Capabilities */}
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {/* 01 — Featured span-2 */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    01
                  </span>
                  <Search className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Pesquisa Web, Links Primários e &ldquo;Leia também&rdquo; do Próprio Site
                </h3>
                <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Cada artigo é redigido secção a secção com resumo cumulativo
                  para não repetir argumentos. URLs informadas atuam como Fonte
                  Primária, as referências são inseridas como links contextuais
                  discretos sobre frases naturais do texto e o bloco &ldquo;Leia
                  também&rdquo; no rodapé recomenda exclusivamente artigos do seu
                  próprio blog.
                </p>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Modos de pesquisa:
                </span>
                <span>Automático</span>
                <span aria-hidden="true">·</span>
                <span>Sempre pesquisar</span>
                <span aria-hidden="true">·</span>
                <span>Desativada</span>
                <span aria-hidden="true">·</span>
                <span>Até 5 URLs primárias</span>
                <span aria-hidden="true">·</span>
                <span>Linkagem interna</span>
              </div>
            </div>

            {/* 02 */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    02
                  </span>
                  <UserCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  1ª ou 3ª Pessoa, {IDIOMAS.length} Idiomas e {TONS_TEXTO.length}{" "}
                  Tons
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Escreva relatos autorais em primeira pessoa ou textos
                  jornalísticos em terceira pessoa em Português (BR/PT), Inglês,
                  Espanhol ou Francês, com 4 faixas de extensão (4 a 8 secções).
                </p>
              </div>
            </div>

            {/* 03 */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    03
                  </span>
                  <ImageIcon className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Pré-visualização e Regeneração de Imagens
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Na aba Editor, cada secção exibe a pré-visualização da imagem
                  atual, campo editável de prompt visual e botão para regenerar
                  instantaneamente sem refazer o texto.
                </p>
              </div>
            </div>

            {/* 04 */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    04
                  </span>
                  <Target className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Auditoria SEO em 5 Critérios
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Acompanhe tempo de leitura, comprimento ideal de título e meta
                  descrição, presença de imagens com alt e tabela exata de
                  ocorrências das suas palavras-chave no título, H2 e corpo.
                </p>
              </div>
            </div>

            {/* 05 */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    05
                  </span>
                  <BarChart3 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Biblioteca, Favoritos e Estatísticas
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Pesquise seus artigos salvos, marque favoritos, visualize
                  gráficos de volume de palavras e imagens por período e defina
                  seu estilo e idioma padrão em Configurações.
                </p>
              </div>
            </div>

            {/* 06 — Full-width editorial bar */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 md:col-span-2 lg:col-span-3 lg:flex-row lg:items-center">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  <span>06</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Publicação Automática no Blogger &amp; Exportação HTML Flexível
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Publique direto no Google Blogger (na hora, em rascunho ou automático) ou exporte HTML em 4 modos
                </h3>
                <p className="max-w-3xl text-sm text-slate-600 dark:text-slate-400">
                  Conecte sua conta Google para selecionar o blog, editar título
                  e marcadores e publicar com 1 clique — ou ative a{" "}
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">
                    Publicação automática no Blogger
                  </strong>{" "}
                  para enviar cada novo artigo ao concluir. Prefere exportar?
                  Baixe ou copie o HTML completo autônomo ou apenas as secções
                  &lt;section&gt; com imagens, negrito &lt;strong&gt; e bloco
                  &ldquo;Leia também&rdquo;.
                </p>
              </div>
              <Link
                href="/studio"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Experimentar no Estúdio</span>
              </Link>
            </div>
          </div>

          {/* Interactive 6 Image Styles Showcase */}
          <div className="mt-10 rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                  <Palette className="h-4 w-4" />
                  <span>6 Estilos Visuais de Ilustração</span>
                </div>
                <h3 className="mt-1.5 text-xl font-bold text-slate-950 dark:text-white">
                  Escolha a identidade visual das imagens do seu artigo
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Todos os 6 estilos ficam disponíveis desde o plano Grátis e
                  geram imagens retangulares 1344×768 px (16:9) livres de textos
                  ou marcas d&apos;água.
                </p>
              </div>
              <Link
                href="/studio"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 whitespace-nowrap shrink-0"
              >
                <span>Testar estilos no Estúdio</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div
                role="tablist"
                aria-label="Estilos de design das imagens"
                className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:col-span-7"
              >
                {ESTILOS_IMAGEM.map((style) => {
                  const isActive = style.id === activeImageStyle.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveImageStyleId(style.id)}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                        isActive
                          ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/35"
                          : "border-slate-200/80 bg-slate-50/60 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <span className="min-w-0 truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                        {style.label}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {style.swatches.map((hex) => (
                          <span
                            key={hex}
                            aria-hidden="true"
                            className="h-3.5 w-3.5 rounded-full border border-black/10 dark:border-white/15"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-950/60 lg:col-span-5">
                <div>
                  <div
                    aria-hidden="true"
                    className="h-24 w-full rounded-lg border border-black/5 dark:border-white/10"
                    style={{
                      background: `linear-gradient(135deg, ${activeImageStyle.swatches[0]} 0%, ${activeImageStyle.swatches[1]} 55%, ${activeImageStyle.swatches[2]} 100%)`,
                    }}
                  />
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <h4 className="text-base font-bold text-slate-950 dark:text-white">
                      {activeImageStyle.label}
                    </h4>
                    <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      1344×768 px · 16:9
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {activeImageStyle.descricao}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span>Até 7 imagens incluídas por artigo</span>
                  <span aria-hidden="true">·</span>
                  <span>Prompt editável no Editor</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: COMO FUNCIONA */}
        <section
          id="como-funciona"
          className="border-y border-slate-200/70 bg-white/75 py-16 lg:py-20 dark:border-slate-800/80 dark:bg-slate-900/40"
        >
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-5 space-y-6">
                <div>
                  <h2 className="text-[clamp(1.75rem,2.8vw,2.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                    Como Funciona na Prática?
                  </h2>
                  <p className="mt-2 text-base text-slate-600 dark:text-slate-400">
                    Em apenas 3 passos, leve sua ideia — por texto, links,
                    áudio ou endereço do seu blog — até o artigo pronto para
                    publicar.
                  </p>
                </div>

                <div className="space-y-3">
                  {WORKFLOW_STEPS.map((step, idx) => {
                    const isSelected = activeStep === idx;
                    return (
                      <button
                        key={step.num}
                        type="button"
                        onClick={() => {
                          setActiveStep(idx);
                          setMascotInteractClicks(0);
                        }}
                        className={`flex w-full items-start gap-4 rounded-2xl border p-4 text-left transition-all duration-150 ${
                          isSelected
                            ? "border-indigo-500/60 bg-indigo-50/70 dark:border-indigo-500/50 dark:bg-indigo-950/30"
                            : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                        }`}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums ${
                            isSelected
                              ? "bg-indigo-600 text-white"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {step.num}
                        </span>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {step.titulo}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            {step.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Visual 3-stage pipeline panel */}
              <div className="lg:col-span-7">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
                  <div className="grid grid-cols-3 gap-3 sm:gap-5">
                    {WORKFLOW_STEPS.map((step, idx) => {
                      const isCurrent = activeStep === idx;
                      return (
                        <button
                          key={step.num}
                          type="button"
                          onClick={() => {
                            setActiveStep(idx);
                            setMascotInteractClicks(0);
                          }}
                          className={`flex flex-col items-center rounded-2xl border p-4 text-center transition-all duration-150 ${
                            isCurrent
                              ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40"
                              : "border-slate-200/80 bg-slate-50/60 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40"
                          }`}
                        >
                          <div
                            className={`mb-3 flex h-12 w-12 items-center justify-center rounded-2xl ${
                              isCurrent
                                ? "bg-gradient-to-br from-[#5B4AF4] to-[#2563EB] text-white shadow-md shadow-indigo-600/20"
                                : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {idx === 0 && <Sliders className="h-5 w-5" />}
                            {idx === 1 && (
                              <BrandLogo
                                variant={isCurrent ? "write" : "static"}
                                className="size-6"
                              />
                            )}
                            {idx === 2 && <Check className="h-5 w-5" />}
                          </div>
                          <span className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                            Passo {step.num}
                          </span>
                          <span className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                            {step.short}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-6 grid grid-cols-1 items-center gap-5 md:grid-cols-[minmax(0,1fr)_220px]">
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          Etapa {WORKFLOW_STEPS[activeStep].num}
                        </span>
                        <Link
                          href="/studio"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 whitespace-nowrap shrink-0"
                        >
                          <span>Abrir no estúdio</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                      <h3 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
                        {WORKFLOW_STEPS[activeStep].titulo}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {WORKFLOW_STEPS[activeStep].detalhe}
                      </p>
                      <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                        <Link
                          href="/mascote"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400"
                        >
                          <span>Explorar Mulébi — Mascote 3D</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>

                    <div
                      ref={robotContainerRef}
                      className="relative flex h-56 flex-col items-center justify-center overflow-hidden rounded-2xl border border-indigo-200/70 bg-gradient-to-b from-indigo-50/80 to-white dark:border-indigo-500/20 dark:from-[#0E162E] dark:to-slate-950"
                    >
                      {loadRobot3D ? (
                        (() => {
                          const stepAnim: RobotAnimationState =
                            mascotInteractClicks % 2 === 1
                              ? "greeting"
                              : activeStep === 0
                              ? "pointing"
                              : activeStep === 1
                              ? "thinking"
                              : "excited";
                          const stepExpr: RobotExpression =
                            stepAnim === "thinking"
                              ? "curious"
                              : stepAnim === "excited"
                              ? "excited"
                              : "happy";
                          return (
                            <RobotScene
                              animation={stepAnim}
                              expression={stepExpr}
                              cameraZ={4.55}
                              scale={1.0}
                              onRobotClick={() =>
                                setMascotInteractClicks((c) => c + 1)
                              }
                              className="h-full w-full"
                              ariaLabel="Mulébi — Mascote 3D do Mulebi demonstrando a etapa selecionada"
                            />
                          );
                        })()
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-indigo-600 dark:text-indigo-400">
                          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600/10 dark:bg-indigo-400/10">
                            <BrandLogo className="size-7" />
                          </span>
                          <span className="text-xs font-semibold">Mulébi 3D</span>
                        </div>
                      )}
                      <span className="pointer-events-none absolute bottom-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Arraste ou clique no Mulébi 3D
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: TESTIMONIALS */}
        <section className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-[clamp(1.75rem,2.8vw,2.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              O que nossos usuários dizem
            </h2>
            <p className="mt-2.5 text-base text-slate-600 dark:text-slate-400">
              Quem publica com frequência ganha velocidade mantendo fontes
              verificáveis, voz própria e controle editorial.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            {TESTIMONIALS.map((item) => (
              <figure
                key={item.nome}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <blockquote className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  “{item.citacao}”
                </blockquote>
                <figcaption className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5B4AF4] to-[#2563EB] text-xs font-bold text-white">
                    {item.iniciais}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {item.nome}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {item.cargo}
                    </div>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        {/* SECTION 5: PLANOS E PREÇOS + PARCEIROS */}
        <section
          id="planos"
          className="border-t border-slate-200/70 bg-white/60 py-16 lg:py-20 dark:border-slate-800/80 dark:bg-slate-900/30"
        >
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-[clamp(1.75rem,2.8vw,2.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Planos e preços transparentes em Real
              </h2>
              <p className="mt-2.5 text-base text-slate-600 dark:text-slate-400">
                Comece grátis sem cartão ou escolha o volume ideal para o seu
                blog. Todos os planos incluem os 6 estilos de imagem e narração
                por voz.
              </p>

              {/* Alternador Mensal | Anual */}
              <div className="mt-6 inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setBillingCycle("monthly")}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    billingCycle === "monthly"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  Mensal
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle("yearly")}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    billingCycle === "yearly"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span>Anual</span>
                  <span
                    className={`text-[11px] font-bold ${
                      billingCycle === "yearly"
                        ? "text-amber-200"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    2 meses grátis
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
              {/* Plano Grátis */}
              <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {FREE_PLAN.nome}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {FREE_PLAN.descricao}
                      </p>
                    </div>
                    <FileText className="h-5 w-5 shrink-0 text-slate-400" />
                  </div>

                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-slate-950 dark:text-white tabular-nums">
                      {formatBrl(FREE_PLAN.precoMensalBrl)}
                    </span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      / mês
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Sem cartão · Todos os 6 estilos de imagem
                  </p>

                  <ul className="mt-6 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                    {FREE_PLAN.recursos.map((recurso) => (
                      <li key={recurso} className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{recurso}</span>
                      </li>
                    ))}
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>Narração por voz e até 5 links primários</span>
                    </li>
                  </ul>
                </div>

                <Link
                  href="/studio"
                  className="mt-8 inline-flex w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  Começar grátis
                </Link>
              </div>

              {/* 3 Planos pagos: Starter, Pro, Agência */}
              {SUBSCRIPTION_PLANS.map((plan) => {
                const isPopular = plan.destaque === "popular";
                const isBestValue = plan.destaque === "melhor-valor";
                const displayPrice =
                  billingCycle === "yearly"
                    ? plan.equivalenteMensalAnualBrl
                    : plan.precoMensalBrl;

                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col justify-between rounded-2xl bg-white p-6 dark:bg-slate-900 ${
                      isPopular
                        ? "border-2 border-indigo-600 shadow-lg shadow-indigo-950/10 dark:border-indigo-500"
                        : isBestValue
                        ? "border-2 border-blue-500/70 shadow-md shadow-blue-950/5 dark:border-blue-400/70"
                        : "border border-slate-200/90 dark:border-slate-800"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          {isPopular && (
                            <span className="mb-0.5 block text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                              Mais popular
                            </span>
                          )}
                          {isBestValue && (
                            <span className="mb-0.5 block text-xs font-semibold text-blue-600 dark:text-blue-400">
                              Melhor custo-benefício
                            </span>
                          )}
                          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                            {plan.nome}
                          </h3>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {plan.descricao}
                          </p>
                        </div>
                        <Sparkles className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      </div>

                      <div className="mt-6 flex items-baseline gap-1.5">
                        <span className="font-mono text-3xl font-bold text-slate-950 dark:text-white tabular-nums">
                          {formatBrl(displayPrice)}
                        </span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          / mês
                        </span>
                      </div>

                      {billingCycle === "yearly" ? (
                        <p className="mt-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                          cobrado {formatBrl(plan.precoAnualBrl)} por ano
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          ou {formatBrl(plan.precoAnualBrl)} por ano (equivale a{" "}
                          {formatBrl(plan.equivalenteMensalAnualBrl)}/mês)
                        </p>
                      )}

                      <ul className="mt-6 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            <strong className="font-semibold text-slate-900 dark:text-white">
                              {plan.artigosMes} artigos por mês
                            </strong>{" "}
                            (até 3.200 palavras)
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            Até {plan.imagensPorArtigo} imagens 1K por artigo (
                            <strong className="font-semibold text-slate-900 dark:text-white">
                              {plan.imagensMes} imagens/mês
                            </strong>
                            )
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            6 estilos visuais, narração por voz e links primários
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            Auditoria SEO, pesquisa web e exportação HTML
                          </span>
                        </li>
                      </ul>
                    </div>

                    <Link
                      href={`/studio?assinar=${plan.id}&ciclo=${billingCycle}`}
                      className={`mt-8 inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold transition-all whitespace-nowrap ${
                        isPopular
                          ? "bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] text-white shadow-md shadow-indigo-600/20 hover:brightness-110"
                          : "border border-indigo-600/30 bg-indigo-50/60 text-indigo-700 hover:bg-indigo-100/70 dark:border-indigo-500/40 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                      }`}
                    >
                      Assinar {plan.nome}
                    </Link>
                  </div>
                );
              })}
            </div>

            <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Cancele quando quiser · Os artigos não usados não acumulam para o
              mês seguinte · Pagamentos via Pix, Cartão ou Boleto em Real (R$)
              pela Cakto.
            </p>

            {/* Plano Personalizado + Programa de Parceiros */}
            <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white px-6 py-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Precisa de mais volume ou plano sob medida?
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Atendemos agências e redações com cotas personalizadas.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSelectEnterprise}
                  className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  Falar com vendas
                </button>
              </div>

              <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 px-6 py-5 sm:flex-row sm:items-center dark:border-indigo-900/50 dark:bg-indigo-950/25">
                <div className="flex items-start gap-3">
                  <Users className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Programa de Parceiros: 20% a 35% recorrente
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      20% no Starter e 35% no Pro e Agência em todas as
                      renovações, com link próprio, QR Code e saque via Pix a
                      partir de R$ 50,00.
                    </p>
                  </div>
                </div>
                <Link
                  href="/parceiro"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
                >
                  <span>Painel Parceiro</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Perguntas sobre as assinaturas */}
            <div className="mt-12 rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-lg font-bold text-slate-950 dark:text-white">
                Perguntas sobre as assinaturas
              </h3>
              <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {SUBSCRIPTION_FAQS.map((item) => (
                  <div key={item.q} className="space-y-1.5">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {item.q}
                    </h4>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.a}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 6: FAQ */}
        <section
          id="faq"
          className="mx-auto max-w-[920px] px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="text-center">
            <h2 className="text-[clamp(1.75rem,2.8vw,2.35rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              Perguntas Frequentes
            </h2>
            <p className="mt-2.5 text-base text-slate-600 dark:text-slate-400">
              Tudo o que você precisa saber sobre geração por voz, links
              primários, pautas pelo link do blog, imagens e exportação HTML no Mulebi.
            </p>
          </div>

          <div className="mt-10 divide-y divide-slate-200/80 rounded-2xl border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {LANDING_FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-6 py-4.5 text-left text-sm sm:text-[15px] font-semibold text-slate-900 transition-colors hover:bg-slate-50/70 dark:text-white dark:hover:bg-slate-800/40"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                        isOpen ? "rotate-180 text-indigo-600 dark:text-indigo-400" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 7: CONTATO */}
        <section
          id="contato"
          className="border-t border-slate-200/70 bg-white/70 py-16 lg:py-20 dark:border-slate-800/80 dark:bg-slate-900/35"
        >
          <div className="mx-auto grid max-w-[1120px] grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5 space-y-4">
              <h2 className="text-[clamp(1.75rem,2.6vw,2.2rem)] font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Fale com nossa equipa
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
                Tem dúvidas sobre planos empresariais, programa de parceiros ou
                fluxo editorial? Envie uma mensagem e retornaremos rapidamente.
              </p>
              <div className="pt-2 text-xs font-medium text-slate-500 dark:text-slate-400 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Atendimento dedicado em português</span>
                </div>
                <p>Resposta em até 1 dia útil · Segunda a Sexta</p>
              </div>
            </div>

            <div className="lg:col-span-7">
              {formEnviado ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    <h3 className="text-base font-bold">
                      Mensagem enviada com sucesso
                    </h3>
                  </div>
                  <p className="mt-2 text-sm text-emerald-800/90 dark:text-emerald-200/90">
                    Obrigado pelo contacto. Enquanto nossa equipa responde, você
                    já pode testar gratuitamente o estúdio de artigos.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Link
                      href="/studio"
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <span>Abrir Estúdio</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setFormEnviado(false)}
                      className="rounded-xl border border-emerald-300 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/60 dark:border-emerald-800 dark:text-emerald-300"
                    >
                      Enviar outra mensagem
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmitContact}
                  noValidate
                  className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="contato-nome"
                        className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Nome
                      </label>
                      <input
                        id="contato-nome"
                        type="text"
                        value={nome}
                        onChange={(e) => setNome(e.target.value)}
                        placeholder="Seu nome completo"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="contato-email"
                        className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        E-mail
                      </label>
                      <input
                        id="contato-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="voce@empresa.com"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="contato-assunto"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Assunto
                    </label>
                    <select
                      id="contato-assunto"
                      value={assunto}
                      onChange={(e) => setAssunto(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="Dúvida geral">Dúvida geral</option>
                      <option value="Assinaturas">Assinaturas</option>
                      <option value="Plano Personalizado">
                        Plano Personalizado
                      </option>
                      <option value="Programa de Parceiros">
                        Programa de Parceiros
                      </option>
                      <option value="Suporte técnico">Suporte técnico</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="contato-mensagem"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Mensagem
                    </label>
                    <textarea
                      id="contato-mensagem"
                      rows={3}
                      value={mensagem}
                      onChange={(e) => setMensagem(e.target.value)}
                      placeholder="Conte como pretende usar o Mulebi no seu blog…"
                      className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>

                  {formErro && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-rose-600 dark:text-rose-400"
                    >
                      {formErro}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={sendingContact}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-60"
                  >
                    {sendingContact ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Enviando…</span>
                      </>
                    ) : (
                      <>
                        <span>Enviar Mensagem</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>

        {/* FINAL CTA BANNER */}
        <section className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0E162E] via-[#131F44] to-[#1E3A8A] px-6 py-8 sm:px-10 sm:py-10 text-white">
            <div className="relative z-10 flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10">
                  <BrandLogo className="size-7 text-white" />
                </span>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-balance">
                    Pronto para publicar seu próximo artigo em minutos?
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Teste gratuitamente no estúdio com 2 artigos e 14 imagens
                    por mês — por título, links primários, link do blog ou voz.
                  </p>
                </div>
              </div>
              <Link
                href="/studio"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/40 transition-all hover:brightness-110 whitespace-nowrap shrink-0"
              >
                <span>Começar Agora</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET FOOTER */}
      <footer className="bg-[#0B1124] text-slate-300 border-t border-slate-800/80">
        <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B4AF4] to-[#2563EB] text-white">
                <BrandLogo className="size-5 text-white" />
              </span>
              <div>
                <span className="block text-sm font-bold text-white">
                  Mulebi
                </span>
                <span className="block text-xs text-slate-400">
                  Gerador de Artigos para Blogs com IA
                </span>
              </div>
            </div>

            <nav
              aria-label="Navegação do rodapé"
              className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-400"
            >
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="hover:text-white transition-colors whitespace-nowrap"
                >
                  {item.label}
                </a>
              ))}
              <a
                href="#faq"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Perguntas Frequentes
              </a>
              <Link
                href="/mascote"
                className="text-cyan-300 hover:text-white transition-colors whitespace-nowrap"
              >
                Mulébi 3D
              </Link>
              <Link
                href="/studio"
                className="text-indigo-300 hover:text-white transition-colors whitespace-nowrap"
              >
                Abrir Estúdio
              </Link>
            </nav>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
              >
                {theme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Tema claro</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>Tema escuro</span>
                  </>
                )}
              </button>
              <span className="text-xs text-slate-500">
                © 2026 Mulebi. Todos os direitos reservados.
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <nav
              aria-label="Documentos legais e transparência"
              className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400"
            >
              <Link
                href="/sobre"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Sobre nós
              </Link>
              <Link
                href="/termos-de-uso"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Termos de Uso
              </Link>
              <Link
                href="/privacidade"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Política de Privacidade (LGPD)
              </Link>
              <Link
                href="/politica-de-cookies"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Política de Cookies
              </Link>
              <Link
                href="/reembolso-e-cancelamento"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Reembolso e Cancelamento
              </Link>
              <Link
                href="/termos-parceiros"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Termos de Parceiros
              </Link>
              <Link
                href="/parceiro"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Painel Parceiro
              </Link>
              <Link
                href="/llms.txt"
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                llms.txt
              </Link>
              <CookieSettingsButton />
            </nav>
            <span className="text-[11px] text-slate-500">
              Transparência editorial · Pagamentos processados via Cakto (Pix,
              Cartão e Boleto)
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
