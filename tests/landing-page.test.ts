import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { buildStructuredDataJsonLd, LANDING_FAQS, SITE_DESCRIPTION } from "@/lib/seo";
import { ESTILOS_IMAGEM } from "@/lib/types";
import { FREE_PLAN, SUBSCRIPTION_PLANS } from "@/lib/pricing";

describe("Landing Page e SEO sincronizados com recursos atuais do Mulebi", () => {
  const landingPath = path.join(process.cwd(), "components", "LandingPage.tsx");
  const landingSource = readFileSync(landingPath, "utf8");

  test("LandingPage referencia fontes reais e não importa módulos server-only", () => {
    assert.ok(landingSource.includes("ESTILOS_IMAGEM"));
    assert.ok(landingSource.includes("FREE_PLAN"));
    assert.ok(landingSource.includes("SUBSCRIPTION_PLANS"));
    assert.ok(landingSource.includes("LANDING_FAQS"));
    assert.doesNotMatch(landingSource, /from\s+["']@\/lib\/partners["']/);
    assert.doesNotMatch(landingSource, /Stripe/i);
    assert.doesNotMatch(landingSource, /Qualidade padrão/i);
  });

  test("LandingPage cobre entradas por título, 5 links primários, voz, link do blog, links contextuais, HTML duplo e parceiros", () => {
    assert.ok(landingSource.includes("Links Primários"));
    assert.ok(landingSource.includes("Narração por Voz"));
    assert.ok(landingSource.includes("Sugestões pelo Link do Blog"));
    assert.ok(landingSource.includes("Leia também"));
    assert.ok(landingSource.includes("links contextuais"));
    assert.ok(landingSource.includes("HTML completo"));
    assert.ok(landingSource.includes("&lt;section&gt;"));
    assert.doesNotMatch(landingSource, /sitemap/i);
    assert.ok(landingSource.includes("Auditoria SEO"));
    assert.ok(landingSource.includes("Pré-visualização e Regeneração de Imagens"));
    assert.ok(landingSource.includes("Publique direto no Google Blogger"));
    assert.ok(landingSource.includes("Publicação automática no Blogger"));
    assert.ok(landingSource.includes("Programa de Parceiros"));
    assert.ok(
      landingSource.includes(
        "Explique sua pauta falando no microfone para transformar em post"
      )
    );
    assert.ok(landingSource.includes("ganhe dinheiro com AdSense"));
    assert.ok(landingSource.includes('href="/studio"'));
    assert.ok(landingSource.includes('href="/mascote"'));
    assert.ok(landingSource.includes('href="/parceiro"'));
    assert.ok(landingSource.includes('href="/llms.txt"'));
    assert.equal(ESTILOS_IMAGEM.length, 6);
  });

  test("lib/seo.ts reflete planos, FAQs e recursos atualizados no JSON-LD", () => {
    assert.ok(SITE_DESCRIPTION.includes("narração por voz"));
    assert.ok(SITE_DESCRIPTION.includes("links primários"));
    assert.ok(LANDING_FAQS.length >= 5);

    const parsed = JSON.parse(buildStructuredDataJsonLd()) as {
      "@graph": Array<Record<string, unknown>>;
    };
    const software = parsed["@graph"].find(
      (node) => node["@id"]?.toString().endsWith("/#software")
    );
    assert.ok(software);
    const features = software.featureList as string[];
    assert.ok(features.some((f) => f.includes("Narração por voz")));
    assert.ok(features.some((f) => f.includes("Fonte Primária")));
    assert.ok(features.some((f) => f.includes("6 estilos")));
    assert.ok(features.some((f) => f.includes("HTML completo")));

    const offersWrap = software.offers as { offers: Array<{ name: string }> };
    assert.equal(offersWrap.offers.length, 1 + SUBSCRIPTION_PLANS.length);
    assert.ok(offersWrap.offers[0].name.includes(FREE_PLAN.nome));
  });

  test("otimiza primeiro carregamento com dynamic import 3D, Hero SSR visível e fast-path no middleware", () => {
    assert.ok(landingSource.includes('from "next/dynamic"'));
    assert.ok(landingSource.includes("dynamic("));
    assert.ok(landingSource.includes("IntersectionObserver"));
    assert.equal(landingSource.includes("initial={{ opacity: 0"), false);

    const middlewareSource = readFileSync(
      path.join(process.cwd(), "utils", "supabase", "middleware.ts"),
      "utf8"
    );
    assert.ok(middlewareSource.includes("hasSupabaseAuthCookie"));
  });
});
