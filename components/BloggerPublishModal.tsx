"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  LogIn,
  RefreshCw,
  Send,
  Sparkles,
  Unlink,
  X,
} from "lucide-react";

export type BloggerBlogOption = {
  id: string;
  name: string;
  url?: string;
};

export type BloggerPublishResponse = {
  ok: boolean;
  url?: string;
  title?: string;
  status?: string;
  isDraft?: boolean;
  error?: string;
  code?: string;
};

type BloggerPublishModalProps = {
  open: boolean;
  onClose: () => void;
  authenticated: boolean;
  onSignIn: () => void;
  connected: boolean;
  needsReconnect: boolean;
  loadingStatus: boolean;
  blogs: BloggerBlogOption[];
  selectedBlogId: string;
  onSelectBlog: (blogId: string) => void;
  onRefreshBlogs: () => void;
  onDisconnect: () => Promise<void>;
  autoPublish: boolean;
  onChangeAutoPublish: (val: boolean) => void;
  defaultIsDraft: boolean;
  onChangeDefaultIsDraft: (val: boolean) => void;
  articleTitle: string;
  articleTags: string[];
  articleWordCount: number;
  articleSectionsCount: number;
  onPublish: (opts: {
    title: string;
    labels: string[];
    blogId: string;
    isDraft: boolean;
  }) => Promise<BloggerPublishResponse>;
};

export default function BloggerPublishModal(props: BloggerPublishModalProps) {
  if (!props.open) return null;
  const modalKey = `${props.articleTitle}-${props.articleTags.join(",")}`;
  return <BloggerPublishModalInner key={modalKey} {...props} />;
}

function BloggerPublishModalInner({
  open,
  onClose,
  authenticated,
  onSignIn,
  connected,
  needsReconnect,
  loadingStatus,
  blogs,
  selectedBlogId,
  onSelectBlog,
  onRefreshBlogs,
  onDisconnect,
  autoPublish,
  onChangeAutoPublish,
  defaultIsDraft,
  onChangeDefaultIsDraft,
  articleTitle,
  articleTags,
  articleWordCount,
  articleSectionsCount,
  onPublish,
}: BloggerPublishModalProps) {
  const [titleInput, setTitleInput] = useState(articleTitle);
  const [labelsInput, setLabelsInput] = useState(articleTags.join(", "));
  const [isDraft, setIsDraft] = useState(defaultIsDraft);
  const [publishing, setPublishing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [result, setResult] = useState<BloggerPublishResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !publishing) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, publishing, onClose]);

  const activeBlog =
    blogs.find((b) => b.id === selectedBlogId) ?? blogs[0] ?? null;

  async function handleSubmit() {
    const cleanTitle = titleInput.trim();
    if (!cleanTitle || publishing) return;
    setPublishing(true);
    setResult(null);

    const labels = labelsInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);

    try {
      const res = await onPublish({
        title: cleanTitle,
        labels,
        blogId: activeBlog?.id || selectedBlogId,
        isDraft,
      });
      setResult(res);
    } finally {
      setPublishing(false);
    }
  }

  async function handleDisconnectClick() {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      await onDisconnect();
      setResult(null);
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="blogger-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !publishing) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400">
              <Globe className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="blogger-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Publicar no Google Blogger
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Envie o artigo formatado em &lt;section&gt; com imagens e links diretamente para o seu blog.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={publishing}
            onClick={onClose}
            aria-label="Fechar janela do Blogger"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {!authenticated ? (
            <div className="space-y-4 rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-5 text-center dark:border-indigo-900/60 dark:bg-indigo-950/25">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Entre com sua conta Google para conectar o Blogger
              </p>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Suas credenciais do Google Blogger ficam cifradas com segurança no
                servidor vinculadas à sua conta.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:brightness-110"
              >
                <LogIn className="h-4 w-4" />
                <span>Entrar com Google</span>
              </button>
            </div>
          ) : loadingStatus ? (
            <div className="flex items-center justify-center gap-2.5 py-10 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              <span>A verificar ligação com o Google Blogger…</span>
            </div>
          ) : !connected || needsReconnect ? (
            <div className="space-y-4 rounded-xl border border-orange-200/80 bg-orange-50/60 p-5 dark:border-orange-900/50 dark:bg-orange-950/25">
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {needsReconnect
                    ? "Reconecte sua conta do Google Blogger"
                    : "Conecte seu blog do Google Blogger"}
                </p>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {needsReconnect
                    ? "A permissão anterior expirou ou foi revogada. Autorize novamente o acesso ao Blogger para continuar publicando automaticamente."
                    : "Autorize o Mulebi a publicar postagens e rascunhos no seu blog do Blogger com apenas um clique (ou automaticamente ao terminar cada geração)."}
                </p>
              </div>
              <a
                href="/api/blogger/connect"
                target="_top"
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-orange-700"
              >
                <Globe className="h-4 w-4" />
                <span>
                  {needsReconnect
                    ? "Reconectar Google Blogger"
                    : "Conectar Google Blogger"}
                </span>
              </a>
            </div>
          ) : (
            <>
              {/* Connected Blog Info + Switcher */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Google Blogger conectado</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onRefreshBlogs}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Atualizar blogs</span>
                    </button>
                    <button
                      type="button"
                      disabled={disconnecting || publishing}
                      onClick={handleDisconnectClick}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Unlink className="h-3 w-3" />
                      <span>{disconnecting ? "A desligar…" : "Desconectar"}</span>
                    </button>
                  </div>
                </div>

                {blogs.length > 0 ? (
                  <div>
                    <label
                      htmlFor="blogger-select-blog"
                      className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                    >
                      Blog de destino
                    </label>
                    <select
                      id="blogger-select-blog"
                      value={activeBlog?.id || ""}
                      disabled={publishing}
                      onChange={(e) => onSelectBlog(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {blogs.map((blog) => (
                        <option key={blog.id} value={blog.id}>
                          {blog.name}
                          {blog.url ? ` (${blog.url.replace(/^https?:\/\//i, "")})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Nenhum blog listado automaticamente. Crie um blog no Blogger ou clique em &ldquo;Atualizar blogs&rdquo;.
                  </p>
                )}
              </div>

              {/* Post Title & Labels */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="blogger-post-title"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Título da postagem no Blogger
                  </label>
                  <input
                    id="blogger-post-title"
                    type="text"
                    value={titleInput}
                    disabled={publishing}
                    maxLength={300}
                    onChange={(e) => setTitleInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="blogger-post-labels"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Marcadores / Tags (separados por vírgula)
                  </label>
                  <input
                    id="blogger-post-labels"
                    type="text"
                    value={labelsInput}
                    disabled={publishing}
                    onChange={(e) => setLabelsInput(e.target.value)}
                    placeholder="Ex.: Tecnologia, Produtividade, IA"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                {/* Publish mode: Live vs Draft */}
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Status da postagem
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => {
                        setIsDraft(false);
                        onChangeDefaultIsDraft(false);
                      }}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        !isDraft
                          ? "border-orange-500 bg-orange-50 text-orange-800 dark:border-orange-500 dark:bg-orange-950/40 dark:text-orange-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      Publicar imediatamente
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => {
                        setIsDraft(true);
                        onChangeDefaultIsDraft(true);
                      }}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        isDraft
                          ? "border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-indigo-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      Salvar como rascunho
                    </button>
                  </div>
                </div>

                {/* Automatic post-generation publishing toggle */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 px-4 py-3 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Publicar automaticamente ao gerar novos artigos</span>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                      Quando ativado, o próximo artigo concluído no estúdio é enviado direto para este blog ({isDraft ? "como rascunho" : "publicado"}).
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPublish}
                    aria-label="Publicar automaticamente no Blogger ao gerar novos artigos"
                    onClick={() => onChangeAutoPublish(!autoPublish)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      autoPublish
                        ? "bg-indigo-600"
                        : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform ${
                        autoPublish ? "translate-x-5.5" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Conteúdo pronto para envio: {articleSectionsCount} secções ·{" "}
                  {articleWordCount} palavras em HTML limpo.
                </p>
              </div>

              {result && (
                <div
                  role={result.ok ? "status" : "alert"}
                  className={`rounded-xl border p-4 text-xs ${
                    result.ok
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : "border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                  }`}
                >
                  {result.ok ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {result.isDraft
                            ? "Rascunho criado no Blogger com sucesso!"
                            : "Artigo publicado no Blogger com sucesso!"}
                        </span>
                      </div>
                      {result.url && (
                        <a
                          href={result.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 dark:text-emerald-300"
                        >
                          <span>
                            {result.isDraft
                              ? "Visualizar no Blogger"
                              : "Abrir publicação no Blogger"}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-start gap-2 font-medium">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                        <span>{result.error || "Não foi possível publicar."}</span>
                      </div>
                      {result.code === "BLOGGER_RECONNECT_REQUIRED" && (
                        <a
                          href="/api/blogger/connect"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-orange-700"
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>Reconectar Google Blogger</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          <button
            type="button"
            disabled={publishing}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Fechar
          </button>

          {authenticated && connected && !needsReconnect && !loadingStatus && (
            <button
              type="button"
              disabled={publishing || !titleInput.trim() || !activeBlog?.id}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {publishing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {isDraft ? "A guardar rascunho…" : "A publicar…"}
                  </span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {isDraft ? "Enviar Rascunho" : "Publicar no Blogger"}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
