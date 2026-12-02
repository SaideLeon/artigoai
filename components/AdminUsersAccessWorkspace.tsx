"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Crown,
  Infinity as InfinityIcon,
  Loader2,
  MailPlus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserMinus,
  Users,
} from "lucide-react";

type AdminManagedUserItem = {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  role: "user" | "superadmin";
  isSuperAdmin: boolean;
  unlimitedGranted: boolean;
  isUnlimited: boolean;
  unlimitedSource: "admin" | "granted" | null;
  unlimitedGrantedAt: string | null;
  unlimitedGrantedBy: string | null;
  planId: string;
  planDisplayName: string;
  subscriptionStatus: string;
  monthlyArticlesUsed: number;
  monthlyImagesUsed: number;
  createdAt: string | null;
  lastSignInAt: string | null;
};

type UsersSummary = {
  totalUsers: number;
  adminsCount: number;
  grantedUnlimitedCount: number;
  totalUnlimitedCount: number;
};

type FilterMode = "all" | "unlimited" | "admins" | "standard";

export default function AdminUsersAccessWorkspace({
  onUnlimitedCountChange,
}: {
  onUnlimitedCountChange?: (count: number) => void;
}) {
  const [users, setUsers] = useState<AdminManagedUserItem[]>([]);
  const [summary, setSummary] = useState<UsersSummary>({
    totalUsers: 0,
    adminsCount: 0,
    grantedUnlimitedCount: 0,
    totalUnlimitedCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [grantingByEmail, setGrantingByEmail] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = (await res.json()) as {
        users?: AdminManagedUserItem[];
        summary?: UsersSummary;
        erro?: string;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.erro ?? "Não foi possível carregar os utilizadores.",
        });
        return;
      }
      const loadedUsers = data.users ?? [];
      const loadedSummary = data.summary ?? {
        totalUsers: loadedUsers.length,
        adminsCount: loadedUsers.filter((u) => u.isSuperAdmin).length,
        grantedUnlimitedCount: loadedUsers.filter(
          (u) => !u.isSuperAdmin && u.isUnlimited
        ).length,
        totalUnlimitedCount: loadedUsers.filter((u) => u.isUnlimited).length,
      };
      setUsers(loadedUsers);
      setSummary(loadedSummary);
      onUnlimitedCountChange?.(loadedSummary.totalUnlimitedCount);
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de rede ao consultar utilizadores.",
      });
    } finally {
      setLoading(false);
    }
  }, [onUnlimitedCountChange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadUsers();
    });
    return () => {
      active = false;
    };
  }, [loadUsers]);

  async function handleToggleUnlimited(
    target: AdminManagedUserItem,
    unlimited: boolean
  ) {
    setFeedback(null);
    setSavingUserId(target.id);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: target.id,
          unlimited,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        erro?: string;
        users?: AdminManagedUserItem[];
        summary?: UsersSummary;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.erro ?? "Erro ao atualizar permissão do utilizador.",
        });
        return;
      }
      if (data.users) setUsers(data.users);
      if (data.summary) {
        setSummary(data.summary);
        onUnlimitedCountChange?.(data.summary.totalUnlimitedCount);
      }
      setFeedback({
        type: "ok",
        text:
          data.message ??
          (unlimited
            ? "Uso ilimitado concedido com sucesso."
            : "Uso ilimitado revogado."),
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Falha de comunicação ao salvar alteração.",
      });
    } finally {
      setSavingUserId(null);
    }
  }

  async function handleGrantByEmail(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = emailInput.trim().toLowerCase();
    if (!cleaned) return;
    setFeedback(null);
    setGrantingByEmail(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleaned,
          unlimited: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        erro?: string;
        users?: AdminManagedUserItem[];
        summary?: UsersSummary;
      };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.erro ?? "Não foi possível liberar acesso para este e-mail.",
        });
        return;
      }
      if (data.users) setUsers(data.users);
      if (data.summary) {
        setSummary(data.summary);
        onUnlimitedCountChange?.(data.summary.totalUnlimitedCount);
      }
      setEmailInput("");
      setFeedback({
        type: "ok",
        text: data.message ?? `Uso ilimitado concedido para ${cleaned}.`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de rede ao conceder acesso por e-mail.",
      });
    } finally {
      setGrantingByEmail(false);
    }
  }

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filterMode === "unlimited" && !u.isUnlimited) return false;
      if (filterMode === "admins" && !u.isSuperAdmin) return false;
      if (filterMode === "standard" && u.isUnlimited) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.planDisplayName.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, filterMode]);

  return (
    <div className="space-y-5">
      {/* Header + Stats */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                <InfinityIcon className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Usuários & Uso Ilimitado de Todos os Planos
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
              Administradores supremos possuem acesso ilimitado automático. Selecione qualquer utilizador abaixo ou informe um e-mail para liberar artigos, imagens e o motor pago Gemini sem limites de planos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Atualizar lista</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total de utilizadores
            </p>
            <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {summary.totalUsers}
            </p>
          </div>
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/30">
            <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              Admins (ilimitado auto)
            </p>
            <p className="mt-1 text-xl font-bold text-indigo-900 dark:text-indigo-100 tabular-nums">
              {summary.adminsCount}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              Selecionados ilimitados
            </p>
            <p className="mt-1 text-xl font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">
              {summary.grantedUnlimitedCount}
            </p>
          </div>
          <div className="rounded-xl border border-violet-200/80 bg-violet-50/60 p-3 dark:border-violet-900/50 dark:bg-violet-950/30">
            <p className="text-[11px] font-medium text-violet-700 dark:text-violet-300">
              Total com acesso ilimitado
            </p>
            <p className="mt-1 text-xl font-bold text-violet-900 dark:text-violet-100 tabular-nums">
              {summary.totalUnlimitedCount}
            </p>
          </div>
        </div>
      </div>

      {/* Grant directly by email */}
      <form
        onSubmit={(e) => void handleGrantByEmail(e)}
        className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0F172A]"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <label
              htmlFor="grant-unlimited-email"
              className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <MailPlus className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              <span>Conceder uso ilimitado por e-mail</span>
            </label>
            <input
              id="grant-unlimited-email"
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Digite o e-mail de um utilizador registado (ex.: parceiro@gmail.com)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={grantingByEmail || !emailInput.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 self-end rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
          >
            {grantingByEmail ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>A liberar…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Liberar Uso Ilimitado</span>
              </>
            )}
          </button>
        </div>
      </form>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Search + Filter + Users Table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, e-mail ou plano…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "Todos" },
                { id: "unlimited", label: "Ilimitados" },
                { id: "admins", label: "Admins" },
                { id: "standard", label: "Planos padrão" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filterMode === tab.id
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading && users.length === 0 ? (
          <div className="p-10 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400" />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              A carregar utilizadores registados…
            </p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              Nenhum utilizador encontrado
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ajuste o filtro ou a pesquisa acima.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredUsers.map((u) => {
              const isBusy = savingUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70 dark:hover:bg-slate-900/50"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {u.fullName || "Usuário Artigen"}
                      </span>
                      {u.isSuperAdmin ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200">
                          <ShieldCheck className="h-3 w-3" />
                          <span>Admin Supremo · Ilimitado automático</span>
                        </span>
                      ) : u.isUnlimited ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
                          <Crown className="h-3 w-3" />
                          <span>Uso Ilimitado (Todos os planos)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          <span>Plano {u.planDisplayName}</span>
                        </span>
                      )}
                    </div>

                    <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                      {u.email || u.id}
                    </p>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Uso neste ciclo: {u.monthlyArticlesUsed} artigos ·{" "}
                      {u.monthlyImagesUsed} imagens
                      {u.unlimitedGrantedBy && !u.isSuperAdmin && (
                        <span>
                          {" "}
                          · Liberado por {u.unlimitedGrantedBy}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {u.isSuperAdmin ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Sempre ilimitado</span>
                      </span>
                    ) : u.isUnlimited ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleUnlimited(u, false)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UserMinus className="h-3.5 w-3.5" />
                        )}
                        <span>Revogar Ilimitado</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleUnlimited(u, true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5B4AF4] to-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5" />
                        )}
                        <span>Conceder Uso Ilimitado</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
