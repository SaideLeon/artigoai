import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getCinematicSlideStyle, getCinematicSlideTiming } from "../lib/hybrid/cinematic-slides";

describe("Direção automática de slides cinematográficos", () => {
  test("alterna cinema, moldura e papel sem depender da resposta da IA", () => {
    const styles = Array.from({ length: 6 }, (_, index) => getCinematicSlideStyle(index));
    assert.deepEqual(styles.map((item) => item.composition), [
      "cinema", "moldura", "papel", "cinema", "moldura", "papel",
    ]);
    assert.deepEqual(styles.map((item) => item.motion), [
      "zoom", "tracking", "diagonal", "tilt", "parallax", "light-sweep",
    ]);
  });

  test("usa transições discretas e variadas por padrão", () => {
    const transitions = Array.from({ length: 8 }, (_, index) => getCinematicSlideStyle(index).transition);
    assert.deepEqual(transitions, [
      "none", "feixe", "dourado", "empurrar", "circulo", "none", "feixe", "dourado",
    ]);
  });

  test("permite substituir a composição e a transição numa cena específica", () => {
    const style = getCinematicSlideStyle(4, {
      composition: "papel",
      transition: "dourado",
    });
    assert.equal(style.composition, "papel");
    assert.equal(style.transition, "dourado");
    assert.equal(style.motion, "parallax");
  });

  test('o valor "auto" mantém a direção automática', () => {
    const style = getCinematicSlideStyle(2, {
      composition: "auto",
      transition: "auto",
    });
    assert.equal(style.composition, "papel");
    assert.equal(style.transition, "dourado");
    assert.equal(style.motion, "diagonal");
  });


  test("reinicia a animação em ciclos de quatro segundos sem trocar a imagem-fonte", () => {
    assert.deepEqual(getCinematicSlideTiming(0), {
      cycleIndex: 0, progress: 0, transitionProgress: 0,
    });
    assert.deepEqual(getCinematicSlideTiming(2), {
      cycleIndex: 0, cycleTime: 2, progress: 0.6796440694555363, transitionProgress: 1,
    });
    assert.deepEqual(getCinematicSlideTiming(4), {
      cycleIndex: 1, cycleTime: 0, progress: 0, transitionProgress: 0,
    });
    assert.deepEqual(getCinematicSlideTiming(9), {
      cycleIndex: 2, cycleTime: 1, progress: 0.4102932185670575, transitionProgress: 1,
    });
  });

  test("permite configurar a duração do ciclo visual", () => {
    assert.equal(getCinematicSlideTiming(3, 3).cycleIndex, 1);
    assert.equal(getCinematicSlideTiming(3, 3).progress, 0);
  });

  test("ignora índices negativos e não finitos com segurança", () => {
    assert.equal(getCinematicSlideStyle(-4).composition, "cinema");
    assert.equal(getCinematicSlideStyle(Number.NaN).composition, "cinema");
  });
});
