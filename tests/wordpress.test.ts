import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  applyMinimalWordPressImageCss,
  assertSafeWordPressSiteUrl,
  buildWordPressAuthHeader,
  normalizeWordPressScheduleDate,
  normalizeWordPressSiteInput,
  sanitizeWordPressHtmlContent,
  sanitizeWordPressTerms,
} from "@/lib/wordpress";

describe("WordPress (.org) REST API — Publicação Direta, Agendamento e Automação", () => {
  test("normalizeWordPressSiteInput exige HTTPS, rejeita credenciais na URL e remove /wp-admin ou /wp-json", () => {
    assert.throws(() => normalizeWordPressSiteInput(""), /endereço/i);
    assert.throws(() => normalizeWordPressSiteInput("http://meublog.com"), /HTTPS/i);
    assert.throws(
      () => normalizeWordPressSiteInput("https://user:pass@meublog.com"),
      /utilizador ou senha/i
    );

    assert.equal(
      normalizeWordPressSiteInput("meublog.com.br/"),
      "https://meublog.com.br"
    );
    assert.equal(
      normalizeWordPressSiteInput("https://meublog.com.br/wp-admin/profile.php"),
      "https://meublog.com.br"
    );
    assert.equal(
      normalizeWordPressSiteInput("https://site.com/blog/wp-json/wp/v2"),
      "https://site.com/blog"
    );
  });

  test("assertSafeWordPressSiteUrl bloqueia localhost, loopback, IPs privados e metadata SSRF", async () => {
    const blockedHosts = [
      "https://localhost",
      "https://127.0.0.1",
      "https://192.168.1.10",
      "https://10.0.0.5",
      "https://172.16.0.1",
      "https://169.254.169.254",
      "https://[::1]",
      "https://painel.local",
      "https://intranet.internal",
      "https://metadata.google.internal",
    ];

    for (const url of blockedHosts) {
      await assert.rejects(
        () => assertSafeWordPressSiteUrl(url),
        /não são permitidos/i,
        `Deveria bloquear ${url}`
      );
    }
  });

  test("buildWordPressAuthHeader codifica Basic Auth corretamente", () => {
    const header = buildWordPressAuthHeader(" mulebi-editor ", " abcd efgh 1234 ");
    assert.equal(
      header,
      `Basic ${Buffer.from("mulebi-editor:abcd efgh 1234", "utf8").toString("base64")}`
    );
  });

  test("normalizeWordPressScheduleDate exige data futura válida e devolve ISO", () => {
    assert.throws(() => normalizeWordPressScheduleDate(""), /Informe a data/i);
    assert.throws(
      () => normalizeWordPressScheduleDate("data-invalida"),
      /inválida/i
    );
    assert.throws(
      () => normalizeWordPressScheduleDate(new Date(Date.now() - 60_000).toISOString()),
      /futuro/i
    );

    const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const iso = normalizeWordPressScheduleDate(future.toISOString());
    assert.equal(iso, future.toISOString());
  });

  test("higieniza HTML, termos e aplica CSS minimalista neutro de imagens", () => {
    const dirty =
      '<section><h2>Seção</h2><script>alert(1)</script><p onclick="bad()">Texto</p><img src="https://site.wp/img.png" width="1200" height="800" /></section>';
    const clean = applyMinimalWordPressImageCss(sanitizeWordPressHtmlContent(dirty));
    assert.equal(/<script/i.test(clean), false);
    assert.equal(/onclick=/i.test(clean), false);
    assert.equal(/\swidth="1200"/i.test(clean), false);
    assert.ok(clean.includes("max-height:420px"));
    assert.ok(clean.includes("max-width:100%"));
    assert.ok(clean.includes("object-fit:contain"));

    const terms = sanitizeWordPressTerms([
      " Tutoriais, SEO ",
      "tutoriais seo",
      "WordPress",
      "",
    ]);
    assert.deepEqual(terms, ["Tutoriais SEO", "WordPress"]);
  });

  test("migração SQL protege wordpress_connections com RLS ativado e sem policies públicas", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase", "21_wordpress_connections.sql"),
      "utf8"
    );
    const schemaIdx = readFileSync(
      path.join(process.cwd(), "supabase", "schema.sql"),
      "utf8"
    );

    assert.ok(sql.includes("create table if not exists public.wordpress_connections"));
    assert.ok(sql.includes("app_password_enc text not null"));
    assert.ok(
      sql.includes("alter table public.wordpress_connections enable row level security")
    );
    assert.equal(/create policy/i.test(sql), false);
    assert.ok(schemaIdx.includes("21_wordpress_connections.sql"));
  });

  test("rotas API WordPress validam sessão, origem CSRF, cifragem, mídia e agendamento future", () => {
    const connectSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "wordpress", "connect", "route.ts"),
      "utf8"
    );
    const statusSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "wordpress", "status", "route.ts"),
      "utf8"
    );
    const publishSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "wordpress", "publish", "route.ts"),
      "utf8"
    );
    const wpLibSrc = readFileSync(
      path.join(process.cwd(), "lib", "wordpress.ts"),
      "utf8"
    );

    assert.ok(connectSrc.includes("isSameOriginRequest"));
    assert.ok(connectSrc.includes("supabase.auth.getUser()"));
    assert.ok(connectSrc.includes("verifyWordPressConnection"));
    assert.ok(connectSrc.includes("encrypt(appPassword.trim())"));
    assert.ok(connectSrc.includes('from("wordpress_connections")'));

    assert.ok(statusSrc.includes("supabase.auth.getUser()"));
    assert.ok(statusSrc.includes("isSameOriginRequest"));
    assert.ok(statusSrc.includes("decrypt(row.app_password_enc)"));
    assert.equal(statusSrc.includes("app_password_enc:"), false);

    assert.ok(publishSrc.includes("supabase.auth.getUser()"));
    assert.ok(publishSrc.includes("isSameOriginRequest"));
    assert.ok(publishSrc.includes("decrypt(conn.app_password_enc)"));
    assert.ok(publishSrc.includes("uploadWordPressImagesInHtml"));
    assert.ok(publishSrc.includes("resolveWordPressTaxonomyIds"));
    assert.ok(publishSrc.includes("normalizeWordPressScheduleDate"));
    assert.ok(publishSrc.includes("publishPostToWordPress"));

    assert.ok(wpLibSrc.includes("/wp-json/wp/v2/users/me"));
    assert.ok(wpLibSrc.includes("/wp-json/wp/v2/media"));
    assert.ok(wpLibSrc.includes("/wp-json/wp/v2/posts"));
    assert.ok(wpLibSrc.includes("featured_media"));
  });

  test("Estúdio integra botão Publicar no WordPress, modal com Testar conexão, Agendar e publicação automática", () => {
    const workspaceSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleWorkspace.tsx"),
      "utf8"
    );
    const modalSrc = readFileSync(
      path.join(process.cwd(), "components", "WordPressPublishModal.tsx"),
      "utf8"
    );
    const librarySrc = readFileSync(
      path.join(process.cwd(), "components", "LibraryViews.tsx"),
      "utf8"
    );
    const studioSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );

    assert.ok(workspaceSrc.includes("Publicar no WordPress"));
    assert.ok(workspaceSrc.includes("onPublicarWordPress"));
    assert.ok(modalSrc.includes("Testar conexão"));
    assert.ok(modalSrc.includes("Agendar"));
    assert.ok(modalSrc.includes("datetime-local"));
    assert.ok(
      modalSrc.includes("Publicar automaticamente no WordPress ao gerar artigos")
    );
    assert.ok(
      librarySrc.includes("Publicação Direta e Agendamento no WordPress (.org)")
    );
    assert.ok(librarySrc.includes("onPublicarWordPress"));
    assert.ok(studioSrc.includes("/api/wordpress/connect"));
    assert.ok(studioSrc.includes("/api/wordpress/status"));
    assert.ok(studioSrc.includes("/api/wordpress/publish"));
    assert.ok(studioSrc.includes("WordPressPublishModal"));
    assert.ok(studioSrc.includes("runtimeWp.autoPublish"));
  });
});
