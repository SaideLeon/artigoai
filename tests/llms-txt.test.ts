import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { LANDING_FAQS, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/seo";

describe("posicionamento público do Ohona", () => {
  const llmsPath = path.join(process.cwd(), "public", "llms.txt");
  const content = readFileSync(llmsPath, "utf8");

  test("marca e metadados estão centrados em vídeo", () => {
    assert.equal(SITE_NAME, "Ohona");
    assert.match(SITE_TITLE, /Ohona.*Vídeos/i);
    assert.match(SITE_DESCRIPTION, /vídeo/i);
    assert.match(content, /^# Ohona/m);
    assert.doesNotMatch(content, /Mulebi|Mulébi|Artigen/);
  });

  test("documentação explica o fluxo de vídeo em blocos e a retoma", () => {
    assert.match(content, /blocos temporais/i);
    assert.match(content, /retomar/i);
    assert.match(content, /legendas sincronizadas/i);
    assert.match(content, /projetos.*nuvem/i);
  });

  test("artigos aparecem apenas como funcionalidade complementar", () => {
    assert.match(content, /funcionalidade complementar/i);
    assert.ok(!LANDING_FAQS.some((faq) => /Mulebi|artigo no Mulebi/i.test(faq.q)));
  });

  test("FAQs principais da landing page são de vídeo", () => {
    assert.ok(LANDING_FAQS.length >= 5);
    assert.ok(LANDING_FAQS.slice(0, 5).every((faq) =>
      /vídeo|vídeo|visual|narração|progresso|IA|áudio/i.test(faq.q + " " + faq.a)
    ));
  });
});
