import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getCinematicSlideStyle } from "../lib/hybrid/cinematic-slides";

describe("Direção automática de slides cinematográficos", () => {
  test("alterna cinema, moldura e papel sem depender da resposta da IA", () => {
    const styles = Array.from({ length: 6 }, (_, index) => getCinematicSlideStyle(index));
    assert.deepEqual(styles.map((item) => item.composition), [
      "cinema", "moldura", "papel", "cinema", "moldura", "papel",
    ]);
  });

  test("usa transições discretas e variadas por padrão", () => {
    const transitions = Array.from({ length: 8 }, (_, index) => getCinematicSlideStyle(index).transition);
    assert.deepEqual(transitions, [
      "none", "feixe", "none", "dourado", "none", "circulo", "none", "empurrar",
    ]);
  });

  test("permite substituir a composição e a transição numa cena específica", () => {
    assert.deepEqual(getCinematicSlideStyle(4, {
      composition: "papel",
      transition: "dourado",
    }), {
      composition: "papel",
      transition: "dourado",
    });
  });

  test('o valor "auto" mantém a direção automática', () => {
    assert.deepEqual(getCinematicSlideStyle(2, {
      composition: "auto",
      transition: "auto",
    }), {
      composition: "papel",
      transition: "none",
    });
  });

  test("ignora índices negativos e não finitos com segurança", () => {
    assert.equal(getCinematicSlideStyle(-4).composition, "cinema");
    assert.equal(getCinematicSlideStyle(Number.NaN).composition, "cinema");
  });
});
