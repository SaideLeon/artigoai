import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  DEFAULT_STYLE_SHOWCASE_PROMPTS,
  isStyleShowcaseMissingTableError,
  sanitizeImageUrl,
  sanitizeScenePrompt,
} from "@/lib/style-showcase";
import { ESTILOS_IMAGEM } from "@/lib/types";

describe("Vitrine dos 6 Estilos Visuais (Admin + Banco + Landing Page)", () => {
  test("possui prompt padrão curado para todos os 6 estilos e sanitiza prompts e URLs", () => {
    assert.equal(ESTILOS_IMAGEM.length, 6);
    for (const style of ESTILOS_IMAGEM) {
      const fallback = DEFAULT_STYLE_SHOWCASE_PROMPTS[style.id];
      assert.ok(fallback && fallback.length >= 30);
      assert.equal(sanitizeScenePrompt(style.id, ""), fallback);
      assert.equal(
        sanitizeScenePrompt(style.id, "  Minimal workspace scene\nwith soft light  "),
        "Minimal workspace scene with soft light"
      );
    }

    assert.equal(
      sanitizeImageUrl("https://cdn.example.com/article-images/style-showcase/editorial.png"),
      "https://cdn.example.com/article-images/style-showcase/editorial.png"
    );
    assert.equal(
      sanitizeImageUrl("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="),
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="
    );
    assert.equal(sanitizeImageUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeImageUrl("data:text/html;base64,PHNjcmlwdD4="), null);

    assert.equal(
      isStyleShowcaseMissingTableError(
        'relation "public.style_showcase_images" does not exist'
      ),
      true
    );
  });

  test("migração SQL 22_style_showcase_images.sql cria tabela com os 6 estilos e leitura pública RLS", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase/22_style_showcase_images.sql"),
      "utf8"
    );
    assert.ok(sql.includes("create table if not exists public.style_showcase_images"));
    assert.ok(sql.includes("enable row level security"));
    assert.ok(sql.includes("for select"));
    for (const style of ESTILOS_IMAGEM) {
      assert.ok(sql.includes(`'${style.id}'`));
    }
  });

  test("rotas de API protegem geração/remoção no admin e expõem leitura pública para a landing", () => {
    const adminRoute = readFileSync(
      path.join(process.cwd(), "app/api/admin/style-showcase/route.ts"),
      "utf8"
    );
    const publicRoute = readFileSync(
      path.join(process.cwd(), "app/api/style-showcase/route.ts"),
      "utf8"
    );

    assert.ok(adminRoute.includes("requireSupremeAdmin"));
    assert.ok(adminRoute.includes("isValidEstiloImagemId"));
    assert.ok(adminRoute.includes("generateNvidiaImage"));
    assert.ok(adminRoute.includes("persistStyleShowcaseImage"));
    assert.ok(adminRoute.includes("removeStyleShowcaseImage"));

    assert.ok(publicRoute.includes("listStyleShowcaseImages"));
    assert.ok(!publicRoute.includes("POST"));
  });

  test("LandingPage busca /api/style-showcase e exibe imagens dos 6 estilos na secção #estilos", () => {
    const landing = readFileSync(
      path.join(process.cwd(), "components/LandingPage.tsx"),
      "utf8"
    );
    assert.ok(landing.includes('id="estilos"'));
    assert.ok(landing.includes('"/api/style-showcase"'));
    assert.ok(landing.includes("styleShowcaseUrls[estilo.id]"));
    assert.ok(landing.includes('referrerPolicy="no-referrer"'));
    assert.equal(/\bnew Date\s*\(/.test(landing), false);
    assert.equal(/\bDate\.now\s*\(/.test(landing), false);
  });
});
