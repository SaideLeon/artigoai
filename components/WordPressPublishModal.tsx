"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  LogIn,
  PlugZap,
  Send,
  ShieldAlert,
  Sparkles,
  Unlink,
  X,
} from "lucide-react";

export type WordPressCategoryOption = {
  id: number;
  name: string;
  slug?: string;
};

export type WordPressPublishStatus = "publish" | "draft" | "future";

export type WordPressPublishResponse = {
  ok: boolean;
  id?: number;
  url?: string;
  title?: string;
  status?: string;
  date?: string;
  uploadedImages?: number;
  error?: string;
  code?: string;
};

export type WordPressConnectTestResult = {
  ok: boolean;
  message: string;
  siteUrl?: string;
  siteName?: string;
  categories?: WordPressCategoryOption[];
};

type WordPressPublishModalProps = {
  open: boolean;
  onClose: () => void;
  authenticated: boolean;
  onSignIn: () => void;
  connected: boolean;
  loadingStatus: boolean;
  siteUrl: string;
  siteName: string;
  username: string;
  categories: WordPressCategoryOption[];
  autoPublish: boolean;
  onChangeAutoPublish: (val: boolean) => void;
  defaultIsDraft: boolean;
  onChangeDefaultIsDraft: (val: boolean) => void;
  onConnect: (opts: {
    siteUrl: string;
    username: string;
    appPassword: string;
    testOnly?: boolean;
  }) => Promise<WordPressConnectTestResult>;
  onTestSavedConnection: () => Promise<WordPressConnectTestResult>;
  onDisconnect: () => Promise<void>;
  articleTitle: string;
  articleTags: string[];
  articleWordCount: number;
  articleSectionsCount: number;
  onPublish: (opts: {
    title: string;
    tags: string[];
    categories: string[];
    status: WordPressPublishStatus;
    scheduledDate?: string;
  }) => Promise<WordPressPublishResponse>;
};

function getDefaultScheduleLocalValue(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  tomorrow.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(
    tomorrow.getDate()
  )}T${pad(tomorrow.getHours())}:${pad(tomorrow.getMinutes())}`;
}

export default function WordPressPublishModal(
  props: WordPressPublishModalProps
) {
  if (!props.open) return null;
  const modalKey = `${props.articleTitle}-${props.articleTags.join(",")}-${
    props.connected ? "1" : "0"
  }`;
  return <WordPressPublishModalInner key={modalKey} {...props} />;
}

function WordPressPublishModalInner({
  open,
  onClose,
  authenticated,
  onSignIn,
  connected,
  loadingStatus,
  siteUrl,
  siteName,
  username,
  categories,
  autoPublish,
  onChangeAutoPublish,
  defaultIsDraft,
  onChangeDefaultIsDraft,
  onConnect,
  onTestSavedConnection,
  onDisconnect,
  articleTitle,
  articleTags,
  articleWordCount,
  articleSectionsCount,
  onPublish,
}: WordPressPublishModalProps) {
  // Connection form state (when disconnected)
  const [siteInput, setSiteInput] = useState(siteUrl || "");
  const [userInput, setUserInput] = useState(username || "");
  const [passInput, setPassInput] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [savingConn, setSavingConn] = useState(false);
  const [connFeedback, setConnFeedback] =
    useState<WordPressConnectTestResult | null>(null);

  // Publish form state (when connected)
  const [titleInput, setTitleInput] = useState(articleTitle);
  const [categoriesInput, setCategoriesInput] = useState("");
  const [tagsInput, setTagsInput] = useState(articleTags.join(", "));
  const [postStatus, setPostStatus] = useState<WordPressPublishStatus>(
    defaultIsDraft ? "draft" : "publish"
  );
  const [scheduledLocal, setScheduledLocal] = useState(
    getDefaultScheduleLocalValue
  );
  const [publishing, setPublishing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [publishResult, setPublishResult] =
    useState<WordPressPublishResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !publishing && !savingConn) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, publishing, savingConn, onClose]);

  async function handleTestNewConnection() {
    if (testingConn || savingConn) return;
    setTestingConn(true);
    setConnFeedback(null);
    try {
      const res = await onConnect({
        siteUrl: siteInput,
        username: userInput,
        appPassword: passInput,
        testOnly: true,
      });
      setConnFeedback(res);
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSaveConnection() {
    if (savingConn || testingConn) return;
    setSavingConn(true);
    setConnFeedback(null);
    try {
      const res = await onConnect({
        siteUrl: siteInput,
        username: userInput,
        appPassword: passInput,
        testOnly: false,
      });
      setConnFeedback(res);
      if (res.ok) {
        setPassInput("");
      }
    } finally {
      setSavingConn(false);
    }
  }

  async function handleTestSavedClick() {
    if (testingConn || publishing) return;
    setTestingConn(true);
    setConnFeedback(null);
    try {
      const res = await onTestSavedConnection();
      setConnFeedback(res);
    } finally {
      setTestingConn(false);
    }
  }

  async function handleDisconnectClick() {
    if (disconnecting || publishing) return;
    setDisconnecting(true);
    try {
      await onDisconnect();
      setPublishResult(null);
      setConnFeedback(null);
    } finally {
      setDisconnecting(false);
    }
  }

  function handleToggleCategoryChip(catName: string) {
    const current = categoriesInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.some(
      (c) => c.toLowerCase() === catName.toLowerCase()
    );
    const next = exists
      ? current.filter((c) => c.toLowerCase() !== catName.toLowerCase())
      : [...current, catName];
    setCategoriesInput(next.join(", "));
  }

  async function handleSubmitPublish() {
    const cleanTitle = titleInput.trim();
    if (!cleanTitle || publishing) return;

    let scheduledIso: string | undefined;
    if (postStatus === "future") {
      if (!scheduledLocal) {
        setPublishResult({
          ok: false,
          error: "Selecione a data e hora do agendamento.",
        });
        return;
      }
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setPublishResult({
          ok: false,
          error: "Escolha uma data e hora no futuro para agendar.",
        });
        return;
      }
      scheduledIso = parsed.toISOString();
    }

    setPublishing(true);
    setPublishResult(null);

    const parsedTags = tagsInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
    const parsedCategories = categoriesInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);

    try {
      const res = await onPublish({
        title: cleanTitle,
        tags: parsedTags,
        categories: parsedCategories,
        status: postStatus,
        scheduledDate: scheduledIso,
      });
      setPublishResult(res);
    } finally {
      setPublishing(false);
    }
  }

  const selectedCategoryLowerSet = new Set(
    categoriesInput
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wordpress-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !publishing && !savingConn) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
              <Globe className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="wordpress-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Publicar no WordPress (.org)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Envie imagens para a Biblioteca de Mídia, defina categorias e publique, salve em rascunho ou agende.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={publishing || savingConn}
            onClick={onClose}
            aria-label="Fechar janela do WordPress"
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
                Entre com sua conta Google para conectar o WordPress
              </p>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                A palavra-passe de aplicação do seu WordPress fica cifrada com AES-256 no servidor e associada à sua conta Mulebi.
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
              <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
              <span>A verificar ligação com o WordPress…</span>
            </div>
          ) : !connected ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 p-4 text-xs leading-relaxed text-slate-700 dark:border-sky-900/50 dark:bg-sky-950/25 dark:text-slate-300">
                <p className="font-bold text-slate-900 dark:text-white">
                  Como gerar a Palavra-passe de Aplicação (WordPress 5.6+)
                </p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    No painel do seu site WordPress (com <strong>HTTPS</strong> ativo), acesse{" "}
                    <strong>Utilizadores → Perfil → Palavras-passe de aplicação</strong>.
                  </li>
                  <li>
                    Digite <strong>Mulebi</strong> e clique em{" "}
                    <strong>Adicionar nova palavra-passe de aplicação</strong>.
                  </li>
                  <li>
                    Recomendado por segurança: crie um utilizador com função{" "}
                    <strong>Autor</strong> ou <strong>Editor</strong> dedicado ao Mulebi em vez da conta Administrador.
                  </li>
                </ol>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="wp-site-url"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Endereço do site WordPress (HTTPS obrigatório)
                  </label>
                  <input
                    id="wp-site-url"
                    type="url"
                    value={siteInput}
                    disabled={savingConn || testingConn}
                    onChange={(e) => setSiteInput(e.target.value)}
                    placeholder="https://meublog.com.br"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="wp-username"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Nome de utilizador
                    </label>
                    <input
                      id="wp-username"
                      type="text"
                      value={userInput}
                      disabled={savingConn || testingConn}
                      onChange={(e) => setUserInput(e.target.value)}
                      placeholder="mulebi-editor"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wp-app-password"
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Palavra-passe de aplicação
                    </label>
                    <div className="relative">
                      <input
                        id="wp-app-password"
                        type={showPass ? "text" : "password"}
                        value={passInput}
                        disabled={savingConn || testingConn}
                        onChange={(e) => setPassInput(e.target.value)}
                        placeholder="xxxx xxxx xxxx xxxx"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-3.5 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? "Ocultar senha" : "Mostrar senha"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showPass ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {connFeedback && (
                <div
                  role={connFeedback.ok ? "status" : "alert"}
                  className={`flex items-start gap-2 rounded-xl border p-3.5 text-xs ${
                    connFeedback.ok
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : "border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                  }`}
                >
                  {connFeedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <span>{connFeedback.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={
                    testingConn ||
                    savingConn ||
                    !siteInput.trim() ||
                    !userInput.trim() ||
                    !passInput.trim()
                  }
                  onClick={() => void handleTestNewConnection()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  {testingConn ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>A testar ligação…</span>
                    </>
                  ) : (
                    <>
                      <PlugZap className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                      <span>Testar conexão</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={
                    savingConn ||
                    testingConn ||
                    !siteInput.trim() ||
                    !userInput.trim() ||
                    !passInput.trim()
                  }
                  onClick={() => void handleSaveConnection()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingConn ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>A validar e guardar…</span>
                    </>
                  ) : (
                    <>
                      <Globe className="h-3.5 w-3.5" />
                      <span>Conectar WordPress</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Connected Site Card */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        WordPress conectado: {siteName || siteUrl}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {siteUrl} · utilizador: @{username}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testingConn || publishing}
                      onClick={() => void handleTestSavedClick()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {testingConn ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <PlugZap className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                      )}
                      <span>Testar conexão</span>
                    </button>
                    <button
                      type="button"
                      disabled={disconnecting || publishing}
                      onClick={() => void handleDisconnectClick()}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Unlink className="h-3 w-3" />
                      <span>{disconnecting ? "A desligar…" : "Desconectar"}</span>
                    </button>
                  </div>
                </div>

                {connFeedback && (
                  <div
                    role={connFeedback.ok ? "status" : "alert"}
                    className={`flex items-start gap-2 rounded-lg border p-2.5 text-[11px] ${
                      connFeedback.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                        : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                    }`}
                  >
                    {connFeedback.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    )}
                    <span>{connFeedback.message}</span>
                  </div>
                )}
              </div>

              {/* Post Title, Categories, Tags */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="wp-post-title"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Título do post no WordPress
                  </label>
                  <input
                    id="wp-post-title"
                    type="text"
                    value={titleInput}
                    disabled={publishing}
                    maxLength={300}
                    onChange={(e) => setTitleInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="wp-post-categories"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Categorias (separadas por vírgula)
                  </label>
                  <input
                    id="wp-post-categories"
                    type="text"
                    value={categoriesInput}
                    disabled={publishing}
                    onChange={(e) => setCategoriesInput(e.target.value)}
                    placeholder="Ex.: Tutoriais, Tecnologia"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {categories.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {categories.slice(0, 12).map((cat) => {
                        const active = selectedCategoryLowerSet.has(
                          cat.name.toLowerCase()
                        );
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            disabled={publishing}
                            onClick={() => handleToggleCategoryChip(cat.name)}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              active
                                ? "border-sky-500 bg-sky-50 text-sky-700 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {cat.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="wp-post-tags"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Tags (separadas por vírgula)
                  </label>
                  <input
                    id="wp-post-tags"
                    type="text"
                    value={tagsInput}
                    disabled={publishing}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="Ex.: SEO, WordPress, Produtividade"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                {/* Publish mode: Publish | Draft | Future (Schedule) */}
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Status da postagem
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => {
                        setPostStatus("publish");
                        onChangeDefaultIsDraft(false);
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        postStatus === "publish"
                          ? "border-sky-600 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      Publicar agora
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => {
                        setPostStatus("draft");
                        onChangeDefaultIsDraft(true);
                      }}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        postStatus === "draft"
                          ? "border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/40 dark:text-indigo-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      Rascunho
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => setPostStatus("future")}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        postStatus === "future"
                          ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>Agendar</span>
                    </button>
                  </div>
                </div>

                {postStatus === "future" && (
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <label
                      htmlFor="wp-schedule-date"
                      className="mb-1.5 block text-xs font-semibold text-emerald-900 dark:text-emerald-200"
                    >
                      Data e hora de publicação automática no WordPress
                    </label>
                    <input
                      id="wp-schedule-date"
                      type="datetime-local"
                      value={scheduledLocal}
                      disabled={publishing}
                      onChange={(e) => setScheduledLocal(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <p className="mt-1.5 text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                      O próprio WordPress publicará o artigo automaticamente no horário definido.
                    </p>
                  </div>
                )}

                {/* Automatic post-generation publishing toggle */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 px-4 py-3 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Publicar automaticamente no WordPress ao gerar artigos</span>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                      Envia cada novo artigo concluído direto para este site ({defaultIsDraft ? "como rascunho" : "publicado"}).
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPublish}
                    aria-label="Publicar automaticamente no WordPress ao gerar novos artigos"
                    onClick={() => onChangeAutoPublish(!autoPublish)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      autoPublish
                        ? "bg-sky-600"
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
                  {articleSectionsCount} secções · {articleWordCount} palavras ·
                  As imagens são enviadas diretamente para a biblioteca de mídia do seu WordPress.
                </p>
              </div>

              {publishResult && (
                <div
                  role={publishResult.ok ? "status" : "alert"}
                  className={`rounded-xl border p-4 text-xs ${
                    publishResult.ok
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : "border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                  }`}
                >
                  {publishResult.ok ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {publishResult.status === "future"
                            ? "Artigo agendado no WordPress com sucesso!"
                            : publishResult.status === "draft"
                            ? "Rascunho criado no WordPress com sucesso!"
                            : "Artigo publicado no WordPress com sucesso!"}
                        </span>
                      </div>
                      {typeof publishResult.uploadedImages === "number" &&
                        publishResult.uploadedImages > 0 && (
                          <p className="text-[11px] opacity-90">
                            {publishResult.uploadedImages}{" "}
                            {publishResult.uploadedImages === 1
                              ? "imagem enviada para a biblioteca de mídia."
                              : "imagens enviadas para a biblioteca de mídia."}
                          </p>
                        )}
                      {publishResult.url && (
                        <a
                          href={publishResult.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 dark:text-emerald-300"
                        >
                          <span>
                            {publishResult.status === "publish"
                              ? "Abrir publicação no WordPress"
                              : "Visualizar no WordPress"}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 font-medium">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <span>
                        {publishResult.error ||
                          "Não foi possível publicar no WordPress."}
                      </span>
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
            disabled={publishing || savingConn}
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Fechar
          </button>

          {authenticated && connected && !loadingStatus && (
            <button
              type="button"
              disabled={publishing || !titleInput.trim()}
              onClick={() => void handleSubmitPublish()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {publishing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {postStatus === "future"
                      ? "A agendar…"
                      : postStatus === "draft"
                      ? "A guardar rascunho…"
                      : "A publicar…"}
                  </span>
                </>
              ) : (
                <>
                  {postStatus === "future" ? (
                    <CalendarClock className="h-3.5 w-3.5" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {postStatus === "future"
                      ? "Agendar no WordPress"
                      : postStatus === "draft"
                      ? "Enviar Rascunho"
                      : "Publicar no WordPress"}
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
