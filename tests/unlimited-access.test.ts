import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  getPlanDisplayName,
  getPlanQuotaConfig,
  isUnlimitedPlanId,
  UNLIMITED_PLAN_ID,
  UNLIMITED_SENTINEL_LIMIT,
} from "@/lib/pricing";
import { resolveUnlimitedAccess } from "@/lib/usage-enforcement";
import { isValidEmail, isValidUuid } from "@/lib/admin-users";

describe("Uso Ilimitado — Administradores e Utilizadores Selecionados", () => {
  test("1) getPlanQuotaConfig e getPlanDisplayName reconhecem o plano ilimitado corretamente", () => {
    assert.equal(isUnlimitedPlanId("unlimited"), true);
    assert.equal(isUnlimitedPlanId("starter"), false);

    const cfg = getPlanQuotaConfig(UNLIMITED_PLAN_ID);
    assert.equal(cfg.id, "unlimited");
    assert.equal(cfg.nome, "Ilimitado");
    assert.equal(cfg.isPaid, true);
    assert.equal(cfg.isUnlimited, true);
    assert.equal(cfg.artigosMes, UNLIMITED_SENTINEL_LIMIT);
    assert.equal(cfg.imagensPorArtigo, UNLIMITED_SENTINEL_LIMIT);
    assert.equal(cfg.imagensMes, UNLIMITED_SENTINEL_LIMIT);

    assert.equal(getPlanDisplayName("unlimited"), "Ilimitado");
    assert.equal(getPlanDisplayName("custom"), "Ilimitado");
  });

  test("2) Superadmin recebe uso ilimitado automático independentemente da assinatura", () => {
    const res = resolveUnlimitedAccess({
      isSuperAdmin: true,
      profileUnlimitedAccess: false,
      subscriptionPlan: "free",
      subscriptionActivePackage: "free",
      subscriptionStatus: "canceled",
    });

    assert.equal(res.isUnlimited, true);
    assert.equal(res.unlimitedSource, "admin");
  });

  test("3) Utilizador selecionado pelo administrador recebe uso ilimitado via perfil ou assinatura ativa", () => {
    const viaProfile = resolveUnlimitedAccess({
      isSuperAdmin: false,
      profileUnlimitedAccess: true,
      subscriptionPlan: "free",
      subscriptionActivePackage: "free",
      subscriptionStatus: "active",
    });
    assert.equal(viaProfile.isUnlimited, true);
    assert.equal(viaProfile.unlimitedSource, "granted");

    const viaCustomPackage = resolveUnlimitedAccess({
      isSuperAdmin: false,
      profileUnlimitedAccess: false,
      subscriptionPlan: "custom",
      subscriptionActivePackage: "unlimited",
      subscriptionStatus: "active",
    });
    assert.equal(viaCustomPackage.isUnlimited, true);
    assert.equal(viaCustomPackage.unlimitedSource, "granted");

    const revoked = resolveUnlimitedAccess({
      isSuperAdmin: false,
      profileUnlimitedAccess: false,
      subscriptionPlan: "free",
      subscriptionActivePackage: "free",
      subscriptionStatus: "active",
    });
    assert.equal(revoked.isUnlimited, false);
    assert.equal(revoked.unlimitedSource, null);

    const canceledSub = resolveUnlimitedAccess({
      isSuperAdmin: false,
      profileUnlimitedAccess: false,
      subscriptionPlan: "custom",
      subscriptionActivePackage: "unlimited",
      subscriptionStatus: "canceled",
    });
    assert.equal(canceledSub.isUnlimited, false);
    assert.equal(canceledSub.unlimitedSource, null);
  });

  test("4) Validações de entrada e proteção administrativa na rota /api/admin/users e SQL", () => {
    assert.equal(
      isValidUuid("550e8400-e29b-41d4-a716-446655440000"),
      true
    );
    assert.equal(isValidUuid("invalido"), false);
    assert.equal(isValidEmail("parceiro@artificializar.site"), true);
    assert.equal(isValidEmail("nao-e-email"), false);

    const routeSrc = readFileSync(
      path.join(process.cwd(), "app/api/admin/users/route.ts"),
      "utf8"
    );
    assert.ok(routeSrc.includes("requireSupremeAdmin()"));

    const sqlSrc = readFileSync(
      path.join(process.cwd(), "supabase/18_unlimited_access.sql"),
      "utf8"
    );
    assert.ok(sqlSrc.includes("unlimited_access"));
    assert.ok(sqlSrc.includes("trg_protect_profile_role_field"));
    assert.ok(sqlSrc.includes("'unlimited'"));

    const adminUsersSrc = readFileSync(
      path.join(process.cwd(), "lib/admin-users.ts"),
      "utf8"
    );
    assert.ok(!adminUsersSrc.includes("cakto_customer_email:"));
    assert.ok(adminUsersSrc.includes("upsertSubscriptionResilient"));
  });
});
