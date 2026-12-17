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


  test("mantém o mesmo estado visual no início e no fim de cada loop de quatro segundos", () => {
    const start = getCinematicSlideTiming(0);
    const quarter = getCinematicSlideTiming(1);
    const middle = getCinematicSlideTiming(2);
    const nextStart = getCinematicSlideTiming(4);
    assert.equal(start.cycleIndex, 0);
    assert.equal(start.progress, 0);
    assert.equal(quarter.phase, 0.25);
    assert.ok(Math.abs(quarter.progress - 0.5) < 1e-12);
    assert.equal(middle.progress, 1);
    assert.equal(nextStart.cycleIndex, 1);
    assert.equal(nextStart.progress, 0);
    assert.ok(Math.abs(getCinematicSlideTiming(9).progress - 0.5) < 1e-12);
  });

  test("faz a animação aproximar-se suavemente do ponto de reinício", () => {
    const justBeforeLoop = getCinematicSlideTiming(3.999999).progress;
    const atLoopStart = getCinematicSlideTiming(4).progress;
    assert.ok(justBeforeLoop < 1e-10);
    assert.equal(atLoopStart, 0);
    assert.ok(Math.abs(justBeforeLoop - atLoopStart) < 1e-10);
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
