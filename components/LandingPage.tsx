"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Expand,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  LogIn,
  Mail,
  Menu,
  Mic,
  Moon,
  Palette,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import BrandLogo from "@/components/BrandLogo";
import CookieSettingsButton from "@/components/CookieSettingsButton";
import FullscreenToggleButton from "@/components/FullscreenToggleButton";
import PWAInstallButton from "@/components/PWAInstallButton";
import { useTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/components/AuthProvider";
import { ESTILOS_IMAGEM, type EstiloImagemId } from "@/lib/types";
import {
  FREE_PLAN,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_FAQS,
  formatBrl,
  type BillingCycle,
} from "@/lib/pricing";
import { LANDING_FAQS } from "@/lib/seo";

// ---------- dados estáticos da landing ----------

type PreviewPresetId = "produtividade" | "voz" | "links" | "noticia";

const PREVIEW_PRESETS: Record<
  PreviewPresetId,
  { label: string; tema: string; tom: string; meta: string; secao: string }
> = {
  produtividade: {
    label: "Produtividade IA",
    tema: "Guia prático de produtividade com IA no trabalho",
    tom: "Informativo · Primeira pessoa",
    meta: "2.300 palavras · 7 secções · 6 fontes",
    secao:
      "1. O ponto de partida na minha rotina — Quando comecei a testar assistentes de escrita em relatórios semanais, percebi que o ganho real está em estruturar a pesquisa inicial e ganhar clareza antes de redigir.",
  },
  voz: {
    label: "Narração por Voz",
    tema: "Bastidores do meu blog gravados no microfone",
    tom: "Conversacional · Primeira pessoa",
    meta: "1.550 palavras · 5 secções · Narração organizada",
    secao:
      "1. Por que falar destrava ideias complexas — Dois minutos de áudio para o Mulébi: a transcrição mantém os exemplos reais e remove repetições antes da redação.",
  },
  links: {
    label: "Links Primários",
    tema: "Análise baseada em 3 documentações oficiais",
    tom: "Jornalístico · Terceira pessoa",
    meta: "2.300 palavras · 3 fontes primárias · SEO 5/5",
    secao:
      "1. Síntese direta das páginas de referência — Partindo das URLs enviadas como fonte primária, cada capítulo preserva os números e critérios publicados originalmente.",
  },
  noticia: {
    label: "Notícia Tech",
    tema: "Novas diretrizes europeias para modelos abertos de IA",
    tom: "Notícia · Terceira pessoa",
    meta: "1.550 palavras · 5 secções · 8 fontes",
    secao:
      "1. Principais exigências do novo marco regulatório — As diretrizes estabelecem critérios objectivos de documentação técnica e rastreabilidade de dados de treino.",
  },
};

const ENTRY_MODES = [
  {
    num: "01",
    icon: Sparkles,
    titulo: "Comece pelo Título",
    desc: "Digite o tema (até 100 caracteres) e clique em Sugerir opções com IA para preencher descrição, palavras-chave, tom e extensão ideais.",
  },
  {
    num: "02",
    icon: Link2,
    titulo: "Cole até 5 Links Primários",
    desc: "Adicione URLs de referência para o estúdio ler o conteúdo real primeiro como Fonte Primária e usar a busca na web como apoio secundário.",
  },
  {
    num: "03",
    icon: Mic,
    titulo: "Explique Falando (Voz)",
    desc: "Grave no microfone com o Mulébi ou envie áudio até 24 MB. Transcreve e organiza sua fala em título SEO, tags e roteiro fiel às suas ideias.",
  },
  {
    num: "04",
    icon: Globe,
    titulo: "Sugestões pelo Link do Blog",
    desc: "Informe o endereço do seu blog para descobrir pautas inéditas com histórico anti-repetição e activar o bloco Leia também.",
  },
] as const;

const WORKFLOW_STEPS = [
  {
    num: "01",
    titulo: "Configure por título, links, voz ou blog",
    desc: "Escolha tema, idioma, tom, estilo visual e extensão. Ao informar o link do blog, o estúdio evita repetir artigos já publicados.",
  },
  {
    num: "02",
    titulo: "Pesquisa, esboço e imagens 1K",
    desc: "O estúdio consulta fontes reais, cria o esboço e redige cada secção mantendo continuidade narrativa, com uma ilustração 1344×768 por secção.",
  },
  {
    num: "03",
    titulo: "Edite, audite SEO e publique no Blogger",
    desc: "Alterne entre Prévia, Editor com regeneração de imagem e Auditoria SEO em 5 critérios. Publique direto no Blogger ou exporte HTML em 4 modos.",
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
  { href: "#faq", label: "FAQ" },
  { href: "#contato", label: "Contato" },
] as const;

// ---------- componente ----------

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const { user, signInWithGoogle } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [presetId, setPresetId] = useState<PreviewPresetId>("produtividade");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [styleShowcaseUrls, setStyleShowcaseUrls] = useState<
    Partial<Record<EstiloImagemId, string>>
  >({});
  const [failedShowcaseIds, setFailedShowcaseIds] = useState<
    Partial<Record<EstiloImagemId, boolean>>
  >({});
  const [previewStyleId, setPreviewStyleId] =
    useState<EstiloImagemId | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/style-showcase", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            items?: Array<{ styleId?: EstiloImagemId; imageUrl?: string }>;
          } | null
        ) => {
          if (!active || !Array.isArray(data?.items)) return;
          const nextMap: Partial<Record<EstiloImagemId, string>> = {};
          for (const item of data.items) {
            if (item?.styleId && typeof item.imageUrl === "string" && item.imageUrl) {
              nextMap[item.styleId] = item.imageUrl;
            }
          }
          setStyleShowcaseUrls(nextMap);
        }
      )
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!previewStyleId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPreviewStyleId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewStyleId]);

  const previewStyle = useMemo(
    () => ESTILOS_IMAGEM.find((s) => s.id === previewStyleId) ?? null,
    [previewStyleId]
  );
  const previewImageUrl =
    previewStyleId && !failedShowcaseIds[previewStyleId]
      ? styleShowcaseUrls[previewStyleId]
      : undefined;

  const preset = PREVIEW_PRESETS[presetId];
  const allFaqs = useMemo(
    () => [...LANDING_FAQS, ...SUBSCRIPTION_FAQS],
    []
  );

  async function handleLogin() {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-[#1E2448] dark:bg-[#0B0E1F] dark:text-slate-100 font-[family-name:var(--font-jakarta,'Plus_Jakarta_Sans')]">
      {/* ANNOUNCEMENT */}
      <div className="bg-[#1E2448] text-white text-center text-xs sm:text-sm py-2 px-4">
        🎙️ Novo: explique a sua pauta <b className="text-[#b9b0ff]">falando no microfone</b> e publique direto no Google Blogger — comece grátis, sem cartão.
      </div>

      {/* NAV */}
      <header className="sticky top-0 z-50 backdrop-blur bg-[#F4F6FB]/85 dark:bg-[#0B0E1F]/85 border-b border-slate-200 dark:border-white/10">
        <div className="max-w-6xl maximize-container mx-auto px-5 h-[68px] flex items-center justify-between">
          <Link href="#inicio" className="flex items-center gap-2.5 font-extrabold text-lg">
            <BrandLogo className="size-8 text-[#5B4AF4]" ariaLabel="Mulebi" />
            Mulebi
          </Link>

          <nav className="hidden md:flex gap-7 text-sm font-semibold">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} className="hover:text-[#5B4AF4] transition">
                {l.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <FullscreenToggleButton
              variant="compact"
              className="rounded-lg"
            />
            <button
              onClick={toggleTheme}
              aria-label="Alternar tema"
              className="hidden sm:inline-flex items-center justify-center size-9 rounded-lg border border-slate-200 dark:border-white/10 hover:border-[#5B4AF4] transition"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>

            {user ? (
              <Link
                href="/studio"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white text-sm font-bold px-4 py-2.5 shadow-[0_8px_24px_rgba(91,74,244,0.35)] transition"
              >
                Abrir Estúdio <ArrowRight className="size-4" />
              </Link>
            ) : (
              <>
                <button
                  onClick={handleLogin}
                  disabled={signingIn}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-sm font-bold px-3.5 py-2.5 hover:border-[#5B4AF4] transition"
                >
                  <LogIn className="size-4" /> Entrar
                </button>
                <Link
                  href="/studio"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white text-sm font-bold px-4 py-2.5 shadow-[0_8px_24px_rgba(91,74,244,0.35)] transition"
                >
                  Começar grátis
                </Link>
              </>
            )}

            <button
              className="md:hidden size-9 inline-flex items-center justify-center"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Menu"
            >
              {mobileNavOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E1F] px-5 py-4 flex flex-col gap-3 text-sm font-semibold">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} onClick={() => setMobileNavOpen(false)}>
                {l.label}
              </a>
            ))}
          </div>
        )}
      </header>

      {/* HERO */}
      <section id="inicio" className="pt-16 pb-10">
        <div className="max-w-6xl maximize-container mx-auto px-5 grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">
              ● Estúdio de IA para blogs
            </span>
            <h1 className="mt-5 text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.1]">
              Da ideia ao artigo <span className="text-[#5B4AF4]">publicado</span> em poucos minutos
            </h1>
            <p className="mt-5 text-lg text-slate-600 dark:text-slate-300 max-w-xl">
              Comece por um título, cole até 5 links como fonte primária, descubra pautas pelo link do seu blog ou explique falando no microfone. O estúdio pesquisa, ilustra em 6 estilos e publica direto no Google Blogger.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/studio"
                className="inline-flex items-center gap-2 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white font-bold px-6 py-3.5 shadow-[0_8px_24px_rgba(91,74,244,0.35)] transition"
              >
                Criar meu primeiro artigo <ArrowRight className="size-4" />
              </Link>
              <a
                href="#como-funciona"
                className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 font-bold px-6 py-3.5 hover:border-[#5B4AF4] transition"
              >
                Ver como funciona
              </a>
            </div>
            <div className="mt-7 flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
              <div className="flex -space-x-2">
                {["AP", "CM", "MS"].map((i) => (
                  <span
                    key={i}
                    className="size-8 rounded-full bg-gradient-to-br from-[#5B4AF4] to-[#8d7bff] text-white text-xs font-bold flex items-center justify-center ring-2 ring-[#F4F6FB] dark:ring-[#0B0E1F]"
                  >
                    {i}
                  </span>
                ))}
              </div>
              <div>
                <span className="text-amber-500 tracking-wider">★★★★★</span>
                <div className="text-xs">2 artigos grátis/mês · sem cartão de crédito</div>
              </div>
            </div>
          </div>

          {/* Preview card */}
          <div className="rounded-2xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 shadow-[0_12px_40px_rgba(30,36,72,0.08)] overflow-hidden">
            <div className="flex items-center gap-1.5 px-4 py-3 border-b border-slate-200 dark:border-white/10">
              <span className="size-2.5 rounded-full bg-[#ff5f57]" />
              <span className="size-2.5 rounded-full bg-[#febc2e]" />
              <span className="size-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-2 text-xs text-slate-500">Mulebi Studio</span>
            </div>
            <div className="p-5">
              <div className="flex flex-wrap gap-1.5 mb-3">
                {(Object.keys(PREVIEW_PRESETS) as PreviewPresetId[]).map((id) => (
                  <button
                    key={id}
                    onClick={() => setPresetId(id)}
                    className={`text-xs font-semibold px-3 py-1.5 rounded-full transition ${
                      id === presetId
                        ? "bg-[#5B4AF4] text-white"
                        : "bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                    }`}
                  >
                    {PREVIEW_PRESETS[id].label}
                  </button>
                ))}
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-3.5 py-3 text-sm mb-2.5 flex items-center gap-2.5">
                <Sparkles className="size-4 text-[#5B4AF4] shrink-0" />
                <span className="text-slate-700 dark:text-slate-200">{preset.tema}</span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-3.5 py-3 text-xs text-slate-500 flex items-center gap-2.5 mb-3.5">
                <FileText className="size-4 text-[#5B4AF4] shrink-0" />
                {preset.tom} · {preset.meta}
              </div>

              <div className="rounded-lg bg-[#1E2448] text-slate-200 text-xs p-4 leading-relaxed">
                {preset.secao}
              </div>

              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>Gerando secção 5 de 7…</span>
                <span className="text-[#5B4AF4] font-bold">72%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden mt-1.5">
                <div className="h-full w-[72%] bg-gradient-to-r from-[#5B4AF4] to-[#8d7bff] rounded-full" />
              </div>

              <Link
                href="/studio"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white font-bold py-3 transition"
              >
                Abrir no Estúdio <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* TRUST STRIP */}
      <div className="border-y border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.02]">
        <div className="max-w-6xl maximize-container mx-auto px-5 py-5 flex flex-wrap items-center justify-around gap-5 text-sm font-bold">
          <div className="flex items-center gap-2"><Sparkles className="size-5 text-[#5B4AF4]" /> 4 formas de começar</div>
          <div className="flex items-center gap-2"><Globe className="size-5 text-[#5B4AF4]" /> 5 idiomas · 6 tons</div>
          <div className="flex items-center gap-2"><ImageIcon className="size-5 text-[#5B4AF4]" /> Até 7 imagens 1K por artigo</div>
          <div className="flex items-center gap-2"><Check className="size-5 text-[#5B4AF4]" /> Publicação automática no Blogger</div>
        </div>
      </div>

      {/* 4 WAYS */}
      <section id="recursos" className="py-20">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">4 formas de começar</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Quatro jeitos de começar. Um estúdio até a publicação.</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">Produza artigos de 800 a 3.200 palavras em 6 tons editoriais, com controlo de fontes, linkagem interna, imagens e SEO.</p>
          </div>

          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {ENTRY_MODES.map(({ num, icon: Icon, titulo, desc }) => (
              <div
                key={num}
                className="group rounded-2xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 p-6 transition hover:-translate-y-1.5 hover:shadow-[0_12px_40px_rgba(30,36,72,0.08)] hover:border-transparent"
              >
                <div className="text-xs font-bold text-[#5B4AF4] mb-3.5">Entrada {num}</div>
                <div className="size-11 rounded-xl bg-[#5B4AF4]/10 text-[#5B4AF4] flex items-center justify-center mb-4">
                  <Icon className="size-5" />
                </div>
                <h3 className="text-base font-bold mb-2">{titulo}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* STYLES BAND */}
      <section id="estilos" className="py-20 bg-[#1E2448] text-white">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-white/10 text-white text-xs font-bold px-3 py-1.5">
              <Palette className="size-3.5 mr-1.5" /> 6 estilos visuais
            </span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Escolha a identidade visual das imagens</h2>
            <p className="mt-3 text-slate-300">Todos os 6 estilos estão disponíveis desde o plano Grátis e geram imagens 16:9 (1344×768 px), sem texto nem marca d&apos;água.</p>
          </div>

          <div className="mt-11 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {ESTILOS_IMAGEM.map((estilo) => {
              const showcaseUrl = !failedShowcaseIds[estilo.id]
                ? styleShowcaseUrls[estilo.id]
                : undefined;

              return (
                <article
                  key={estilo.id}
                  className="group rounded-2xl bg-white/[0.06] border border-white/10 p-4 transition hover:border-white/25 hover:bg-white/[0.08]"
                >
                  <div
                    className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-white/10"
                    style={{
                      background: `linear-gradient(135deg, ${estilo.swatches[0]}, ${estilo.swatches[1]} 60%, ${estilo.swatches[2]})`,
                    }}
                  >
                    {showcaseUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewStyleId(estilo.id)}
                        aria-label={`Ampliar exemplo do estilo ${estilo.label}`}
                        className="relative block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={showcaseUrl}
                          alt={`Exemplo de imagem gerada no estilo ${estilo.label}`}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={() =>
                            setFailedShowcaseIds((prev) => ({
                              ...prev,
                              [estilo.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-lg bg-slate-950/70 px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 backdrop-blur-xs">
                          <Expand className="size-3" />
                          <span>Ampliar</span>
                        </span>
                      </button>
                    ) : (
                      <div className="flex h-full w-full items-end justify-between bg-gradient-to-t from-slate-950/50 via-transparent to-transparent p-3">
                        <span className="text-[11px] font-medium text-white/85">
                          16:9 · 1344×768
                        </span>
                        <div className="flex items-center gap-1">
                          {estilo.swatches.map((hex) => (
                            <span
                              key={hex}
                              className="size-3 rounded-full border border-white/50"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold leading-snug text-white">
                        {estilo.label}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {estilo.descricao}
                      </p>
                    </div>
                    <div
                      className="flex shrink-0 items-center gap-1 pt-1"
                      aria-hidden="true"
                    >
                      {estilo.swatches.map((hex) => (
                        <span
                          key={hex}
                          className="size-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="como-funciona" className="py-20">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">Como funciona</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Da ideia ao post em 3 passos</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">Leve sua ideia — por texto, links, áudio ou endereço do blog — até o artigo pronto para publicar.</p>
          </div>

          <div className="mt-12 grid md:grid-cols-3 gap-6">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.num} className="relative">
                <div className="size-11 rounded-full bg-[#5B4AF4] text-white font-extrabold text-lg flex items-center justify-center shadow-[0_8px_20px_rgba(91,74,244,0.35)] mb-4">
                  {step.num}
                </div>
                <h3 className="text-lg font-bold mb-2">{step.titulo}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* TESTIMONIALS */}
      <section className="py-20 bg-white dark:bg-white/[0.02]">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">O que dizem os usuários</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Velocidade com fontes verificáveis e voz própria</h2>
          </div>

          <div className="mt-12 grid md:grid-cols-3 gap-6">
            {TESTIMONIALS.map((t) => (
              <div key={t.nome} className="rounded-2xl bg-[#F4F6FB] dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 p-7">
                <div className="text-amber-500 tracking-wider mb-3">★★★★★</div>
                <p className="text-[15px] mb-5">&ldquo;{t.citacao}&rdquo;</p>
                <div className="flex items-center gap-3">
                  <div className="size-11 rounded-full bg-gradient-to-br from-[#5B4AF4] to-[#8d7bff] text-white font-bold text-sm flex items-center justify-center">
                    {t.iniciais}
                  </div>
                  <div>
                    <div className="font-bold text-sm">{t.nome}</div>
                    <div className="text-xs text-slate-500">{t.cargo}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="planos" className="py-20">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">Planos em Real</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Planos e preços transparentes</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">Comece grátis sem cartão ou escolha o volume ideal. Todos incluem os 6 estilos de imagem e a narração por voz.</p>

            <div className="mt-6 inline-flex items-center rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] p-1">
              <button
                onClick={() => setBillingCycle("monthly")}
                className={`px-4 py-1.5 text-sm font-bold rounded-full transition ${
                  billingCycle === "monthly" ? "bg-[#5B4AF4] text-white" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Mensal
              </button>
              <button
                onClick={() => setBillingCycle("yearly")}
                className={`px-4 py-1.5 text-sm font-bold rounded-full transition ${
                  billingCycle === "yearly" ? "bg-[#5B4AF4] text-white" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Anual · 2 meses grátis
              </button>
            </div>
          </div>

          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {/* Free */}
            <PlanCard
              nome={FREE_PLAN.nome}
              desc={FREE_PLAN.descricao}
              preco="R$ 0"
              periodo="/mês"
              rodape="Sem cartão de crédito"
              recursos={FREE_PLAN.recursos}
              ctaLabel="Começar grátis"
              ctaHref="/studio"
            />

            {SUBSCRIPTION_PLANS.map((plan) => {
              const isYearly = billingCycle === "yearly";
              const preco = isYearly
                ? formatBrl(plan.equivalenteMensalAnualBrl)
                : formatBrl(plan.precoMensalBrl);
              const rodape = isYearly
                ? `${formatBrl(plan.precoAnualBrl)}/ano · 2 meses grátis`
                : `ou ${formatBrl(plan.precoAnualBrl)}/ano`;

              return (
                <PlanCard
                  key={plan.id}
                  nome={plan.nome}
                  desc={plan.descricao}
                  preco={preco}
                  periodo="/mês"
                  rodape={rodape}
                  destaque={plan.destaque === "popular"}
                  recursos={[
                    `${plan.artigosMes} artigos/mês (até 3.200 palavras)`,
                    `Até ${plan.imagensPorArtigo} imagens 1K por artigo (${plan.imagensMes}/mês)`,
                    "6 estilos, voz e links primários",
                    "Auditoria SEO, pesquisa web e HTML",
                  ]}
                  ctaLabel={plan.destaque === "popular" ? `Assinar ${plan.nome}` : `Assinar ${plan.nome}`}
                  ctaHref="/studio"
                />
              );
            })}
          </div>

          <p className="mt-7 text-center text-sm text-slate-500">
            Cancele quando quiser · Cotas não acumulam · Pagamentos via Pix, Cartão ou Boleto em Real (R$) pela Cakto
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 bg-white dark:bg-white/[0.02]">
        <div className="max-w-3xl maximize-container mx-auto px-5">
          <div className="text-center">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">Perguntas frequentes</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Dúvidas comuns</h2>
          </div>
          <div className="mt-10 space-y-3">
            {allFaqs.map((item, i) => {
              const open = openFaq === i;
              return (
                <div
                  key={i}
                  className="rounded-xl bg-[#F4F6FB] dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 overflow-hidden"
                >
                  <button
                    onClick={() => setOpenFaq(open ? null : i)}
                    className="w-full flex items-center justify-between gap-4 text-left px-6 py-5 font-bold text-[15px]"
                  >
                    {item.q}
                    <ChevronDown
                      className={`size-5 text-[#5B4AF4] shrink-0 transition ${open ? "rotate-180" : ""}`}
                    />
                  </button>
                  {open && (
                    <div className="px-6 pb-5 text-sm text-slate-600 dark:text-slate-300">{item.a}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="py-16">
        <div className="max-w-5xl maximize-container mx-auto px-5">
          <div className="rounded-3xl bg-gradient-to-br from-[#5B4AF4] to-[#7a68ff] text-white text-center p-12 shadow-[0_24px_60px_rgba(91,74,244,0.3)]">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Pronto para publicar seu próximo artigo em minutos?</h2>
            <p className="mt-4 text-[#e7e4ff] max-w-xl mx-auto">
              Teste gratuitamente com 2 artigos e 14 imagens por mês — por título, links primários, link do blog ou voz. Sem cartão de crédito.
            </p>
            <Link
              href="/studio"
              className="inline-flex mt-7 items-center gap-2 rounded-xl bg-white text-[#5B4AF4] hover:bg-[#f0eeff] font-bold px-7 py-3.5 transition"
            >
              Começar agora grátis <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer id="contato" className="bg-[#1E2448] text-slate-300 pt-14 pb-8 mt-10">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 mb-10">
            <div>
              <Link href="#inicio" className="flex items-center gap-2.5 font-extrabold text-lg text-white">
                <BrandLogo className="size-8" ariaLabel="Mulebi" />
                Mulebi
              </Link>
              <p className="mt-3.5 text-sm max-w-xs">
                Estúdio de produtividade com IA para levar uma pauta de blog do começo à publicação no Google Blogger.
              </p>
            </div>
            <FooterCol title="Produto" links={[
              { href: "#recursos", label: "Como começar" },
              { href: "#como-funciona", label: "Como funciona" },
              { href: "#planos", label: "Planos" },
              { href: "#faq", label: "FAQ" },
            ]} />
            <FooterCol title="Empresa" links={[
              { href: "/sobre", label: "Sobre" },
              { href: "mailto:contato@artificializar.site", label: "Contato" },
            ]} />
            <div>
              <h4 className="text-white text-xs uppercase tracking-wider mb-4 font-bold">Legal</h4>
              <ul className="space-y-2.5 text-sm">
                <li>
                  <Link href="/termos-de-uso" className="hover:text-white transition">Termos de Uso</Link>
                </li>
                <li>
                  <Link href="/privacidade" className="hover:text-white transition">Privacidade (LGPD)</Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-white/10 pt-6 flex flex-wrap justify-between gap-3 text-xs">
            <span>© 2026 Mulebi · criador.artificializar.site</span>
            <div className="flex items-center gap-3">
              <PWAInstallButton />
              <CookieSettingsButton />
              <a href="mailto:contato@artificializar.site" className="inline-flex items-center gap-1.5 hover:text-white">
                <Mail className="size-3.5" /> contato@artificializar.site
              </a>
            </div>
          </div>
        </div>
      </footer>

      {previewStyle && previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Prévia do estilo ${previewStyle.label}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewStyleId(null)}
        >
          <div
            className="w-full max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-[#121736] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold">{previewStyle.label}</h3>
                <p className="text-xs text-slate-300">
                  {previewStyle.descricao}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewStyleId(null)}
                aria-label="Fechar prévia do estilo"
                className="inline-flex size-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="aspect-[16/9] w-full bg-slate-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImageUrl}
                alt={`Exemplo em tamanho ampliado do estilo ${previewStyle.label}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- subcomponentes ----------

function PlanCard({
  nome,
  desc,
  preco,
  periodo,
  rodape,
  recursos,
  ctaLabel,
  ctaHref,
  destaque,
}: {
  nome: string;
  desc: string;
  preco: string;
  periodo: string;
  rodape: string;
  recursos: readonly string[];
  ctaLabel: string;
  ctaHref: string;
  destaque?: boolean;
}) {
  return (
    <div
      className={`relative flex flex-col rounded-2xl p-6 bg-white dark:bg-white/[0.04] border transition ${
        destaque
          ? "border-2 border-[#5B4AF4] shadow-[0_20px_50px_rgba(91,74,244,0.18)]"
          : "border-slate-200 dark:border-white/10"
      }`}
    >
      {destaque && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#5B4AF4] text-white text-xs font-bold px-4 py-1 rounded-full whitespace-nowrap">
          Mais popular
        </span>
      )}
      <h3 className="text-lg font-bold">{nome}</h3>
      <p className="text-xs text-slate-500 mt-1 min-h-[2.5rem]">{desc}</p>
      <div className="mt-3">
        <span className="text-3xl font-extrabold">{preco}</span>
        <span className="text-sm text-slate-500 font-semibold">{periodo}</span>
      </div>
      <div className="text-xs font-semibold text-[#5B4AF4] min-h-[1.1rem]">{rodape}</div>

      <ul className="mt-5 space-y-2 flex-1">
        {recursos.map((r) => (
          <li key={r} className="text-sm text-slate-600 dark:text-slate-300 pl-6 relative">
            <Check className="size-4 text-[#5B4AF4] absolute left-0 top-0.5" />
            {r}
          </li>
        ))}
      </ul>

      <Link
        href={ctaHref}
        className={`mt-6 inline-flex items-center justify-center gap-2 rounded-xl font-bold py-3 transition ${
          destaque
            ? "bg-[#5B4AF4] hover:bg-[#4535d9] text-white"
            : "bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 hover:border-[#5B4AF4]"
        }`}
      >
        {ctaLabel}
      </Link>
    </div>
  );
}

function FooterCol({
  title,
  links,
}: {
  title: string;
  links: { href: string; label: string }[];
}) {
  return (
    <div>
      <h4 className="text-white text-xs uppercase tracking-wider mb-4 font-bold">{title}</h4>
      <ul className="space-y-2.5 text-sm">
        {links.map((l) => (
          <li key={l.href}>
            {l.href.startsWith("/") ? (
              <Link href={l.href} className="hover:text-white transition">{l.label}</Link>
            ) : (
              <a href={l.href} className="hover:text-white transition">{l.label}</a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
