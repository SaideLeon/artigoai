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
import { parseApiJsonResponse } from "@/lib/http-json";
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
    assert.ok(adminRoute.includes("generateImageWithProvider"));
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

  test("parseApiJsonResponse trata HTML 504/502/500 sem lançar SyntaxError Unexpected token '<'", async () => {
    const html504 = new Response("<!DOCTYPE html><html><body>504 Gateway Timeout</body></html>", {
      status: 504,
      headers: { "Content-Type": "text/html" },
    });
    const parsed504 = await parseApiJsonResponse(html504);
    assert.equal(parsed504.ok, false);
    assert.equal(parsed504.status, 504);
    assert.equal(parsed504.isNonJson, true);
    assert.match(parsed504.errorMessage, /tempo limite \(504\)/i);

    const jsonErr = new Response(
      JSON.stringify({ erro: "Limite atingido", code: "QUOTA_EXCEEDED" }),
      { status: 429, headers: { "Content-Type": "application/json" } }
    );
    const parsedErr = await parseApiJsonResponse(jsonErr);
    assert.equal(parsedErr.ok, false);
    assert.equal(parsedErr.status, 429);
    assert.equal(parsedErr.code, "QUOTA_EXCEEDED");
    assert.equal(parsedErr.errorMessage, "Limite atingido");
  });

  test("rotas pesadas declaram maxDuration = 60, clientes usam parseApiJsonResponse e NVIDIA usa timeout", () => {
    const routePaths = [
      "app/api/admin/style-showcase/route.ts",
      "app/api/image/route.ts",
      "app/api/research/route.ts",
      "app/api/outline/route.ts",
      "app/api/section/route.ts",
      "app/api/suggest/route.ts",
      "app/api/transcribe/route.ts",
      "app/api/narrate-organize/route.ts",
      "app/api/sitemap-topics/route.ts",
      "app/api/blogger/publish/route.ts",
      "app/api/wordpress/publish/route.ts",
    ];
    for (const rel of routePaths) {
      const src = readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.ok(
        /export\s+const\s+maxDuration\s*=\s*60/.test(src),
        `Falta export const maxDuration = 60 em ${rel}`
      );
    }

    const imgGenSrc = readFileSync(
      path.join(process.cwd(), "lib/image-generation.ts"),
      "utf8"
    );
    assert.ok(imgGenSrc.includes("AbortSignal.timeout("));

    const studioSrc = readFileSync(
      path.join(process.cwd(), "components/ArticleStudioApp.tsx"),
      "utf8"
    );
    const adminShowcaseSrc = readFileSync(
      path.join(process.cwd(), "components/AdminStyleShowcaseWorkspace.tsx"),
      "utf8"
    );
    assert.ok(studioSrc.includes("parseApiJsonResponse"));
    assert.equal(/\.\s*json\s*\(/.test(studioSrc), false);
    assert.ok(adminShowcaseSrc.includes("parseApiJsonResponse"));
    assert.equal(/\.\s*json\s*\(/.test(adminShowcaseSrc), false);
  });
});
