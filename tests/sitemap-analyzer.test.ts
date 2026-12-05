import assert from "node:assert/strict";
import { describe, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import {
  extractSlugTopicFromUrl,
  isSameSiteDomain,
  isTopicDuplicate,
  normalizeBlogSiteAndSitemapInput,
  normalizeTopicKey,
  parseSitemapXml,
  pickRelatedSitemapLinks,
  selectDiverseSitemapSample,
  splitReferenceAndLeiaTambemFontes,
} from "@/lib/sitemap-analyzer";
import {
  buildContextualLinkCandidates,
  extractInlineLinkUrls,
  filterOwnBlogLinks,
  isUrlFromBlogOrigin,
  parseInlineMarkdownLinks,
  renderParagraphWithLinksToHtml,
  stripMarkdownLinks,
} from "@/lib/sitemap-links";

describe("Sitemap Analyzer & Multi-Sitemap (Blogger)", () => {
  test("normalizes direct sitemap URL and bare blog domain into ordered candidates", () => {
    const direct = normalizeBlogSiteAndSitemapInput(
      "https://www.maeemflor.site/sitemap.xml"
    );
    assert.equal(direct.siteOrigin, "https://www.maeemflor.site");
    assert.equal(direct.explicitSitemapProvided, true);
    assert.equal(
      direct.candidateSitemapUrls[0],
      "https://www.maeemflor.site/sitemap.xml"
    );

    const bare = normalizeBlogSiteAndSitemapInput("maeemflor.site");
    assert.equal(bare.siteOrigin, "https://maeemflor.site");
    assert.equal(bare.explicitSitemapProvided, false);
    assert.ok(
      bare.candidateSitemapUrls.includes("https://maeemflor.site/sitemap.xml")
    );
    assert.ok(
      bare.candidateSitemapUrls.includes(
        "https://maeemflor.site/sitemap_index.xml"
      )
    );
  });

  test("parses Blogger sitemapindex with multiple paginated sitemaps and decodes XML entities", () => {
    const bloggerIndexXml = `<?xml version="1.0" encoding="UTF-8"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap>
          <loc>https://www.maeemflor.site/sitemap.xml?page=1</loc>
        </sitemap>
        <sitemap>
          <loc>https://www.maeemflor.site/sitemap.xml?page=2&amp;orderby=updated</loc>
        </sitemap>
        <sitemap>
          <loc>https://evil-external.example.com/sitemap.xml</loc>
        </sitemap>
      </sitemapindex>`;

    const parsed = parseSitemapXml(
      bloggerIndexXml,
      "https://www.maeemflor.site/sitemap.xml"
    );
    assert.equal(parsed.kind, "sitemapindex");
    assert.deepEqual(parsed.childSitemaps, [
      "https://www.maeemflor.site/sitemap.xml?page=1",
      "https://www.maeemflor.site/sitemap.xml?page=2&orderby=updated",
      "https://evil-external.example.com/sitemap.xml",
    ]);

    assert.equal(
      isSameSiteDomain(
        "https://www.maeemflor.site/sitemap.xml?page=1",
        "www.maeemflor.site"
      ),
      true
    );
    assert.equal(
      isSameSiteDomain(
        "https://maeemflor.site/sitemap.xml",
        "www.maeemflor.site"
      ),
      true
    );
    assert.equal(
      isSameSiteDomain(
        "https://evil-external.example.com/sitemap.xml",
        "www.maeemflor.site"
      ),
      false
    );
  });

  test("parses urlset posts, extracts clean topic hints, and filters non-editorial URLs", () => {
    const urlsetXml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url>
          <loc>https://www.maeemflor.site/2025/02/cuidados-pos-parto-natural.html</loc>
          <lastmod>2025-02-18T10:00:00Z</lastmod>
        </url>
        <url>
          <loc>https://www.maeemflor.site/2025/01/enxoval-bebe-minimalista.html</loc>
          <lastmod>2025-01-12T08:30:00Z</lastmod>
        </url>
        <url>
          <loc>https://www.maeemflor.site/p/politica-de-privacidade.html</loc>
        </url>
        <url>
          <loc>https://www.maeemflor.site/search/label/maternidade</loc>
        </url>
      </urlset>`;

    const parsed = parseSitemapXml(
      urlsetXml,
      "https://www.maeemflor.site/sitemap.xml?page=1"
    );
    assert.equal(parsed.kind, "urlset");
    assert.equal(parsed.urls.length, 2);
    assert.equal(parsed.urls[0].titleHint, "Cuidados pos parto natural");
    assert.equal(parsed.urls[1].titleHint, "Enxoval bebe minimalista");
    assert.equal(
      extractSlugTopicFromUrl(
        "https://www.maeemflor.site/2024/11/alimentacao-saudavel-na-gestacao.html"
      ),
      "Alimentacao saudavel na gestacao"
    );
  });

  test("parses Atom feed fallback for Blogger sites", () => {
    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title type="text">Como montar rotina de sono do bebê</title>
          <updated>2025-03-01T12:00:00Z</updated>
          <link rel="alternate" type="text/html" href="https://www.maeemflor.site/2025/03/rotina-sono-bebe.html" />
        </entry>
      </feed>`;

    const parsed = parseSitemapXml(
      atomXml,
      "https://www.maeemflor.site/atom.xml"
    );
    assert.equal(parsed.kind, "feed");
    assert.equal(parsed.urls.length, 1);
    assert.equal(parsed.urls[0].titleHint, "Como montar rotina de sono do bebê");
  });

  test("deduplicates exact and near-identical topics across history", () => {
    const history = [
      "Cuidados essenciais no pós-parto natural",
      "Enxoval do bebê minimalista e econômico",
    ];

    assert.equal(normalizeTopicKey("Cuidados Pós-Parto!"), "cuidados pos parto");
    assert.equal(
      isTopicDuplicate("Cuidados essenciais no pos parto natural", history),
      true
    );
    assert.equal(
      isTopicDuplicate(
        "Guia de enxoval do bebê minimalista e super econômico",
        history
      ),
      true
    );
    assert.equal(
      isTopicDuplicate(
        "Exercícios respiratórios seguros para gestantes no terceiro trimestre",
        history
      ),
      false
    );
  });

  test("samples diverse sitemap entries when archive exceeds prompt cap", () => {
    const entries = Array.from({ length: 200 }, (_, i) => ({
      url: `https://www.maeemflor.site/2025/01/post-${i}.html`,
      titleHint: `Post ${i}`,
    }));
    const sample = selectDiverseSitemapSample(entries, 60);
    assert.equal(sample.length, 60);
    assert.equal(sample[0].titleHint, "Post 0");
  });

  test("selects relevant Leia também links from stored sitemap pool without repeating current topic", () => {
    const entries = [
      {
        url: "https://www.maeemflor.site/2025/02/cuidados-pos-parto-natural.html",
        titleHint: "Cuidados pós-parto natural",
      },
      {
        url: "https://www.maeemflor.site/2025/01/amamentacao-primeiros-dias.html",
        titleHint: "Amamentação nos primeiros dias",
      },
      {
        url: "https://www.maeemflor.site/2024/12/rotina-de-sono-do-recem-nascido.html",
        titleHint: "Rotina de sono do recém-nascido",
      },
      {
        url: "https://www.maeemflor.site/2024/10/decoracao-quarto-montessori.html",
        titleHint: "Decoração de quarto Montessori",
      },
      {
        url: "https://www.maeemflor.site/2024/09/alimentacao-puerperio-saudavel.html",
        titleHint: "Alimentação saudável no puerpério",
      },
    ];

    const picked = pickRelatedSitemapLinks({
      entries,
      tema: "Cuidados pós-parto natural",
      palavrasChave: ["puerpério", "amamentação", "sono"],
      count: 3,
    });

    assert.equal(picked.length, 3);
    assert.ok(
      !picked.some((p) => p.titleHint === "Cuidados pós-parto natural")
    );
    assert.ok(
      picked.some((p) => p.url.includes("amamentacao-primeiros-dias")) ||
        picked.some((p) => p.url.includes("alimentacao-puerperio-saudavel"))
    );
  });

  test("splits Leia também own-blog links, renders inline contextual links discreetly, and omits bottom Fontes consultadas list", () => {
    const mixed = [
      {
        titulo: "Guia do próprio blog",
        url: "https://www.maeemflor.site/2025/01/guia-blog.html",
        tipo: "leia_tambem" as const,
      },
      {
        titulo: "Artigo científico externo",
        url: "https://pubmed.ncbi.nlm.nih.gov/12345",
        tipo: "secundaria" as const,
      },
    ];

    const { leiaTambem, referencias } = splitReferenceAndLeiaTambemFontes(mixed);
    assert.equal(leiaTambem.length, 1);
    assert.equal(referencias.length, 1);

    // Own-blog domain filtering strictly allows only same-blog URLs for Leia também
    const onlyOwnBlog = filterOwnBlogLinks(
      [
        { url: "https://www.maeemflor.site/post-1.html", titulo: "Post 1" },
        { url: "https://maeemflor.site/post-2.html", titulo: "Post 2" },
        { url: "https://terceiros.com/outro-artigo", titulo: "Externo" },
        { url: "javascript:alert(1)", titulo: "XSS" },
      ],
      "https://www.maeemflor.site"
    );
    assert.equal(onlyOwnBlog.length, 2);
    assert.equal(
      isUrlFromBlogOrigin("https://terceiros.com/x", "https://www.maeemflor.site"),
      false
    );

    // Inline contextual links parse safely, block unsafe schemes, and render minimalist underlined links
    const paragraph =
      "Ao planejar [a rotina de sono do recém-nascido](https://www.maeemflor.site/sono) evite [texto suspeito](javascript:alert(1)).";
    const parsed = parseInlineMarkdownLinks(paragraph);
    assert.equal(parsed.some((s) => s.type === "link" && s.url === "https://www.maeemflor.site/sono"), true);
    assert.equal(parsed.some((s) => s.type === "link" && s.url.startsWith("javascript:")), false);
    assert.equal(
      stripMarkdownLinks(paragraph),
      "Ao planejar a rotina de sono do recém-nascido evite texto suspeito."
    );
    assert.deepEqual(extractInlineLinkUrls(paragraph), [
      "https://www.maeemflor.site/sono",
    ]);

    const escape = (s: string) =>
      s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const renderedHtml = renderParagraphWithLinksToHtml(paragraph, escape);
    assert.ok(renderedHtml.includes('href="https://www.maeemflor.site/sono"'));
    assert.ok(!renderedHtml.includes("javascript:alert"));

    // Contextual candidates deduplicate URLs already linked in prior sections
    const candidates = buildContextualLinkCandidates({
      ownBlogLinks: [
        { url: "https://www.maeemflor.site/sono", titleHint: "Rotina de sono" },
        { url: "https://www.maeemflor.site/enxoval", titleHint: "Enxoval" },
      ],
      referenceFontes: [
        { url: "https://pubmed.ncbi.nlm.nih.gov/12345", titulo: "Estudo" },
      ],
      usedUrls: ["https://www.maeemflor.site/sono"],
    });
    assert.equal(candidates.length, 2);
    assert.ok(!candidates.some((c) => c.url.endsWith("/sono")));

    // Export HTML and ArticleWorkspace must omit bottom Fontes consultadas / primary-secondary lists
    const studioSource = fs.readFileSync(
      path.join(process.cwd(), "components", "ArticleStudioApp.tsx"),
      "utf8"
    );
    const workspaceSource = fs.readFileSync(
      path.join(process.cwd(), "components", "ArticleWorkspace.tsx"),
      "utf8"
    );

    assert.ok(studioSource.includes("${corpo}${leiaTambemHtml}</body>"));
    assert.ok(!studioSource.includes("fontesHtml"));
    assert.ok(!workspaceSource.includes("## Fontes consultadas"));
    assert.ok(workspaceSource.includes("## Leia também"));
    assert.ok(workspaceSource.includes('aria-label="Leia também"'));
  });

  test("UI components ask for blog link across flows, mark Recomendado, and omit technical sitemap wording", () => {
    const configForm = fs.readFileSync(
      path.join(process.cwd(), "components", "ArticleConfigForm.tsx"),
      "utf8"
    );
    const modalSource = fs.readFileSync(
      path.join(process.cwd(), "components", "SitemapIdeasModal.tsx"),
      "utf8"
    );
    const voiceSource = fs.readFileSync(
      path.join(process.cwd(), "components", "VoiceNarrationModal.tsx"),
      "utf8"
    );

    assert.ok(configForm.includes("Recomendado"));
    assert.ok(configForm.includes("Link do seu blog"));
    assert.ok(voiceSource.includes("Link do seu blog"));
    assert.ok(modalSource.includes("Adicione o link do seu site aqui"));

    // Ensure no user-facing technical sitemap wording appears in UI labels/copy
    assert.doesNotMatch(configForm, /\/sitemap\.xml|pelo Sitemap|Analise.*sitemap/i);
    assert.doesNotMatch(modalSource, /Analisando Sitemap|pelo sitemap|arquivo\(s\) de sitemap|Erro ao processar sitemap/i);
    assert.doesNotMatch(voiceSource, /sitemap/i);
  });
});

describe("Sitemap Topic History SQL & API Security", () => {
  test("SQL migration defines blog_topic_suggestions with owner RLS and deduplication index", () => {
    const sqlPath = path.join(
      process.cwd(),
      "supabase",
      "19_sitemap_topic_history.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    assert.ok(sql.includes("create table if not exists public.blog_topic_suggestions"));
    assert.ok(sql.includes("blog_topic_suggestions_user_site_norm_uidx"));
    assert.ok(sql.includes("enable row level security"));
    assert.ok(sql.includes("auth.uid() = user_id"));
    assert.ok(sql.includes("create or replace function public.set_updated_at()"));
  });

  test("API route enforces quota, SSRF guard via discoverBlogSitemapData, returns siteLinksPool, and preserves tipo in supabase-service", () => {
    const routePath = path.join(
      process.cwd(),
      "app",
      "api",
      "sitemap-topics",
      "route.ts"
    );
    const source = fs.readFileSync(routePath, "utf8");
    assert.ok(source.includes("enforceGenerationQuota"));
    assert.ok(source.includes("discoverBlogSitemapData"));
    assert.ok(source.includes("isTopicDuplicate"));
    assert.ok(source.includes("blog_topic_suggestions"));
    assert.ok(source.includes("getAuthenticatedServerContext"));
    assert.ok(source.includes("siteLinksPool"));

    const supaService = fs.readFileSync(
      path.join(process.cwd(), "lib", "supabase-service.ts"),
      "utf8"
    );
    assert.ok(supaService.includes('"leia_tambem"'));
  });
});
