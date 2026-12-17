export type CinematicImageComposition = "cinema" | "moldura" | "papel";
export type CinematicSlideTransition = "none" | "feixe" | "dourado" | "empurrar" | "circulo";

type CameraMotion = "zoom" | "tilt" | "tracking" | "diagonal" | "parallax" | "light-sweep";

export type CinematicSlideStyleOverride = CinematicImageComposition | "auto";
export type CinematicTransitionOverride = CinematicSlideTransition | "auto";
export type CinematicCameraMotion = CameraMotion;
export type CinematicCameraDirection = "left" | "right" | "up" | "down" | "diagonal";

/** Parâmetros temporais do protótipo HTML. */
export const CINEMATIC_SLIDE_SECONDS = 4;
export const CINEMATIC_TRANSITION_SECONDS = 0.45;
export const CINEMATIC_HTML_MOTION_SPEED = 2.5;

export function getCinematicSlideTiming(localTime: number, slideSeconds = CINEMATIC_SLIDE_SECONDS) {
  const safeTime = Number.isFinite(localTime) ? Math.max(0, localTime) : 0;
  const safeDuration = Number.isFinite(slideSeconds) ? Math.max(0.25, slideSeconds) : CINEMATIC_SLIDE_SECONDS;
  const cycleIndex = Math.floor(safeTime / safeDuration);
  const cycleTime = safeTime - cycleIndex * safeDuration;
  // Igual ao HTML: l=t/(dur+TR), seguido do arranque rápido .4*l + .6*(1-(1-l)^3).
  const linearProgress = clamp01(cycleTime / (safeDuration + CINEMATIC_TRANSITION_SECONDS));
  const progress = clamp01(0.4 * linearProgress + 0.6 * (1 - Math.pow(1 - linearProgress, 3)));
  return {
    cycleIndex,
    cycleTime,
    progress,
    transitionProgress: clamp01(cycleTime / CINEMATIC_TRANSITION_SECONDS),
  };
}

const CINEMATIC_COMPOSITIONS: readonly CinematicImageComposition[] = ["cinema", "moldura", "papel"];
const CINEMATIC_MOTIONS: readonly CinematicCameraMotion[] = [
  "zoom", "tracking", "diagonal", "tilt", "parallax", "light-sweep",
];
const CINEMATIC_DIRECTIONS: readonly CinematicCameraDirection[] = [
  "right", "left", "diagonal", "up", "down", "right",
];
// O primeiro slide não tem transição; os seguintes seguem a sequência do HTML.
const CINEMATIC_TRANSITIONS: readonly CinematicSlideTransition[] = [
  "none", "feixe", "dourado", "empurrar", "circulo",
];

/**
 * Direção visual determinística para a sequência de imagens.
 * A IA continua a planear o conteúdo; o motor garante variedade de apresentação.
 * Os overrides "auto" usam a sequência automática.
 */
export function getCinematicSlideStyle(
  imageSceneIndex: number,
  overrides: {
    composition?: CinematicSlideStyleOverride;
    transition?: CinematicTransitionOverride;
  } = {}
): { composition: CinematicImageComposition; transition: CinematicSlideTransition; motion: CinematicCameraMotion; direction: CinematicCameraDirection } {
  const index = Number.isFinite(imageSceneIndex) ? Math.max(0, Math.floor(imageSceneIndex)) : 0;
  const compositionOverride = overrides.composition;
  const transitionOverride = overrides.transition;

  return {
    composition: compositionOverride && compositionOverride !== "auto"
      ? compositionOverride
      : CINEMATIC_COMPOSITIONS[index % CINEMATIC_COMPOSITIONS.length],
    transition: transitionOverride && transitionOverride !== "auto"
      ? transitionOverride
      : CINEMATIC_TRANSITIONS[index % CINEMATIC_TRANSITIONS.length],
    motion: CINEMATIC_MOTIONS[index % CINEMATIC_MOTIONS.length],
    direction: CINEMATIC_DIRECTIONS[index % CINEMATIC_DIRECTIONS.length],
  };
}

type DrawOptions = {
  composition?: CinematicImageComposition;
  motion?: CameraMotion;
  direction?: "left" | "right" | "up" | "down" | "diagonal";
  intensity?: number;
  progress: number;
  sceneIndex: number;
  transition?: CinematicSlideTransition;
  transitionProgress?: number;
  /** Tempo local em segundos, para manter as partículas contínuas e determinísticas por cena. */
  particleTime?: number;
};

const transitionScratchCanvases = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
const CINEMATIC_PARTICLE_COUNT = 489;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const easeInOut = (value: number) => {
  const p = clamp01(value);
  return p * p * (3 - 2 * p);
};

function cover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  x: number,
  y: number,
  width: number,
  height: number,
  zoom = 1,
  focusX = 0.5,
  focusY = 0.5
) {
  const scale = Math.max(width / imageWidth, height / imageHeight) * zoom;
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  const sx = (imageWidth - sourceWidth) * clamp01(focusX);
  const sy = (imageHeight - sourceHeight) * clamp01(focusY);
  ctx.drawImage(image, sx, sy, sourceWidth, sourceHeight, x, y, width, height);
}

/**
 * Partículas cinematográficas do HTML personalizado.
 * Mantém os mesmos 489 pontos, cor, distribuição e velocidades do protótipo.
 * A área virtual 1280x720 é escalada para qualquer resolução do vídeo.
 */
function drawCinematicParticles(ctx: CanvasRenderingContext2D, width: number, height: number, time: number) {
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const radiusScale = Math.min(scaleX, scaleY);
  ctx.save();
  ctx.fillStyle = "rgba(255,220,160,.45)";
  for (let i = 0; i < CINEMATIC_PARTICLE_COUNT; i++) {
    const px = ((i * 197 + time * (6 + i % 7)) % 1280) * scaleX;
    const py = (720 - ((i * 89 + time * (10 + i % 11)) % 720)) * scaleY;
    ctx.beginPath();
    ctx.arc(px, py, (1 + (i % 3) * 0.6) * radiusScale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function vignette(ctx: CanvasRenderingContext2D, width: number, height: number, strength: number) {
  const gradient = ctx.createRadialGradient(
    width / 2, height / 2, height * 0.28,
    width / 2, height / 2, Math.max(width, height) * 0.72
  );
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function drawPaperCorners(ctx: CanvasRenderingContext2D, width: number, height: number, scale: number, progress: number) {
  const length = 58 * scale * easeInOut(progress / 0.45);
  const insetX = width * 0.075;
  const insetY = height * 0.075;
  ctx.save();
  ctx.strokeStyle = "#C4472F";
  ctx.lineWidth = Math.max(2, 3 * scale);
  for (const [x, y, sx, sy] of [
    [insetX, insetY, 1, 1],
    [width - insetX, insetY, -1, 1],
    [insetX, height - insetY, 1, -1],
    [width - insetX, height - insetY, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x + length * sx, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + length * sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTransition(ctx: CanvasRenderingContext2D, type: CinematicSlideTransition, progress: number, width: number, height: number) {
  if (type === "none") return;
  const p = easeInOut(progress);
  if (type === "feixe") {
    const darkness = Math.max(0, 0.88 * (1 - Math.min(1, progress * 2.2)));
    if (darkness > 0.01) {
      ctx.fillStyle = `rgba(0,0,0,${darkness})`;
      ctx.fillRect(0, 0, width, height);
    }
    const center = -width * 0.35 + p * width * 1.7;
    const flare = ctx.createLinearGradient(center - width * 0.28, 0, center + width * 0.28, height);
    flare.addColorStop(0, "rgba(120,170,255,0)");
    flare.addColorStop(0.5, `rgba(220,235,255,${0.52 * Math.sin(Math.PI * progress)})`);
    flare.addColorStop(1, "rgba(120,170,255,0)");
    ctx.fillStyle = flare;
    ctx.fillRect(0, 0, width, height);
  } else if (type === "dourado") {
    const center = -width * 0.5 + p * width * 2;
    const alpha = 0.72 * Math.sin(Math.PI * progress);
    ctx.save();
    ctx.transform(1, 0, 0.22, 1, -width * 0.08, 0);
    const gold = ctx.createLinearGradient(center - width * 0.32, 0, center + width * 0.32, 0);
    gold.addColorStop(0, "rgba(255,190,70,0)");
    gold.addColorStop(0.5, `rgba(255,235,160,${alpha})`);
    gold.addColorStop(1, "rgba(255,190,70,0)");
    ctx.fillStyle = gold;
    ctx.fillRect(center - width * 0.32, 0, width * 0.64, height);
    ctx.restore();
  } else if (type === "empurrar") {
    let scratch = transitionScratchCanvases.get(ctx.canvas);
    if (!scratch) {
      scratch = document.createElement("canvas");
      transitionScratchCanvases.set(ctx.canvas, scratch);
    }
    if (scratch.width !== width || scratch.height !== height) {
      scratch.width = width;
      scratch.height = height;
    }
    const scratchContext = scratch.getContext("2d");
    if (scratchContext) {
      scratchContext.clearRect(0, 0, width, height);
      scratchContext.drawImage(ctx.canvas, 0, 0, width, height);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      const offset = width * (1 - p);
      ctx.drawImage(scratch, offset, 0, width, height);
      const edge = ctx.createLinearGradient(Math.max(0, offset - 18), 0, offset + 18, 0);
      edge.addColorStop(0, "rgba(255,255,255,0)");
      edge.addColorStop(0.5, `rgba(255,255,255,${0.42 * (1 - progress)})`);
      edge.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = edge;
      ctx.fillRect(offset - 18, 0, 36, height);
    }
  } else if (type === "circulo") {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(width / 2, height / 2, Math.hypot(width, height) * 0.62 * p, 0, Math.PI * 2, true);
    ctx.fillStyle = "#000";
    ctx.fill("evenodd");
    ctx.restore();
  }
}

/**
 * Recria as três composições de slides do protótipo HTML, adaptando-as
 * a qualquer proporção de vídeo e ao relógio global do Hybrid Video Engine.
 * Inclui as partículas decorativas do slide cinema; não adiciona títulos fora da narração sincronizada.
 */
export function drawCinematicSlide(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  options: DrawOptions
) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const composition = options.composition ?? "cinema";
  const progress = clamp01(options.progress);
  const intensity = Math.max(0.15, Math.min(0.65, options.intensity ?? 0.3));
  const motion = options.motion ?? "zoom";
  const direction = options.direction ?? "right";
  const eased = easeInOut(progress);
  const pulse = Math.sin(progress * Math.PI);
  const alternating = options.sceneIndex % 2 === 1;
  const travelX = width * intensity * 0.12;
  const travelY = height * intensity * 0.10;
  let offsetX = 0;
  let offsetY = 0;
  let rotation = 0;
  let zoom = 1.015 + 0.045 * intensity;

  if (motion === "zoom") zoom = 1.015 + 0.10 * intensity * eased;
  if (motion === "tracking" || motion === "parallax") {
    offsetX = (eased - 0.5) * travelX * (direction === "left" ? -1 : 1);
  }
  if (motion === "tilt") {
    offsetY = (eased - 0.5) * travelY * (direction === "up" ? -1 : 1);
    rotation = pulse * intensity * 0.018;
  }
  if (motion === "diagonal") {
    offsetX = (eased - 0.5) * travelX;
    offsetY = (eased - 0.5) * travelY;
  }
  if (motion === "parallax") offsetY += pulse * travelY * 0.42;
  if (motion === "tracking") zoom += pulse * intensity * 0.035;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (composition === "cinema") {
    const focusStart = alternating ? 0.9 : 0.1;
    const focusX = focusStart + (alternating ? -0.8 : 0.8) * eased;
    ctx.save();
    ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
    ctx.rotate(rotation);
    ctx.scale(zoom, zoom);
    cover(ctx, image, imageWidth, imageHeight, -width / 2, -height / 2, width, height, 1.015, focusX, 0.5);
    ctx.restore();
    vignette(ctx, width, height, 0.66);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, Math.max(12, height * 0.05));
    ctx.fillRect(0, height - Math.max(12, height * 0.05), width, Math.max(12, height * 0.05));
    drawCinematicParticles(ctx, width, height, Math.max(0, options.particleTime ?? 0) * 4);
  } else if (composition === "moldura") {
    ctx.save();
    ctx.filter = "blur(18px) brightness(.30) grayscale(.7)";
    cover(ctx, image, imageWidth, imageHeight, -width * 0.04, -height * 0.05, width * 1.08, height * 1.1, 1.08);
    ctx.filter = "none";
    ctx.restore();
    vignette(ctx, width, height, 0.76);
    const maxCardW = width * 0.76;
    const maxCardH = height * 0.70;
    const imageAspect = imageWidth / imageHeight;
    let cardW = maxCardW;
    let cardH = cardW / imageAspect;
    if (cardH > maxCardH) {
      cardH = maxCardH;
      cardW = cardH * imageAspect;
    }
    const cardScale = 0.97 + 0.035 * eased;
    cardW *= cardScale;
    cardH *= cardScale;
    const left = (width - cardW) / 2 + offsetX * 0.35;
    const top = (height - cardH) / 2 + offsetY * 0.35;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(rotation * 0.35);
    ctx.shadowColor = "rgba(0,0,0,.8)";
    ctx.shadowBlur = Math.max(18, width * 0.025);
    ctx.shadowOffsetY = height * 0.025;
    ctx.fillStyle = "#F1EEE8";
    ctx.fillRect(left - width * 0.008 - width / 2, top - height * 0.008 - height / 2, cardW + width * 0.016, cardH + height * 0.016);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, left - width / 2, top - height / 2, cardW, cardH, zoom, alternating ? 0.58 : 0.42, 0.5);
    ctx.restore();
  } else {
    ctx.fillStyle = "#F2F0EC";
    ctx.fillRect(0, 0, width, height);
    const maxCardW = width * 0.78;
    const maxCardH = height * 0.72;
    const imageAspect = imageWidth / imageHeight;
    let cardW = maxCardW;
    let cardH = cardW / imageAspect;
    if (cardH > maxCardH) {
      cardH = maxCardH;
      cardW = cardH * imageAspect;
    }
    const cardScale = 0.965 + 0.035 * eased;
    cardW *= cardScale;
    cardH *= cardScale;
    const angle = (alternating ? 1 : -1) * (0.035 - 0.012 * intensity * eased);
    ctx.save();
    ctx.translate(width / 2 + offsetX * 0.25, height / 2 + offsetY * 0.25);
    ctx.rotate(angle + rotation * 0.25);
    ctx.shadowColor = "rgba(0,0,0,.28)";
    ctx.shadowBlur = Math.max(16, width * 0.022);
    ctx.shadowOffsetY = height * 0.018;
    ctx.fillStyle = "#FFF";
    ctx.fillRect(-cardW / 2 - width * 0.012, -cardH / 2 - height * 0.016, cardW + width * 0.024, cardH + height * 0.032);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, -cardW / 2, -cardH / 2, cardW, cardH, zoom, alternating ? 0.58 : 0.42, 0.5);
    ctx.restore();
    drawPaperCorners(ctx, width, height, Math.max(0.55, Math.min(width, height) / 1080), progress);
  }

  if (motion === "light-sweep") {
    const sweepX = -width * 0.35 + progress * width * 1.7;
    const sweep = ctx.createLinearGradient(sweepX - width * 0.18, 0, sweepX + width * 0.18, height);
    sweep.addColorStop(0, "rgba(255,255,255,0)");
    sweep.addColorStop(0.5, `rgba(255,245,210,${0.12 * intensity / 0.3})`);
    sweep.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sweep;
    ctx.fillRect(0, 0, width, height);
  }

  if (options.transition && options.transition !== "none" && options.transitionProgress !== undefined) {
    drawTransition(ctx, options.transition, options.transitionProgress, width, height);
  }
  ctx.restore();
}
