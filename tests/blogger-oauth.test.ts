import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { decrypt, encrypt } from "@/lib/crypto";

import {
  applyMinimalBloggerImageCss,
  isValidBloggerBlogId,
  normalizeBloggerImagesInHtml,
  sanitizeBloggerHtmlContent,
  sanitizeBloggerLabels,
} from "@/lib/blogger";

describe("Google Blogger OAuth e Publicação Automática", () => {
  test("encrypt/decrypt AES-256-GCM cifra e decifra tokens corretamente com IV aleatório", () => {
    const prev = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    try {
      const secretToken = "1//0gFakeRefreshTokenForUnitTestingOnly";
      const enc1 = encrypt(secretToken);
      const enc2 = encrypt(secretToken);

      assert.notEqual(enc1, secretToken);
      assert.notEqual(enc1, enc2);
      assert.equal(decrypt(enc1), secretToken);
      assert.equal(decrypt(enc2), secretToken);

      // Rejeita ciphertext adulterado
      const tampered = Buffer.from(enc1, "base64");
      tampered[tampered.length - 1] ^= 0xff;
      assert.throws(() => decrypt(tampered.toString("base64")));

      // Também aceita 32 bytes em hex (64 caracteres) com aspas acidentais
      process.env.TOKEN_ENCRYPTION_KEY = `"${randomBytes(32).toString("hex")}"`;
      assert.equal(decrypt(encrypt(secretToken)), secretToken);
    } finally {
      if (prev === undefined) {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.TOKEN_ENCRYPTION_KEY = prev;
      }
    }
  });

  test("rejeita TOKEN_ENCRYPTION_KEY ausente ou com tamanho inválido", () => {
    const prev = process.env.TOKEN_ENCRYPTION_KEY;
    try {
      delete process.env.TOKEN_ENCRYPTION_KEY;
      assert.throws(() => encrypt("abc"), /TOKEN_ENCRYPTION_KEY/);

      process.env.TOKEN_ENCRYPTION_KEY = Buffer.from("short").toString("base64");
      assert.throws(() => encrypt("abc"), /32 bytes/);
    } finally {
      if (prev === undefined) {
        delete process.env.TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.TOKEN_ENCRYPTION_KEY = prev;
      }
    }
  });

  test("migração SQL protege blogger_connections com RLS ativado e sem policies públicas", () => {
    const sql = readFileSync(
      path.join(process.cwd(), "supabase", "20_blogger_connections.sql"),
      "utf8"
    );
    assert.ok(sql.includes("create table if not exists public.blogger_connections"));
    assert.ok(sql.includes("refresh_token_enc text not null"));
    assert.ok(sql.includes("alter table public.blogger_connections enable row level security"));
    assert.equal(/create policy/i.test(sql), false);
  });

  test("rotas connect, callback, status e publish validam sessão, CSRF/origem e não expõem tokens", () => {
    const connectSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "connect", "route.ts"),
      "utf8"
    );
    const callbackSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "callback", "route.ts"),
      "utf8"
    );
    const statusSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "status", "route.ts"),
      "utf8"
    );
    const publishSrc = readFileSync(
      path.join(process.cwd(), "app", "api", "blogger", "publish", "route.ts"),
      "utf8"
    );
    const envExample = readFileSync(
      path.join(process.cwd(), ".env.example"),
      "utf8"
    );

    assert.ok(connectSrc.includes("@/utils/supabase/server"));
    assert.ok(connectSrc.includes("supabase.auth.getUser()"));
    assert.ok(connectSrc.includes("https://www.googleapis.com/auth/blogger"));
    assert.ok(connectSrc.includes('access_type: "offline"'));
    assert.ok(connectSrc.includes("blogger_state"));
    assert.ok(connectSrc.includes('sameSite: "lax"'));

    assert.ok(callbackSrc.includes("@/utils/supabase/server"));
    assert.ok(callbackSrc.includes("timingSafeEqual"));
    assert.ok(callbackSrc.includes("supabase.auth.getUser()"));
    assert.ok(callbackSrc.includes("encrypt(tok.refresh_token)"));
    assert.ok(callbackSrc.includes('from("blogger_connections")'));
    assert.ok(callbackSrc.includes("token_redirect_uri_mismatch"));

    assert.ok(statusSrc.includes("supabase.auth.getUser()"));
    assert.ok(statusSrc.includes("isSameOriginRequest"));
    assert.ok(statusSrc.includes("decrypt(row.refresh_token_enc)"));
    assert.equal(statusSrc.includes("refresh_token_enc:"), false);

    assert.ok(publishSrc.includes("supabase.auth.getUser()"));
    assert.ok(publishSrc.includes("isSameOriginRequest"));
    assert.ok(publishSrc.includes("decrypt(conn.refresh_token_enc)"));
    assert.ok(publishSrc.includes("sanitizeBloggerHtmlContent"));
    assert.ok(publishSrc.includes("normalizeBloggerImagesInHtml"));
    assert.ok(publishSrc.includes("publishPostToBlogger"));

    assert.ok(envExample.includes("TOKEN_ENCRYPTION_KEY="));
    assert.ok(envExample.includes("GOOGLE_CLIENT_ID="));
    assert.ok(envExample.includes("GOOGLE_CLIENT_SECRET="));
    assert.ok(envExample.includes("BLOGGER_REDIRECT_URI="));
  });

  test("lib/blogger valida blogId, higieniza labels/HTML e converte URLs assinadas de imagem para públicas", async () => {
    assert.equal(isValidBloggerBlogId("1234567890123456789"), true);
    assert.equal(isValidBloggerBlogId("../other"), false);
    assert.equal(isValidBloggerBlogId(""), false);

    const labels = sanitizeBloggerLabels([
      " IA, Produtividade ",
      "ia produtividade",
      "Blogger",
      "",
    ]);
    assert.deepEqual(labels, ["IA Produtividade", "Blogger"]);

    const dirtyHtml =
      '<section><h2>Título</h2><script>alert(1)</script><p onclick="evil()">Texto</p><a href="javascript:alert(2)">Link</a></section>';
    const cleanHtml = sanitizeBloggerHtmlContent(dirtyHtml);
    assert.equal(/<script/i.test(cleanHtml), false);
    assert.equal(/onclick=/i.test(cleanHtml), false);
    assert.equal(/javascript:/i.test(cleanHtml), false);
    assert.ok(cleanHtml.includes("<section><h2>Título</h2>"));

    const signedHtml =
      '<section><img src="https://demo.supabase.co/storage/v1/object/sign/article-images/user1/art1/sec-0.png?token=abc123"></section>';
    const normalized = await normalizeBloggerImagesInHtml(
      signedHtml,
      "user1",
      "art1"
    );
    assert.ok(
      normalized.includes(
        "https://demo.supabase.co/storage/v1/object/public/article-images/user1/art1/sec-0.png"
      )
    );
    assert.equal(normalized.includes("?token=abc123"), false);
  });

  test("interface do Estúdio integra botão Publicar no Blogger, modal, biblioteca e modo automático", () => {
    const workspaceSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleWorkspace.tsx"),
      "utf8"
    );
    const modalSrc = readFileSync(
      path.join(process.cwd(), "components", "BloggerPublishModal.tsx"),
      "utf8"
    );
    const studioSrc = readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );
    const librarySrc = readFileSync(
      path.join(process.cwd(), "components", "LibraryViews.tsx"),
      "utf8"
    );

    assert.ok(workspaceSrc.includes("Publicar no Blogger"));
    assert.ok(workspaceSrc.includes("onPublicarBlogger"));
    assert.ok(modalSrc.includes("/api/blogger/connect"));
    assert.ok(modalSrc.includes("Publicar automaticamente ao gerar novos artigos"));
    assert.ok(librarySrc.includes("Publicação Automática no Google Blogger"));
    assert.ok(librarySrc.includes("onPublicarBlogger"));
    assert.ok(studioSrc.includes("/api/blogger/publish"));
    assert.ok(studioSrc.includes("/api/blogger/status"));
    assert.ok(studioSrc.includes("buildArtigoBloggerHtml"));
    assert.ok(studioSrc.includes("runtimeBlogger.autoPublish"));
  });

  test("CSS minimalista para Blogger limita imagens grandes sem interferir no tema do blog", async () => {
    const sized = applyMinimalBloggerImageCss(
      '<section><img src="https://cdn.site/foto.png" alt="Capa" width="1024" height="1024" style="width:100%" /></section>'
    );
    assert.ok(sized.includes("max-width:100%"));
    assert.ok(sized.includes("max-height:420px"));
    assert.ok(sized.includes("width:auto;height:auto"));
    assert.ok(sized.includes("object-fit:contain"));
    assert.equal(/\swidth="1024"/i.test(sized), false);
    assert.equal(/\sheight="1024"/i.test(sized), false);
    assert.equal(/<style/i.test(sized), false);

    const { buildArtigoBloggerHtml } = await import("@/components/ArticleStudioApp");
    const html = buildArtigoBloggerHtml(
      "Resumo inicial",
      [
        {
          titulo: "Primeira secção",
          objetivo: "Explicar",
          texto: "Parágrafo de exemplo.",
          img: "https://cdn.site/sec-1.png",
        },
      ],
      [
        {
          titulo: "Outro post do blog",
          url: "https://meublog.site/outro-post",
          tipo: "leia_tambem",
        },
      ]
    );

    assert.ok(html.includes("max-height:420px"));
    assert.ok(html.includes("border-left:3px solid currentColor"));
    assert.equal(html.includes("color:#475569"), false);
    assert.equal(html.includes("background:#f0f9ff"), false);
    assert.equal(html.includes("<style"), false);
  });

  test("páginas públicas atendem links de Branding e verificação OAuth do Google", () => {
    const privacySrc = readFileSync(
      path.join(process.cwd(), "app", "privacidade", "page.tsx"),
      "utf8"
    );
    const termsSrc = readFileSync(
      path.join(process.cwd(), "app", "termos-de-uso", "page.tsx"),
      "utf8"
    );
    const landingSrc = readFileSync(
      path.join(process.cwd(), "components", "LandingPage.tsx"),
      "utf8"
    );
    const sitemapSrc = readFileSync(
      path.join(process.cwd(), "app", "sitemap.ts"),
      "utf8"
    );

    assert.ok(landingSrc.includes('href="/privacidade"'));
    assert.ok(landingSrc.includes('href="/termos-de-uso"'));
    assert.ok(landingSrc.includes("Google Blogger"));

    assert.ok(sitemapSrc.includes("/privacidade"));
    assert.ok(sitemapSrc.includes("/termos-de-uso"));

    assert.ok(privacySrc.includes("https://www.googleapis.com/auth/blogger"));
    assert.ok(privacySrc.includes("Google API Services User Data Policy"));
    assert.ok(privacySrc.includes("Limited Use"));
    assert.ok(privacySrc.includes("https://myaccount.google.com/permissions"));
    assert.ok(privacySrc.includes("contato@artificializar.site"));

    assert.ok(termsSrc.includes("https://www.googleapis.com/auth/blogger"));
    assert.ok(termsSrc.includes("Google Blogger"));
    assert.ok(termsSrc.includes("contato@artificializar.site"));
  });
});
