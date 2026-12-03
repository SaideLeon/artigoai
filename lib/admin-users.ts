import type { SupabaseClient, User as SupabaseAuthUser } from "@supabase/supabase-js";
import { isSupremeAdminEmail } from "@/lib/partners";
import {
  getPlanDisplayName,
  getPlanQuotaConfig,
  UNLIMITED_SENTINEL_LIMIT,
} from "@/lib/pricing";
import {
  resolveUnlimitedAccess,
  type UnlimitedSource,
} from "@/lib/usage-enforcement";

export type AdminManagedUserItem = {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  role: "user" | "superadmin";
  isSuperAdmin: boolean;
  unlimitedGranted: boolean;
  isUnlimited: boolean;
  unlimitedSource: UnlimitedSource;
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

export type AdminUsersSummary = {
  totalUsers: number;
  adminsCount: number;
  grantedUnlimitedCount: number;
  totalUnlimitedCount: number;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  return EMAIL_REGEX.test(value.trim());
}

async function listAllAuthUsers(
  admin: SupabaseClient
): Promise<Map<string, SupabaseAuthUser>> {
  const map = new Map<string, SupabaseAuthUser>();
  try {
    let page = 1;
    const perPage = 200;
    while (page <= 5) {
      const { data, error } = await admin.auth.admin.listUsers({
        page,
        perPage,
      });
      if (error || !data?.users) break;
      for (const u of data.users) {
        map.set(u.id, u);
      }
      if (data.users.length < perPage) break;
      page += 1;
    }
  } catch {
    // Fallback: continua apenas com public.profiles
  }
  return map;
}

export async function listAdminManagedUsers(
  admin: SupabaseClient
): Promise<{
  users: AdminManagedUserItem[];
  summary: AdminUsersSummary;
  unlimitedColumnAvailable: boolean;
}> {
  let unlimitedColumnAvailable = true;
  let profilesList: Array<Record<string, unknown>> = [];

  const primaryProfiles = await admin
    .from("profiles")
    .select(
      "id, email, full_name, avatar_url, role, created_at, unlimited_access, unlimited_granted_at, unlimited_granted_by"
    )
    .order("created_at", { ascending: false })
    .limit(1000);

  if (
    primaryProfiles.error &&
    /unlimited_access|unlimited_granted/i.test(primaryProfiles.error.message)
  ) {
    unlimitedColumnAvailable = false;
    const legacyProfiles = await admin
      .from("profiles")
      .select("id, email, full_name, avatar_url, role, created_at")
      .order("created_at", { ascending: false })
      .limit(1000);
    profilesList =
      (legacyProfiles.data as Array<Record<string, unknown>> | null) ?? [];
  } else {
    profilesList =
      (primaryProfiles.data as Array<Record<string, unknown>> | null) ?? [];
  }

  const [authUsersMap, { data: subsData }, { data: usageData }] =
    await Promise.all([
      listAllAuthUsers(admin),
      admin
        .from("subscriptions")
        .select("*")
        .limit(1000),
      admin
        .from("usage_limits")
        .select("*")
        .limit(1000),
    ]);

  const profileMap = new Map<string, Record<string, unknown>>();
  for (const p of profilesList) {
    if (typeof p.id === "string") {
      profileMap.set(p.id, p);
    }
  }

  const subMap = new Map<string, Record<string, unknown>>();
  for (const s of (subsData as Array<Record<string, unknown>> | null) ?? []) {
    if (typeof s.user_id === "string") {
      subMap.set(s.user_id, s);
    }
  }

  const usageMap = new Map<string, Record<string, unknown>>();
  for (const u of (usageData as Array<Record<string, unknown>> | null) ?? []) {
    if (typeof u.user_id === "string") {
      usageMap.set(u.user_id, u);
    }
  }

  const allUserIds = new Set<string>([
    ...profileMap.keys(),
    ...authUsersMap.keys(),
  ]);

  const items: AdminManagedUserItem[] = [];

  for (const id of allUserIds) {
    const profile = profileMap.get(id);
    const authUser = authUsersMap.get(id);
    const sub = subMap.get(id);
    const usage = usageMap.get(id);

    const email = String(
      profile?.email || authUser?.email || ""
    ).trim();
    const metaName =
      typeof authUser?.user_metadata?.full_name === "string"
        ? authUser.user_metadata.full_name
        : typeof authUser?.user_metadata?.name === "string"
        ? authUser.user_metadata.name
        : "";
    const fullName = String(
      profile?.full_name || metaName || (email ? email.split("@")[0] : "Usuário Artigen")
    ).trim();
    const avatarUrl = String(
      profile?.avatar_url || authUser?.user_metadata?.avatar_url || ""
    );

    const dbRole =
      profile?.role === "superadmin" ? "superadmin" : "user";
    const isSuperAdmin =
      dbRole === "superadmin" || (Boolean(email) && isSupremeAdminEmail(email));

    const planId = typeof sub?.plan === "string" ? sub.plan : "free";
    const activePackage =
      typeof sub?.active_package === "string" ? sub.active_package : "free";
    const subscriptionStatus =
      typeof sub?.status === "string" ? sub.status : "active";

    const profileUnlimited = Boolean(profile?.unlimited_access);
    const unlimitedRes = resolveUnlimitedAccess({
      isSuperAdmin,
      profileUnlimitedAccess: profileUnlimited,
      subscriptionPlan: planId,
      subscriptionActivePackage: activePackage,
      subscriptionStatus,
    });

    const grantedFlag =
      profileUnlimited ||
      (subscriptionStatus === "active" &&
        (planId === "unlimited" || activePackage === "unlimited"));

    items.push({
      id,
      email,
      fullName,
      avatarUrl,
      role: isSuperAdmin ? "superadmin" : "user",
      isSuperAdmin,
      unlimitedGranted: grantedFlag,
      isUnlimited: unlimitedRes.isUnlimited,
      unlimitedSource: unlimitedRes.unlimitedSource,
      unlimitedGrantedAt:
        typeof profile?.unlimited_granted_at === "string"
          ? profile.unlimited_granted_at
          : null,
      unlimitedGrantedBy:
        typeof profile?.unlimited_granted_by === "string"
          ? profile.unlimited_granted_by
          : null,
      planId: unlimitedRes.isUnlimited ? "unlimited" : planId,
      planDisplayName: unlimitedRes.isUnlimited
        ? "Ilimitado"
        : getPlanDisplayName(planId),
      subscriptionStatus,
      monthlyArticlesUsed: Math.max(
        0,
        Number(usage?.monthly_articles_used ?? 0)
      ),
      monthlyImagesUsed: Math.max(0, Number(usage?.monthly_images_used ?? 0)),
      createdAt:
        typeof profile?.created_at === "string"
          ? profile.created_at
          : authUser?.created_at ?? null,
      lastSignInAt: authUser?.last_sign_in_at ?? null,
    });
  }

  items.sort((a, b) => {
    if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1;
    if (a.isUnlimited !== b.isUnlimited) return a.isUnlimited ? -1 : 1;
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tB - tA;
  });

  const adminsCount = items.filter((i) => i.isSuperAdmin).length;
  const grantedUnlimitedCount = items.filter(
    (i) => !i.isSuperAdmin && i.isUnlimited
  ).length;
  const totalUnlimitedCount = items.filter((i) => i.isUnlimited).length;

  return {
    users: items,
    summary: {
      totalUsers: items.length,
      adminsCount,
      grantedUnlimitedCount,
      totalUnlimitedCount,
    },
    unlimitedColumnAvailable,
  };
}

export async function updateUserUnlimitedAccess(params: {
  admin: SupabaseClient;
  grantedByEmail: string;
  userId?: string;
  email?: string;
  unlimited: boolean;
}): Promise<
  | { ok: true; message: string; userId: string }
  | { ok: false; status: number; error: string }
> {
  const { admin, grantedByEmail, unlimited } = params;
  let targetUserId = params.userId?.trim() ?? "";
  const rawEmail = params.email?.trim().toLowerCase() ?? "";

  if (!targetUserId && !rawEmail) {
    return {
      ok: false,
      status: 400,
      error: "Informe o utilizador ou e-mail para atualizar o acesso.",
    };
  }

  if (targetUserId && !isValidUuid(targetUserId)) {
    return {
      ok: false,
      status: 400,
      error: "Identificador de utilizador inválido.",
    };
  }

  if (!targetUserId && rawEmail) {
    if (!isValidEmail(rawEmail)) {
      return {
        ok: false,
        status: 400,
        error: "E-mail inválido.",
      };
    }

    const { data: matchedProfile } = await admin
      .from("profiles")
      .select("id, email")
      .ilike("email", rawEmail)
      .maybeSingle();

    if (matchedProfile?.id) {
      targetUserId = String(matchedProfile.id);
    } else {
      const authMap = await listAllAuthUsers(admin);
      for (const [uid, authUser] of authMap.entries()) {
        if ((authUser.email ?? "").trim().toLowerCase() === rawEmail) {
          targetUserId = uid;
          break;
        }
      }
    }

    if (!targetUserId) {
      return {
        ok: false,
        status: 404,
        error: `Nenhum utilizador registado encontrado com o e-mail ${rawEmail}. Peça para entrar no Artigen ao menos uma vez primeiro.`,
      };
    }
  }

  // Lê dados atuais do utilizador alvo
  const [{ data: existingProfile }, { data: existingSub }, authRes] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, email, full_name, avatar_url, role")
        .eq("id", targetUserId)
        .maybeSingle(),
      admin
        .from("subscriptions")
        .select("*")
        .eq("user_id", targetUserId)
        .maybeSingle(),
      admin.auth.admin.getUserById(targetUserId).catch(() => ({ data: { user: null } })),
    ]);

  const authUser = authRes?.data?.user ?? null;
  if (!existingProfile && !authUser) {
    return {
      ok: false,
      status: 404,
      error: "Utilizador não encontrado no sistema.",
    };
  }

  const targetEmail = String(
    existingProfile?.email || authUser?.email || ""
  ).trim();
  const isTargetSuperAdmin =
    existingProfile?.role === "superadmin" ||
    (Boolean(targetEmail) && isSupremeAdminEmail(targetEmail));

  if (!unlimited && isTargetSuperAdmin) {
    return {
      ok: false,
      status: 400,
      error:
        "Administradores supremos já possuem uso ilimitado automático por padrão.",
    };
  }

  // Garante linha em public.profiles
  if (!existingProfile && authUser) {
    const fallbackName =
      typeof authUser.user_metadata?.full_name === "string"
        ? authUser.user_metadata.full_name
        : targetEmail.split("@")[0] || "Usuário Artigen";
    await admin.from("profiles").upsert(
      {
        id: targetUserId,
        email: targetEmail,
        full_name: fallbackName,
        avatar_url:
          typeof authUser.user_metadata?.avatar_url === "string"
            ? authUser.user_metadata.avatar_url
            : "",
      },
      { onConflict: "id" }
    );
  }

  const nowIso = new Date().toISOString();

  // Tenta atualizar coluna dedicada unlimited_access em public.profiles (caso migração 18 já esteja aplicada)
  let profileUpdated = false;
  const profileRes = await admin
    .from("profiles")
    .update({
      unlimited_access: unlimited,
      unlimited_granted_at: unlimited ? nowIso : null,
      unlimited_granted_by: unlimited ? grantedByEmail : null,
      updated_at: nowIso,
    })
    .eq("id", targetUserId);

  if (!profileRes.error) {
    profileUpdated = true;
  }

  async function upsertSubscriptionResilient(
    initialPayload: Record<string, unknown>
  ): Promise<{ ok: boolean; errorMessage?: string }> {
    const payload: Record<string, unknown> = { ...initialPayload };
    for (let attempt = 0; attempt < 6; attempt++) {
      const { error } = await admin
        .from("subscriptions")
        .upsert(payload, { onConflict: "user_id" });

      if (!error) {
        return { ok: true };
      }

      const missingColMatch = error.message.match(
        /Could not find the '([^']+)' column/i
      );
      const missingCol = missingColMatch?.[1];
      if (missingCol && missingCol !== "user_id" && missingCol !== "plan" && missingCol in payload) {
        delete payload[missingCol];
        continue;
      }

      return { ok: false, errorMessage: error.message };
    }
    return {
      ok: false,
      errorMessage: "Não foi possível atualizar a tabela subscriptions.",
    };
  }

  if (unlimited) {
    const existingPlan =
      typeof existingSub?.plan === "string" ? existingSub.plan : "free";
    const planToStore =
      existingPlan === "starter" ||
      existingPlan === "pro" ||
      existingPlan === "agencia"
        ? existingPlan
        : "custom";

    const subRes = await upsertSubscriptionResilient({
      user_id: targetUserId,
      plan: planToStore,
      active_package: "unlimited",
      status: "active",
      current_period_end: existingSub?.current_period_end ?? null,
      updated_at: nowIso,
    });

    if (!subRes.ok && !profileUpdated) {
      return {
        ok: false,
        status: 500,
        error: `Falha ao gravar acesso ilimitado: ${subRes.errorMessage}`,
      };
    }

    await admin
      .from("usage_limits")
      .upsert(
        {
          user_id: targetUserId,
          monthly_articles_limit: UNLIMITED_SENTINEL_LIMIT,
        },
        { onConflict: "user_id" }
      )
      .then(() => null, () => null);

    return {
      ok: true,
      userId: targetUserId,
      message: `Uso ilimitado de todos os planos concedido para ${targetEmail || targetUserId}.`,
    };
  }

  // Revogação: preserva assinatura paga real se houver, caso contrário volta a free
  const existingPlan =
    typeof existingSub?.plan === "string" ? existingSub.plan : "free";
  const hasRealPaidPlan =
    (existingPlan === "starter" ||
      existingPlan === "pro" ||
      existingPlan === "agencia") &&
    (Boolean(existingSub?.cakto_subscription_id) ||
      Boolean(existingSub?.stripe_subscription_id) ||
      (typeof existingSub?.current_period_end === "string" &&
        new Date(existingSub.current_period_end).getTime() > Date.now()));

  const restoredPlan = hasRealPaidPlan ? existingPlan : "free";
  const restoredCfg = getPlanQuotaConfig(restoredPlan);

  const revokeRes = await upsertSubscriptionResilient({
    user_id: targetUserId,
    plan: restoredPlan,
    active_package: restoredPlan,
    status: "active",
    current_period_end: hasRealPaidPlan
      ? existingSub?.current_period_end ?? null
      : null,
    updated_at: nowIso,
  });

  if (!revokeRes.ok && !profileUpdated) {
    return {
      ok: false,
      status: 500,
      error: `Falha ao revogar uso ilimitado: ${revokeRes.errorMessage}`,
    };
  }

  await admin
    .from("usage_limits")
    .upsert(
      {
        user_id: targetUserId,
        monthly_articles_limit: restoredCfg.artigosMes,
      },
      { onConflict: "user_id" }
    )
    .then(() => null, () => null);

  return {
    ok: true,
    userId: targetUserId,
    message: hasRealPaidPlan
      ? `Uso ilimitado revogado para ${targetEmail || targetUserId}. Plano pago (${restoredCfg.nome}) mantido.`
      : `Uso ilimitado revogado para ${targetEmail || targetUserId}. Conta regressada ao plano Grátis.`,
  };
}
