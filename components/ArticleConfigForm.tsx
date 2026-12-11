"use client";

import { useState, KeyboardEvent } from "react";
import {
  Settings,
  Tag,
  AlignLeft,
  Smile,
  Globe,
  Hash,
  Image as ImageIcon,
  Wand2,
  ChevronRight,
  X,
  Loader2,
  Square,
  Asterisk,
  UserCheck,
  Search,
  Sparkles,
  Cpu,
  Mic,
  Link2,
  Plus,
} from "lucide-react";
import {
  ESTILOS_IMAGEM,
  FAIXAS_PALAVRAS,
  TONS_TEXTO,
  IDIOMAS,
  type EstiloImagemId,
  type FaixaPalavrasId,
  type FontePesquisa,
  type ModoPesquisa,
  type PlanoGeracao,
} from "@/lib/types";

type ArticleConfigFormProps = {
  tema: string;
  onChangeTema: (val: string) => void;
  palavrasChave: string[];
  onChangePalavrasChave: (tags: string[]) => void;
  descricao: string;
  onChangeDescricao: (val: string) => void;
  tom: string;
  onChangeTom: (val: string) => void;
  idioma: string;
  onChangeIdioma: (val: string) => void;
  faixaPalavras: FaixaPalavrasId;
  onChangeFaixaPalavras: (val: FaixaPalavrasId) => void;
  incluirImagens: boolean;
  onChangeIncluirImagens: (val: boolean) => void;
  estiloImagem: EstiloImagemId;
  onChangeEstiloImagem: (val: EstiloImagemId) => void;
  primeiraPessoa: boolean;
  onChangePrimeiraPessoa: (val: boolean) => void;
  pesquisaWeb: ModoPesquisa;
  onChangePesquisaWeb: (val: ModoPesquisa) => void;
  planoGeracao: PlanoGeracao;
  onChangePlanoGeracao: (val: PlanoGeracao) => void;
  hasPaidSubscription?: boolean;
  isUnlimited?: boolean;
  onOpenUpgrade?: () => void;
  sugerindo: boolean;
  erroSugestao?: string;
  descricaoSugerida?: boolean;
  onSugerirComIa: () => void;
  ocupado: boolean;
  onGerar: () => void;
  onCancelar: () => void;
  narracaoContexto: string;
  onAbrirNarracao: () => void;
  onClearNarracao: () => void;
  onAbrirSitemapIdeas: () => void;
  sitemapSiteOrigin?: string;
  blogUrl?: string;
  onChangeBlogUrl?: (val: string) => void;
  onConhecerBlog?: () => void;
  conhecendoBlog?: boolean;
  erroBlogUrl?: string;
  leiaTambemLinks?: FontePesquisa[];
  onRemoverLeiaTambemLink?: (url: string) => void;
  onSortearLeiaTambem?: () => void;
  onLimparLeiaTambem?: () => void;
  linksReferencia: string[];
  onChangeLinksReferencia: (links: string[]) => void;
};

export default function ArticleConfigForm({
  tema,
  onChangeTema,
  palavrasChave,
  onChangePalavrasChave,
  descricao,
  onChangeDescricao,
  tom,
  onChangeTom,
  idioma,
  onChangeIdioma,
  faixaPalavras,
  onChangeFaixaPalavras,
  incluirImagens,
  onChangeIncluirImagens,
  estiloImagem,
  onChangeEstiloImagem,
  primeiraPessoa,
  onChangePrimeiraPessoa,
  pesquisaWeb,
  onChangePesquisaWeb,
  planoGeracao,
  onChangePlanoGeracao,
  hasPaidSubscription = false,
  isUnlimited = false,
  onOpenUpgrade,
  sugerindo,
  erroSugestao,
  descricaoSugerida,
  onSugerirComIa,
  ocupado,
  onGerar,
  onCancelar,
  narracaoContexto,
  onAbrirNarracao,
  onClearNarracao,
  onAbrirSitemapIdeas,
  sitemapSiteOrigin = "",
  blogUrl = "",
  onChangeBlogUrl,
  onConhecerBlog,
  conhecendoBlog = false,
  erroBlogUrl = "",
  leiaTambemLinks = [],
  onRemoverLeiaTambemLink,
  onSortearLeiaTambem,
  onLimparLeiaTambem,
  linksReferencia,
  onChangeLinksReferencia,
}: ArticleConfigFormProps) {
  const [novaTag, setNovaTag] = useState("");
  const [novoLink, setNovoLink] = useState("");
  const [erroLink, setErroLink] = useState("");

  function adicionarTag(raw: string) {
    const limpa = raw.trim().replace(/,$/, "");
    if (!limpa) return;
    if (
      palavrasChave.some((t) => t.toLowerCase() === limpa.toLowerCase()) ||
      palavrasChave.length >= 10
    ) {
      setNovaTag("");
      return;
    }
    onChangePalavrasChave([...palavrasChave, limpa]);
    setNovaTag("");
  }

  function handleTagKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      adicionarTag(novaTag);
    } else if (e.key === "Backspace" && !novaTag && palavrasChave.length > 0) {
      onChangePalavrasChave(palavrasChave.slice(0, -1));
    }
  }

  function removerTag(idx: number) {
    onChangePalavrasChave(palavrasChave.filter((_, i) => i !== idx));
  }

  function adicionarLinks(raw: string) {
    setErroLink("");
    const pieces = raw
      .split(/[\s,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;

    const next = [...linksReferencia];
    let invalidCount = 0;

    for (const p of pieces) {
      if (next.length >= 5) break;
      const withScheme = /^https?:\/\//i.test(p)
        ? p
        : /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(p)
        ? `https://${p}`
        : "";
      if (!withScheme) {
        invalidCount++;
        continue;
      }
      try {
        const parsed = new URL(withScheme);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          invalidCount++;
          continue;
        }
        const canonical = parsed.toString();
        if (!next.includes(canonical)) {
          next.push(canonical);
        }
      } catch {
        invalidCount++;
      }
    }

    if (next.length !== linksReferencia.length) {
      onChangeLinksReferencia(next);
      setNovoLink("");
    } else if (invalidCount > 0) {
      setErroLink("Informe um link válido começando com https:// ou http://.");
    } else {
      setNovoLink("");
    }
  }

  function removerLink(idx: number) {
    setErroLink("");
    onChangeLinksReferencia(linksReferencia.filter((_, i) => i !== idx));
  }

  return (
    <section
      aria-label="Configuração do artigo"
      className="flex max-h-[72vh] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 xl:h-full xl:max-h-none"
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
          <Settings className="h-[18px] w-[18px]" />
        </span>
        <h2 className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Configurar seu artigo
        </h2>
      </div>

      <div className="studio-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Plano / Motor de IA */}
        <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Cpu className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Plano de geração</span>
              {isUnlimited && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  Uso Ilimitado
                </span>
              )}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Gemini · Search · FLUX.1 Schnell
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              disabled={ocupado}
              onClick={() => onChangePlanoGeracao("free")}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                planoGeracao === "free"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              Gratuito
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => onChangePlanoGeracao("paid")}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                planoGeracao === "paid"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              Pago (Gemini)
            </button>
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
            Usa Gemini gratuito para artigos e pesquisa web, e Pollinations (FLUX.1 Schnell, com NVIDIA como reserva) para gerar as imagens.
          </p>
          {planoGeracao === "paid" && !hasPaidSubscription && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span>Motor Gemini exclusivo de planos pagos.</span>
              {onOpenUpgrade && (
                <button
                  type="button"
                  onClick={onOpenUpgrade}
                  className="shrink-0 font-semibold text-indigo-700 underline underline-offset-2 dark:text-indigo-300"
                >
                  Ver planos
                </button>
              )}
            </div>
          )}
        </div>

        {/* Narração por Voz com Microfone */}
        <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-r from-[#EEF2FF] via-[#F5F3FF] to-[#EFF6FF] p-3 dark:border-indigo-500/30 dark:from-[#161F42] dark:via-[#1B1945] dark:to-[#102542]">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-indigo-950 dark:text-white">
                Explicar o tema por voz
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                Ligue o microfone, conte com suas palavras e o Mulébi organiza e ilustra tudo.
              </p>
            </div>
            <button
              type="button"
              disabled={ocupado || sugerindo}
              onClick={onAbrirNarracao}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-3 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:brightness-110 disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>{narracaoContexto.trim() ? "Editar Voz" : "Narrar"}</span>
            </button>
          </div>
          {narracaoContexto.trim() && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-white/90 px-2.5 py-1.5 text-[11px] dark:border-indigo-500/30 dark:bg-slate-900/90">
              <span className="truncate font-medium text-indigo-800 dark:text-indigo-200">
                Narração ativa ({narracaoContexto.trim().split(/\s+/).filter(Boolean).length} palavras)
              </span>
              <button
                type="button"
                disabled={ocupado}
                onClick={onClearNarracao}
                className="shrink-0 font-semibold text-rose-600 hover:underline dark:text-rose-400 disabled:opacity-50"
              >
                Remover
              </button>
            </div>
          )}
        </div>

        {/* Descoberta de Novos Temas pelo Blog (Recomendado) */}
        <div className="rounded-xl border border-sky-200/80 bg-gradient-to-r from-[#F0F9FF] via-[#EFF6FF] to-[#EEF2FF] p-3 dark:border-sky-500/30 dark:from-[#0C223D] dark:via-[#111E3E] dark:to-[#171A40]">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Criar a partir do seu blog
                </p>
                <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  Recomendado
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                Adicione seu link aqui para eu conhecer o seu site, sugerir temas inéditos e ligar os posts com Leia também.
              </p>
            </div>
            <button
              type="button"
              disabled={ocupado || sugerindo}
              onClick={onAbrirSitemapIdeas}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-300/80 bg-white px-3 py-2 text-xs font-semibold text-sky-800 shadow-2xs transition-colors hover:bg-sky-50 disabled:opacity-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-200 dark:hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Conhecer Blog</span>
            </button>
          </div>
        </div>

        {/* Tema ou Título Principal */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="campo-tema"
              className="flex items-center gap-1 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
            >
              <Asterisk className="h-3 w-3 text-rose-500" />
              <span>Tema ou Título Principal</span>
            </label>
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500 tabular-nums">
              {tema.length}/100
            </span>
          </div>
          <input
            id="campo-tema"
            type="text"
            maxLength={100}
            value={tema}
            onChange={(e) => onChangeTema(e.target.value)}
            disabled={ocupado || sugerindo}
            placeholder="Ex.: Como criar aplicativos Android no Google"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pode preencher só o título e deixar a IA sugerir o resto.
            </p>
            <button
              type="button"
              onClick={onSugerirComIa}
              disabled={
                ocupado ||
                sugerindo ||
                (tema.trim().length < 3 && linksReferencia.length === 0)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/80 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60 whitespace-nowrap shrink-0"
            >
              {sugerindo ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>A sugerir…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3" />
                  <span>Sugerir opções com IA</span>
                </>
              )}
            </button>
          </div>
          {erroSugestao && (
            <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
              {erroSugestao}
            </p>
          )}
        </div>

        {/* Link do Seu Blog (Para conhecer o site e gerar Leia também) */}
        <div className="rounded-xl border border-sky-200/80 bg-sky-50/35 p-3 dark:border-sky-800/50 dark:bg-sky-950/20">
          <div className="mb-1 flex items-center justify-between gap-2">
            <label
              htmlFor="campo-link-blog"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Link do seu blog</span>
              <span className="font-normal text-slate-400 dark:text-slate-500">
                (opcional)
              </span>
            </label>
          </div>
          <p className="mb-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
            Adicione seu link aqui para eu conhecer o seu site, ligar frases aos seus posts e preencher &ldquo;Leia também&rdquo; no final do artigo.
          </p>
          <div className="flex gap-1.5">
            <input
              id="campo-link-blog"
              type="url"
              value={blogUrl}
              disabled={ocupado || conhecendoBlog}
              onChange={(e) => onChangeBlogUrl?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && blogUrl.trim() && onConhecerBlog) {
                  e.preventDefault();
                  onConhecerBlog();
                }
              }}
              placeholder="https://www.seublog.com"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {onConhecerBlog && (
              <button
                type="button"
                disabled={ocupado || conhecendoBlog || !blogUrl.trim()}
                onClick={onConhecerBlog}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-45"
              >
                {conhecendoBlog ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Lendo…</span>
                  </>
                ) : (
                  <span>Conhecer site</span>
                )}
              </button>
            )}
          </div>
          {erroBlogUrl && (
            <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
              {erroBlogUrl}
            </p>
          )}
          {leiaTambemLinks.length > 0 && (
            <div className="mt-2.5 space-y-1.5 rounded-lg border border-sky-200/80 bg-white/90 p-2.5 text-[11px] dark:border-sky-500/30 dark:bg-slate-900/90">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sky-900 dark:text-sky-200">
                  Leia também ({leiaTambemLinks.length}{" "}
                  {leiaTambemLinks.length === 1 ? "link" : "links"} do próprio site
                  {sitemapSiteOrigin
                    ? ` · ${sitemapSiteOrigin.replace(/^https?:\/\//i, "")}`
                    : ""}
                  )
                </span>
                <div className="flex items-center gap-2">
                  {onSortearLeiaTambem && (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={onSortearLeiaTambem}
                      className="font-semibold text-sky-700 hover:underline disabled:opacity-50 dark:text-sky-300"
                    >
                      Sortear outros
                    </button>
                  )}
                  {onLimparLeiaTambem && (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={onLimparLeiaTambem}
                      className="font-semibold text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>
              <ul className="space-y-1">
                {leiaTambemLinks.map((item) => (
                  <li
                    key={item.url}
                    className="flex items-center justify-between gap-1.5 rounded-md bg-sky-50/70 px-2 py-1 dark:bg-sky-950/40"
                  >
                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                      {item.titulo}
                    </span>
                    {onRemoverLeiaTambemLink && (
                      <button
                        type="button"
                        disabled={ocupado}
                        onClick={() => onRemoverLeiaTambemLink(item.url)}
                        aria-label={`Remover ${item.titulo} de Leia também`}
                        className="shrink-0 text-slate-400 hover:text-rose-600 disabled:opacity-40 dark:hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                Estes artigos do seu site aparecerão no final do post em &ldquo;Leia também&rdquo;.
              </p>
            </div>
          )}
        </div>

        {/* Links de Referência */}
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-800/50 dark:bg-emerald-950/20">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="campo-link-primario"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <Link2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Links de referência</span>
              <span className="font-normal text-slate-400 dark:text-slate-500">
                (opcional)
              </span>
            </label>
            <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
              {linksReferencia.length}/5
            </span>
          </div>
          <p className="mb-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
            Se enviar links, o sistema consulta essas páginas primeiro e insere referências discretamente por cima das frases relevantes.
          </p>
          <div className="flex gap-1.5">
            <input
              id="campo-link-primario"
              type="url"
              value={novoLink}
              disabled={ocupado || linksReferencia.length >= 5}
              onChange={(e) => {
                setErroLink("");
                setNovoLink(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  adicionarLinks(novoLink);
                }
              }}
              placeholder="https://seu-link.com/artigo-de-apoio"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="button"
              disabled={ocupado || !novoLink.trim() || linksReferencia.length >= 5}
              onClick={() => adicionarLinks(novoLink)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
          {erroLink && (
            <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
              {erroLink}
            </p>
          )}
          {linksReferencia.length > 0 && (
            <ul className="mt-2.5 space-y-1.5">
              {linksReferencia.map((linkUrl, idx) => (
                <li
                  key={linkUrl}
                  className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-emerald-800/50 dark:bg-slate-900"
                >
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {linkUrl}
                  </span>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => removerLink(idx)}
                    aria-label={`Remover link ${linkUrl}`}
                    className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Palavras-chave */}
        <div>
          <label
            htmlFor="campo-tags"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
          >
            <Tag className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Palavras-chave</span>
            <span className="font-normal text-slate-400 dark:text-slate-500">
              (opcional)
            </span>
          </label>
          <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 focus-within:border-indigo-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/70 dark:focus-within:bg-slate-800">
            {palavrasChave.map((tag, idx) => (
              <span
                key={`${tag}-${idx}`}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-100 bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/70 dark:text-indigo-200"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => removerTag(idx)}
                  aria-label={`Remover palavra-chave ${tag}`}
                  className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-900 dark:hover:text-white disabled:opacity-50"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <input
              id="campo-tags"
              type="text"
              value={novaTag}
              disabled={ocupado}
              onChange={(e) => setNovaTag(e.target.value)}
              onKeyDown={handleTagKeyDown}
              onBlur={() => {
                if (novaTag.trim()) adicionarTag(novaTag);
              }}
              placeholder={
                palavrasChave.length === 0
                  ? "Digite e pressione Enter..."
                  : "Adicione mais..."
              }
              className="min-w-[110px] flex-1 bg-transparent py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 disabled:opacity-60"
            />
          </div>
        </div>

        {/* Descrição */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="campo-descricao"
              className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
            >
              <AlignLeft className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Descrição</span>
              <span className="font-normal text-slate-400 dark:text-slate-500">
                (opcional)
              </span>
            </label>
            {descricaoSugerida && (
              <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                Sugerida pela IA · pode editar
              </span>
            )}
          </div>
          <div className="relative">
            <textarea
              id="campo-descricao"
              rows={3}
              maxLength={300}
              value={descricao}
              onChange={(e) => onChangeDescricao(e.target.value)}
              disabled={ocupado || sugerindo}
              placeholder="Guia completo e atualizado para o leitor, destacando pontos-chave e público-alvo..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 pb-7 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
            />
            <span className="pointer-events-none absolute bottom-2.5 right-3 text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
              {descricao.length}/300
            </span>
          </div>
        </div>

        {/* Tom do texto */}
        <div>
          <label
            htmlFor="campo-tom"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
          >
            <Smile className="h-3.5 w-3.5 text-amber-500" />
            <span>Tom do texto</span>
          </label>
          <select
            id="campo-tom"
            value={tom}
            disabled={ocupado}
            onChange={(e) => onChangeTom(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-medium text-slate-800 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:bg-slate-800"
          >
            {TONS_TEXTO.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {/* Idioma */}
        <div>
          <label
            htmlFor="campo-idioma"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Idioma</span>
          </label>
          <select
            id="campo-idioma"
            value={idioma}
            disabled={ocupado}
            onChange={(e) => onChangeIdioma(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-medium text-slate-800 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:bg-slate-800"
          >
            {IDIOMAS.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {/* Número de palavras */}
        <div>
          <label
            htmlFor="campo-palavras"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
          >
            <Hash className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Número de palavras</span>
            <span className="font-normal text-slate-400 dark:text-slate-500">
              (aprox.)
            </span>
          </label>
          <select
            id="campo-palavras"
            value={faixaPalavras}
            disabled={ocupado}
            onChange={(e) =>
              onChangeFaixaPalavras(e.target.value as FaixaPalavrasId)
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-medium text-slate-800 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:bg-slate-800"
          >
            {FAIXAS_PALAVRAS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        {/* Incluir imagens toggle */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-slate-200">
            <ImageIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span id="label-incluir-imagens">Incluir imagens</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={incluirImagens}
            aria-labelledby="label-incluir-imagens"
            disabled={ocupado}
            onClick={() => onChangeIncluirImagens(!incluirImagens)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60 ${
              incluirImagens ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-700"
            }`}
          >
            <span
              className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                incluirImagens ? "translate-x-5.5" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {incluirImagens && (
          <div>
            <label
              htmlFor="campo-estilo-imagem"
              className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Design das imagens do artigo
            </label>
            <select
              id="campo-estilo-imagem"
              value={estiloImagem}
              disabled={ocupado}
              onChange={(e) =>
                onChangeEstiloImagem(e.target.value as EstiloImagemId)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:bg-slate-800"
            >
              {ESTILOS_IMAGEM.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Primeira pessoa toggle */}
        <div className="flex items-center justify-between pt-0.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-slate-200">
            <UserCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span id="label-primeira-pessoa">Escrever em primeira pessoa</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={primeiraPessoa}
            aria-labelledby="label-primeira-pessoa"
            disabled={ocupado}
            onClick={() => onChangePrimeiraPessoa(!primeiraPessoa)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60 ${
              primeiraPessoa ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-700"
            }`}
          >
            <span
              className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                primeiraPessoa ? "translate-x-5.5" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* Pesquisa na web */}
        <div className="pt-0.5">
          <label
            htmlFor="campo-pesquisa-web"
            className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200"
          >
            <Search className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Pesquisa na web</span>
          </label>
          <select
            id="campo-pesquisa-web"
            value={pesquisaWeb}
            disabled={ocupado}
            onChange={(e) =>
              onChangePesquisaWeb(e.target.value as ModoPesquisa)
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-medium text-slate-800 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:focus:bg-slate-800"
          >
            <option value="auto">
              Automática (se informativo ou notícia)
            </option>
            <option value="sempre">Sempre pesquisar fontes atuais</option>
            <option value="desativada">Desativada</option>
          </select>
        </div>

      </div>

      {/* Submit / Cancel CTA (pinned footer) */}
      <div className="shrink-0 border-t border-slate-100 bg-white/95 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/95">
        {ocupado ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#6344F5] to-[#2563EB] px-4 py-3 text-sm font-semibold text-white opacity-85"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>A gerar artigo…</span>
            </button>
            <button
              type="button"
              onClick={onCancelar}
              title="Interromper geração"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-950 whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Parar</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onGerar}
            disabled={!tema.trim() && linksReferencia.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#6344F5] via-[#4F46E5] to-[#2563EB] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition-all duration-150 hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <Wand2 className="h-4 w-4 shrink-0" />
            <span>Gerar Artigo</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </button>
        )}
      </div>
    </section>
  );
}
