import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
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
  test("detecta citações com aspas ou atribuições em português", () => {
    assert.equal(isQuoteNarration('Como disse Sêneca, "o tempo é precioso".'), true);
    assert.equal(isQuoteNarration("Segundo Einstein, a imaginação vale mais."), true);
    assert.equal(isQuoteNarration("Uma pessoa caminha pela avenida ao entardecer."), false);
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
