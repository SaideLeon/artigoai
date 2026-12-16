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

// ---------- dados estáticos da landing ----------

const NAV_LINKS = [
  { href: "#inicio", label: "Início" },
  { href: "#demonstracao", label: "Demonstração" },
  { href: "#incluido", label: "O que está incluído" },
  { href: "#processo", label: "Como funciona" },
  { href: "#precos", label: "Preços" },
  { href: "#faq", label: "FAQ" },
] as const;

const VIDEO_FAQS = [
  { q: "O que recebo no final?", a: "Recebes um vídeo finalizado em MP4, com roteiro, narração, imagens, trilha sonora, legendas sincronizadas, transições e montagem audiovisual." },
  { q: "Qual é a duração do vídeo?", a: "O formato padrão é de aproximadamente 12 minutos. A duração e os limites específicos são confirmados nas condições do pacote antes da produção." },
  { q: "Preciso de escrever o roteiro ou gravar a minha voz?", a: "Não. Envia o tema e as orientações. A produção inclui desenvolvimento do roteiro e narração artificial, sem precisares de gravar a tua voz." },
  { q: "Os preços incluem o consumo das APIs?", a: "Os preços apresentados nesta fase correspondem à produção com credenciais de API fornecidas pelo cliente. O consumo é faturado diretamente pelo fornecedor na conta do próprio cliente. A modalidade com custos de APIs incluídos será apresentada separadamente quando estiver disponível." },
  { q: "Posso escolher o formato do vídeo?", a: "Sim. Podes indicar se pretendes formato horizontal ou vertical no pedido. A disponibilidade e as especificações são confirmadas para o pacote escolhido." },
  { q: "O vídeo é entregue pronto para publicar?", a: "Sim. Após a produção e o controlo de qualidade, entregamos o ficheiro MP4 para descarregares e publicares no teu canal." },
] as const;

// ---------- componente ----------

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const { user, signInWithGoogle } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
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

  const allFaqs = useMemo(() => VIDEO_FAQS, []);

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
        🎬 Produção audiovisual completa · Do tema ao vídeo finalizado
      </div>

      {/* NAV */}
      <header className="sticky top-0 z-50 backdrop-blur bg-[#F4F6FB]/85 dark:bg-[#0B0E1F]/85 border-b border-slate-200 dark:border-white/10">
        <div className="max-w-6xl maximize-container mx-auto px-5 h-[68px] flex items-center justify-between">
          <Link href="#inicio" className="flex items-center gap-2.5 font-extrabold text-lg">
            <BrandLogo className="size-8 text-[#5B4AF4]" ariaLabel="Ohona Vídeo" />
            Ohona Vídeo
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

      {/* HERO — VIDEO FIRST */}
      <section id="inicio" className="pt-14 pb-16 sm:pt-20">
        <div className="max-w-6xl maximize-container mx-auto px-5 grid lg:grid-cols-[1.02fr_0.98fr] gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">
              <Sparkles className="size-3.5" /> Serviço de produção audiovisual
            </span>
            <h1 className="mt-5 text-4xl sm:text-5xl lg:text-[58px] font-extrabold tracking-tight leading-[1.08]">
              A tua próxima ideia merece ser um <span className="text-[#5B4AF4]">vídeo.</span>
            </h1>
            <p className="mt-5 text-lg text-slate-600 dark:text-slate-300 max-w-xl">
              Transformamos o teu tema num vídeo completo, com roteiro original, narração, imagens, música, legendas e edição. Tu apresentas a ideia. Nós tratamos de toda a produção e entregamos o ficheiro final em MP4, pronto para publicar.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/studio?tab=hybrid" className="inline-flex items-center gap-2 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white font-bold px-6 py-3.5 shadow-[0_8px_24px_rgba(91,74,244,0.35)] transition">
                Encomendar o meu vídeo <ArrowRight className="size-4" />
              </Link>
              <a href="#como-funciona" className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 font-bold px-6 py-3.5 hover:border-[#5B4AF4] transition">
                Ver uma demonstração
              </a>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-2"><Check className="size-4 text-[#5B4AF4]" /> Roteiro e narração incluídos</span>
              <span className="inline-flex items-center gap-2"><Check className="size-4 text-[#5B4AF4]" /> Edição e legendas sincronizadas</span>
              <span className="inline-flex items-center gap-2"><Check className="size-4 text-[#5B4AF4]" /> Entrega em MP4</span>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-5 rounded-[2rem] bg-gradient-to-br from-[#5B4AF4]/20 via-violet-400/10 to-transparent blur-2xl" />
            <div className="relative overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-[#11152d] shadow-[0_24px_80px_rgba(30,36,72,0.22)] text-white">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full bg-rose-400" />
                  <span className="size-2.5 rounded-full bg-amber-300" />
                  <span className="size-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs text-slate-300">Demonstração real · Ohona Vídeo</span>
                </div>
                <span className="text-[10px] uppercase tracking-widest text-violet-200">60 segundos</span>
              </div>
              <div className="p-3 sm:p-4">
                <video
                  className="block aspect-video w-full rounded-2xl bg-black object-contain"
                  autoPlay
                  muted
                  loop
                  controls
                  playsInline
                  preload="auto"
                  aria-label="Demonstração de um vídeo criado com o Ohona Vídeo"
                >
                  <source src="https://sbgclkuakmddsspyarir.supabase.co/storage/v1/object/public/video/ohona-demonstracao-60s.mp4" type="video/mp4" />
                  O teu navegador não suporta a reprodução de vídeo.
                </video>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-300">
                  <span>Um exemplo criado com o próprio Ohona Vídeo.</span>
                  <span className="font-semibold text-violet-200">Full HD convertido para 720p · 16:9</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* VIDEO VALUE STRIP */}
      <div className="border-y border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.02]">
        <div className="max-w-6xl maximize-container mx-auto px-5 py-5 flex flex-wrap items-center justify-around gap-5 text-sm font-bold">
          <div className="flex items-center gap-2"><Mic className="size-5 text-[#5B4AF4]" /> Áudio ou texto como ponto de partida</div>
          <div className="flex items-center gap-2"><ImageIcon className="size-5 text-[#5B4AF4]" /> Cenas visuais geradas por IA</div>
          <div className="flex items-center gap-2"><FileText className="size-5 text-[#5B4AF4]" /> Legendas sincronizadas</div>
          <div className="flex items-center gap-2"><Sparkles className="size-5 text-[#5B4AF4]" /> Destaques em Kinetic Typography</div>
        </div>
      </div>

      {/* VIDEO FEATURES */}

      <section id="incluido" className="py-20">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">O que está incluído</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Recebe o vídeo completo. Não apenas ficheiros separados.</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">Cada encomenda percorre um processo de produção audiovisual para transformar o tema numa narrativa coerente, com som e imagem sincronizados.</p>
          </div>
          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {icon: FileText,title:"Roteiro original",desc:"Desenvolvemos uma estrutura narrativa a partir do tema, objetivo e orientações que enviares."},
              {icon: Mic,title:"Narração completa",desc:"Produzimos a narração em voz artificial, sem precisares de gravar a tua própria voz."},
              {icon: ImageIcon,title:"Até 80 imagens",desc:"Criamos imagens para ilustrar as cenas e acompanhar o conteúdo de forma visualmente coerente."},
              {icon: Palette,title:"Trilha sonora e efeitos",desc:"Adicionamos música de fundo, transições e efeitos para dar ritmo à narrativa."},
              {icon: Sparkles,title:"Legendas sincronizadas",desc:"As legendas acompanham a narração e ajudam o público a seguir o conteúdo."},
              {icon: Globe,title:"Montagem e entrega MP4",desc:"Organizamos as cenas, renderizamos o vídeo e verificamos o ficheiro antes da entrega."},
            ].map(({icon:Icon,title,desc})=>(
              <article key={title} className="rounded-2xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 p-6 transition hover:-translate-y-1 hover:shadow-[0_12px_40px_rgba(30,36,72,0.08)]">
                <div className="size-11 rounded-xl bg-[#5B4AF4]/10 text-[#5B4AF4] flex items-center justify-center mb-4"><Icon className="size-5"/></div>
                <h3 className="text-base font-bold mb-2">{title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* VISUAL STYLES BAND */}

      {/* VISUAL EXAMPLES — existing image style gallery */}
      <section id="demonstracao" className="py-20 bg-[#1E2448] text-white">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-white/10 text-white text-xs font-bold px-3 py-1.5">
              <Palette className="size-3.5 mr-1.5" /> Demonstração de produção
            </span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Veja o resultado de uma produção</h2>
            <p className="mt-3 text-slate-300">Assista a uma demonstração real. O objetivo é entregar uma peça audiovisual montada, não uma coleção de imagens soltas.</p>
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

      {/* OFERTA — FOCO NO RESULTADO */}
      <section id="processo" className="py-20 bg-white dark:bg-white/[0.02]">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-10 items-center">
            <div>
              <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">Como funciona</span>
              <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Tu explicas o que imaginas. Nós cuidamos de cada etapa.</h2>
              <p className="mt-4 text-slate-600 dark:text-slate-300 text-lg">Um processo simples, desde a escolha do tema até à entrega do vídeo finalizado.</p>
              <div className="mt-7 grid sm:grid-cols-2 gap-3 text-sm">
                {[
                  "1. Escolhe o pacote e o formato",
                  "2. Envia o tema e as tuas orientações",
                  "3. Produzimos e revemos o vídeo",
                  "4. Recebe o MP4 pronto para publicar",
                ].map((item) => <div key={item} className="flex items-center gap-2 rounded-xl bg-[#F4F6FB] dark:bg-white/[0.04] p-3"><Check className="size-4 shrink-0 text-[#5B4AF4]" />{item}</div>)}
              </div>
            </div>
            <div className="rounded-3xl border border-[#5B4AF4]/20 bg-gradient-to-br from-[#5B4AF4]/10 to-violet-400/5 p-7 sm:p-9">
              <p className="text-sm font-bold text-[#5B4AF4] uppercase tracking-wider">Formato padrão</p>
              <div className="mt-3 text-4xl sm:text-5xl font-extrabold tracking-tight">≈ 12 min</div>
              <p className="mt-2 text-sm font-semibold text-slate-500 dark:text-slate-400">Até 80 imagens · Entrega em MP4</p>
              <p className="mt-4 text-slate-600 dark:text-slate-300">O pacote padrão combina roteiro, voz, imagens, trilha sonora, legendas e edição. A duração, o formato e os limites são confirmados no momento da encomenda.</p>
              <a href="mailto:contato@artificializar.site?subject=Pedido%20de%20produ%C3%A7%C3%A3o%20de%20v%C3%ADdeo" className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B4AF4] hover:bg-[#4535d9] text-white font-bold px-6 py-3.5 shadow-[0_8px_24px_rgba(91,74,244,0.25)] transition">Solicitar uma encomenda <ArrowRight className="size-4" /></a>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Os preços atuais aplicam-se à produção com credenciais de API fornecidas pelo cliente. O consumo é pago diretamente pelo cliente ao fornecedor.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="precos" className="py-20 bg-[#F4F6FB] dark:bg-[#0B0E1F]">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center rounded-full bg-[#5B4AF4]/10 text-[#5B4AF4] text-xs font-bold px-3 py-1.5">Preços por encomenda</span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight">Escolhe quantos vídeos precisas.</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-300">Sem mensalidades obrigatórias. Pagas apenas pelos vídeos que encomendas.</p>
          </div>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {name:"Individual",count:"1 vídeo",price:"US$ 5",note:"Para experimentar"},
              {name:"Criador",count:"5 vídeos",price:"US$ 22",note:"US$ 4,40 por vídeo"},
              {name:"Profissional",count:"10 vídeos",price:"US$ 40",note:"US$ 4 por vídeo",featured:true},
              {name:"Agência",count:"25 vídeos",price:"US$ 90",note:"US$ 3,60 por vídeo"},
            ].map((plan) => (
              <article key={plan.name} className={`relative flex flex-col rounded-2xl bg-white dark:bg-white/[0.04] border p-6 ${plan.featured ? "border-2 border-[#5B4AF4] shadow-[0_16px_40px_rgba(91,74,244,0.15)]" : "border-slate-200 dark:border-white/10"}`}>
                {plan.featured && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#5B4AF4] px-3 py-1 text-xs font-bold text-white">Mais escolhido</span>}
                <h3 className="font-bold text-lg">{plan.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{plan.count}</p>
                <p className="mt-5 text-3xl font-extrabold">{plan.price}</p>
                <p className="mt-1 text-xs font-semibold text-[#5B4AF4]">{plan.note}</p>
                <p className="mt-4 flex-1 text-sm text-slate-600 dark:text-slate-300">Produção completa com roteiro, narração, imagens, música, legendas, edição e entrega em MP4.</p>
                <a href={`mailto:contato@artificializar.site?subject=${encodeURIComponent("Encomenda de "+plan.count)}`} className={`mt-6 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${plan.featured ? "bg-[#5B4AF4] text-white hover:bg-[#4535d9]" : "border border-slate-200 dark:border-white/10 hover:border-[#5B4AF4]"}`}>Encomendar <ArrowRight className="size-4" /></a>
              </article>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">Preços experimentais para a modalidade com APIs do cliente. O consumo das APIs é cobrado separadamente pelo fornecedor. A modalidade com APIs incluídas terá preços próprios.</p>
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
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">A tua próxima ideia merece ser um vídeo.</h2>
            <p className="mt-4 text-[#e7e4ff] max-w-xl mx-auto">
              Tu trazes a ideia. Nós desenvolvemos o roteiro, produzimos a narração, criamos as cenas, montamos e revemos o vídeo antes da entrega.
            </p>
            <a href="mailto:contato@artificializar.site?subject=Pedido%20de%20produ%C3%A7%C3%A3o%20de%20v%C3%ADdeo" className="inline-flex mt-7 items-center gap-2 rounded-xl bg-white text-[#5B4AF4] hover:bg-[#f0eeff] font-bold px-7 py-3.5 transition">Quero encomendar um vídeo <ArrowRight className="size-4" /></a>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer id="contato" className="bg-[#1E2448] text-slate-300 pt-14 pb-8 mt-10">
        <div className="max-w-6xl maximize-container mx-auto px-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 mb-10">
            <div>
              <Link href="#inicio" className="flex items-center gap-2.5 font-extrabold text-lg text-white">
                <BrandLogo className="size-8" ariaLabel="Ohona Vídeo" />
                Ohona Vídeo
              </Link>
              <p className="mt-3.5 text-sm max-w-xs">
                Produzimos vídeos completos a partir das tuas ideias, com roteiro, narração, imagens, música, legendas e edição. Tu trazes o tema. Nós entregamos o vídeo.
              </p>
            </div>
            <FooterCol title="Produto" links={[
              { href: "#incluido", label: "O que está incluído" },
              { href: "#processo", label: "Como funciona" },
              { href: "#precos", label: "Preços" },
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
            <span>© 2026 Ohona · Produção audiovisual</span>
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
