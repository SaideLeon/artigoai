import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getAsymmetricCinemaZoomProgress,
  getCinematicSlideStyle,
  getCinematicSlideTiming,
  getFrameGrowthTiming,
  getGlobalCinemaFadeAlpha,
  getHtmlSlideProgress,
  getHtmlTransitionForSceneIndex,
} from "../lib/hybrid/cinematic-slides";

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

  test("o zoom cinema tem aproximação contínua e retorno mais lento num ciclo de oito segundos", () => {
    const start = getAsymmetricCinemaZoomProgress(0);
    const middleOfApproach = getAsymmetricCinemaZoomProgress(1.52);
    const maximumZoom = getAsymmetricCinemaZoomProgress(3.04);
    const middleOfReturn = getAsymmetricCinemaZoomProgress(5.52);
    const justBeforeRestart = getAsymmetricCinemaZoomProgress(7.999999);
    const restarted = getAsymmetricCinemaZoomProgress(8);

    assert.equal(start, 0);
    assert.ok(Math.abs(middleOfApproach - 0.5) < 1e-12);
    assert.equal(maximumZoom, 1);
    assert.ok(Math.abs(middleOfReturn - 0.5) < 1e-12);
    assert.ok(justBeforeRestart < 1e-10);
    assert.equal(restarted, 0);

    const approachStep = Math.abs(
      getAsymmetricCinemaZoomProgress(1.62) - getAsymmetricCinemaZoomProgress(1.42),
    );
    const returnStep = Math.abs(
      getAsymmetricCinemaZoomProgress(5.62) - getAsymmetricCinemaZoomProgress(5.42),
    );
    assert.ok(approachStep > returnStep, "o retorno deve percorrer menos zoom no mesmo intervalo de tempo");
  });

  test("a moldura cresce suavemente uma vez e a imagem interna aproxima e regressa sem saltos", () => {
    const start = getFrameGrowthTiming(0, 18);
    const middleOfFrameGrowth = getFrameGrowthTiming(2, 18);
    const frameSettled = getFrameGrowthTiming(4, 18);
    const zoomPeak = getFrameGrowthTiming(4 + 14 * 0.38, 18);
    const duringReturn = getFrameGrowthTiming(12, 18);
    const sceneEnd = getFrameGrowthTiming(18, 18);

    assert.equal(start.frameProgress, 0);
    assert.equal(middleOfFrameGrowth.frameProgress, 0.5);
    assert.equal(frameSettled.frameProgress, 1);
    assert.equal(duringReturn.frameProgress, 1);
    assert.equal(sceneEnd.frameProgress, 1);

    assert.equal(start.imageZoomProgress, 0);
    assert.equal(frameSettled.imageZoomProgress, 0);
    assert.equal(zoomPeak.imageZoomProgress, 1);
    assert.ok(duringReturn.imageZoomProgress > 0);
    assert.ok(duringReturn.imageZoomProgress < zoomPeak.imageZoomProgress);
    assert.equal(sceneEnd.imageZoomProgress, 0);
  });

  test("não inicia o zoom interno antes da moldura terminar de crescer", () => {
    const shortScene = getFrameGrowthTiming(2, 3);
    const atFourSeconds = getFrameGrowthTiming(4, 12);
    assert.equal(shortScene.imageZoomProgress, 0);
    assert.equal(atFourSeconds.frameProgress, 1);
    assert.equal(atFourSeconds.imageZoomProgress, 0);
  });

  test("permite configurar a duração do ciclo visual", () => {
    assert.equal(getCinematicSlideTiming(3, 3).cycleIndex, 1);
    assert.equal(getCinematicSlideTiming(3, 3).progress, 0);
  });

  test("ignora índices negativos e não finitos com segurança", () => {
    assert.equal(getCinematicSlideStyle(-4).composition, "cinema");
    assert.equal(getCinematicSlideStyle(Number.NaN).composition, "cinema");
  });

  test("replica a curva de arranque rápido e as transições do documento HTML", () => {
    assert.equal(getHtmlSlideProgress(0, 4), 0);
    const mid = getHtmlSlideProgress(2.225, 4);
    assert.ok(mid > 0.5 && mid < 1, "arranque rápido deve avançar mais que linear a meio");
    assert.equal(getHtmlSlideProgress(4.45, 4), 1);

    assert.equal(getHtmlTransitionForSceneIndex(0), "none");
    assert.equal(getHtmlTransitionForSceneIndex(1), "feixe");
    assert.equal(getHtmlTransitionForSceneIndex(2), "dourado");
    assert.equal(getHtmlTransitionForSceneIndex(3), "empurrar");
    assert.equal(getHtmlTransitionForSceneIndex(4), "circulo");
    assert.equal(getHtmlTransitionForSceneIndex(5), "feixe");

    assert.equal(getGlobalCinemaFadeAlpha(0, 10), 1);
    assert.equal(getGlobalCinemaFadeAlpha(1, 10), 0);
    assert.equal(getGlobalCinemaFadeAlpha(10, 10), 1);
  });
});
