import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildChunkPrompt } from "../lib/hybrid/chunked-plan";
import {
  DEFAULT_BIBLICAL_ART_DIRECTION,
  CONTEXTUAL_IMAGE_DIRECTION_RULES,
  isQuoteNarration,
  normalizeHybridScenes,
  type HybridPlanScene,
} from "../lib/hybrid/plan-rules";

function makeScene(
  id: string,
  startTime: number,
  endTime: number,
  engine: "kinetic" | "image",
  narration: string
): HybridPlanScene {
  return {
    id,
    startTime,
    endTime,
    engine,
    narration,
    visualGoal: `Objetivo visual para ${id}`,
    kineticText: engine === "kinetic" ? "TEXTO" : "",
    imagePrompt: engine === "image" ? `Cena cinematográfica 9:16 para ${id}` : "",
    transition: "cut",
    reason: "Justificativa",
  };
}

describe("Regras de direção do Hybrid Video Engine", () => {
  test("inclui regras explícitas de fidelidade humana e histórica", () => {
    assert.match(CONTEXTUAL_IMAGE_DIRECTION_RULES, /se a narração mencionar uma criança, mostra uma criança/i);
    assert.match(CONTEXTUAL_IMAGE_DIRECTION_RULES, /antes de Cristo/i);
    assert.match(CONTEXTUAL_IMAGE_DIRECTION_RULES, /não substituas pessoas mencionadas por plantas/i);
    assert.match(CONTEXTUAL_IMAGE_DIRECTION_RULES, /objeto ou elemento material/i);
    assert.match(CONTEXTUAL_IMAGE_DIRECTION_RULES, /pelo menos uma pessoa visível/i);
  });
  test("define ilustração bíblica histórica como identidade visual global", () => {
    assert.match(DEFAULT_BIBLICAL_ART_DIRECTION, /pinturas clássicas a óleo/i);
    assert.match(DEFAULT_BIBLICAL_ART_DIRECTION, /gravuras antigas/i);
    assert.match(DEFAULT_BIBLICAL_ART_DIRECTION, /nunca fotografia moderna/i);
    assert.match(DEFAULT_BIBLICAL_ART_DIRECTION, /vestuário.*coerentes com o período/i);
    assert.match(DEFAULT_BIBLICAL_ART_DIRECTION, /nunca representar o objeto sozinho/i);
  });

  test("aplica a identidade visual padrão também ao planeamento por blocos", () => {
    const prompt = buildChunkPrompt({
      words: [{ w: "O rei segurou o cálice.", ini: 0, fim: 3 }],
      start: 0, end: 15, chunkIndex: 0, totalChunks: 1,
      idioma: "Português", styleNotes: "Luz dramática", format: "horizontal",
    });
    assert.match(prompt, /pinturas clássicas a óleo/i);
    assert.match(prompt, /nunca fotografia moderna/i);
    assert.match(prompt, /pessoa visível a interagir com ele/i);
    assert.match(prompt, /PREFERÊNCIA COMPLEMENTAR: Luz dramática/i);
  });

  test("detecta citações com aspas ou atribuições em português", () => {
    assert.equal(isQuoteNarration('Como disse Sêneca, "o tempo é precioso".'), true);
    assert.equal(isQuoteNarration("Segundo Einstein, a imaginação vale mais."), true);
    assert.equal(isQuoteNarration("Uma pessoa caminha pela avenida ao entardecer."), false);
  });

  test("força versículos bíblicos e citações diretas em Kinetic Typography", () => {
    assert.equal(isQuoteNarration("A Bíblia diz em João 3:16 que Deus amou o mundo."), true);
    assert.equal(isQuoteNarration("Como está escrito em 1 Coríntios capítulo 13 versículo 4, o amor é paciente."), true);
    assert.equal(isQuoteNarration('Jesus ensinou: “Amai-vos uns aos outros.”'), true);
    assert.equal(isQuoteNarration("Uma pessoa caminha por uma estrada ao amanhecer."), false);

    const input = [
      makeScene("verse", 0, 5, "image", "A Bíblia diz em João 3:16 que Deus amou o mundo."),
      makeScene("story-1", 5, 12, "image", "Uma família reúne-se à mesa numa casa acolhedora."),
      makeScene("story-2", 12, 19, "image", "Uma pessoa ajuda outra numa rua movimentada."),
      makeScene("quote", 19, 24, "image", 'Jesus disse: “Amai-vos uns aos outros.”'),
      makeScene("story-3", 24, 31, "image", "Pessoas caminham juntas por um jardim."),
    ];
    const normalized = normalizeHybridScenes(input, 31);
    assert.equal(normalized.find(s => s.id === "verse")?.engine, "kinetic");
    assert.equal(normalized.find(s => s.id === "quote")?.engine, "kinetic");
    assert.equal(normalized.find(s => s.id === "quote")?.kineticText, "Jesus disse: “Amai-vos uns aos outros.”");
    assert.ok(normalized.filter(s => s.engine === "image").length > normalized.filter(s => s.engine === "kinetic").length);
  });

  test("não converte citações literais para imagem para forçar maioria", () => {
    const input = [
      makeScene("hook", 0, 3, "kinetic", "Uma reflexão importante."),
      makeScene("quote-1", 3, 8, "kinetic", 'Jesus disse: “Eu sou o caminho.”'),
      makeScene("quote-2", 8, 13, "kinetic", 'A Bíblia afirma: “O Senhor é meu pastor.”'),
      makeScene("image-1", 13, 20, "image", "Uma paisagem tranquila ao amanhecer."),
    ];
    const normalized = normalizeHybridScenes(input, 20);
    assert.equal(normalized.find(s => s.id === "quote-1")?.engine, "kinetic");
    assert.equal(normalized.find(s => s.id === "quote-2")?.engine, "kinetic");
  });

  test("força abertura em Kinetic nos primeiros segundos e garante maioria de imagens", () => {
    const input: HybridPlanScene[] = [
      makeScene("s1", 0, 4, "image", "Você sabia que quase ninguém vê isto?"),
      makeScene("s2", 4, 10, "kinetic", "Muitas pessoas trabalham sem parar."),
      makeScene("s3", 10, 16, "kinetic", "E perdem o foco no essencial."),
      makeScene("s4", 16, 22, "kinetic", 'Como disse Confúcio: "Cada passo importa".'),
      makeScene("s5", 22, 28, "image", "Ao organizar a rotina tudo muda."),
    ];

    const normalized = normalizeHybridScenes(input, 28);
    assert.equal(normalized[0].engine, "kinetic");

    const quoteScene = normalized.find((s) => s.id === "s4");
    assert.equal(quoteScene?.engine, "kinetic");

    const imageCount = normalized.filter((s) => s.engine === "image").length;
    const kineticCount = normalized.filter((s) => s.engine === "kinetic").length;
    assert.ok(imageCount > kineticCount);

    for (const s of normalized) {
      if (s.engine === "image") assert.ok(s.imagePrompt.length > 0);
      else assert.ok(s.kineticText.length > 0);
    }
  });

  test("divide abertura longa em imagem para manter gancho curto em Kinetic + cena de imagem", () => {
    const input: HybridPlanScene[] = [
      makeScene("s1", 0, 10, "image", "Olhe para esta cidade cheia de oportunidades e novos caminhos todos os dias"),
      makeScene("s2", 10, 18, "image", "Agora imagine começar um projeto do zero com foco total."),
    ];
    const normalized = normalizeHybridScenes(input, 18);
    assert.equal(normalized.length, 3);
    assert.equal(normalized[0].engine, "kinetic");
    assert.ok(normalized[0].endTime <= 4);
    assert.equal(normalized.filter((s) => s.engine === "image").length, 2);
  });
});
