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

type PreviousSlideOptions = {
  composition?: CinematicImageComposition;
  motion?: CameraMotion;
  direction?: "left" | "right" | "up" | "down" | "diagonal";
  intensity?: number;
  speed?: number;
  progress: number;
  sceneIndex: number;
  particleTime?: number;
  slideTime?: number;
};

type DrawOptions = PreviousSlideOptions & {
  transition?: CinematicSlideTransition;
  transitionProgress?: number;
  /** Slide anterior, renderizado por baixo durante os 450ms da transição HTML. */
  previousSlide?: PreviousSlideOptions;
};

const transitionScratchCanvases = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
const CINEMATIC_PARTICLE_COUNT = 489;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
// Curva cúbica idêntica à função ease(v) do HTML experimental.
const easeInOut = (value: number) => {
  const p = clamp01(value);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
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

function drawTransition(
  ctx: CanvasRenderingContext2D,
  incomingFrame: HTMLCanvasElement,
  type: CinematicSlideTransition,
  progress: number,
  width: number,
  height: number
) {
  const p = clamp01(progress);
  const e = easeInOut(p);
  if (type === "empurrar") {
    // Igual ao HTML: o novo slide entra da direita para a esquerda;
    // o slide anterior permanece visível por baixo.
    ctx.drawImage(incomingFrame, width * (1 - e), 0, width, height);
  } else if (type === "circulo") {
    const radius = e * 750 * Math.max(width / 1280, height / 720);
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(incomingFrame, 0, 0, width, height);
    ctx.restore();
    if (p < 1) {
      ctx.lineWidth = 14 * Math.max(width / 1280, height / 720) * (1 - e);
      ctx.strokeStyle = "#111";
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (type === "dourado") {
    if (p > 0.5) ctx.drawImage(incomingFrame, 0, 0, width, height);
    const center = -500 * (width / 1280) + e * (width + 1000 * (width / 1280));
    const alpha = Math.sin(Math.PI * p);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.transform(1, 0, 0.25, 1, -90 * (width / 1280), 0);
    const beam = ctx.createLinearGradient(center - 450 * (width / 1280), 0, center + 450 * (width / 1280), 0);
    beam.addColorStop(0, "rgba(255,190,70,0)");
    beam.addColorStop(0.5, `rgba(255,235,160,${alpha})`);
    beam.addColorStop(1, "rgba(255,190,70,0)");
    ctx.fillStyle = beam;
    ctx.fillRect(center - 450 * (width / 1280), 0, 900 * (width / 1280), height);
    ctx.restore();
  } else if (type === "feixe") {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, p * 2.2)})`;
    ctx.fillRect(0, 0, width, height);
    if (p > 0.5) {
      ctx.save();
      ctx.globalAlpha = easeInOut((p - 0.5) * 2);
      ctx.drawImage(incomingFrame, 0, 0, width, height);
      ctx.restore();
    }
    const center = -300 * (width / 1280) + e * (width + 600 * (width / 1280));
    const flare = ctx.createLinearGradient(center - 500 * (width / 1280), 0, center + 500 * (width / 1280), 0);
    flare.addColorStop(0, "rgba(120,170,255,0)");
    flare.addColorStop(0.5, `rgba(210,230,255,${0.52 * Math.sin(Math.PI * p)})`);
    flare.addColorStop(1, "rgba(120,170,255,0)");
    ctx.fillStyle = flare;
    ctx.fillRect(center - 500 * (width / 1280), 0, 1000 * (width / 1280), height);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(center - 500 * (width / 1280), 0, 1000 * (width / 1280), height);
    ctx.globalAlpha = 1;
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
  const speed = Math.max(1, Math.min(4, options.speed ?? CINEMATIC_HTML_MOTION_SPEED));
  const intensity = Math.max(0.15, Math.min(0.65, options.intensity ?? 0.3));
  const motion = options.motion ?? "zoom";
  const direction = options.direction ?? "right";
  const alternating = options.sceneIndex % 2 === 1;
  const dir = alternating ? 1 - progress : progress;
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const scale = Math.min(scaleX, scaleY);

  // Durante os primeiros 450ms, compõe o slide anterior e revela o novo
  // exatamente como o HTML: a transição atua entre dois slides completos.
  if (options.previousSlide && options.transition && options.transition !== "none" && options.transitionProgress !== undefined) {
    let incoming = transitionScratchCanvases.get(ctx.canvas);
    if (!incoming) {
      incoming = document.createElement("canvas");
      transitionScratchCanvases.set(ctx.canvas, incoming);
    }
    if (incoming.width !== width || incoming.height !== height) {
      incoming.width = width;
      incoming.height = height;
    }
    const incomingContext = incoming.getContext("2d");
    if (incomingContext) {
      incomingContext.clearRect(0, 0, width, height);
      drawCinematicSlide(incomingContext, image, imageWidth, imageHeight, {
        ...options,
        previousSlide: undefined,
        transition: undefined,
        transitionProgress: undefined,
      });
      drawCinematicSlide(ctx, image, imageWidth, imageHeight, {
        ...options.previousSlide,
        transition: undefined,
        transitionProgress: undefined,
      });
      drawTransition(ctx, incoming, options.transition, options.transitionProgress, width, height);
      return;
    }
  }

  // Movimentos adicionais só entram quando o utilizador escolhe explicitamente
  // um efeito de câmara; o modo automático reproduz os movimentos nativos do HTML.
  const eased = easeInOut(progress);
  const pulse = Math.sin(progress * Math.PI);
  const travelX = width * intensity * 0.12;
  const travelY = height * intensity * 0.10;
  let offsetX = 0;
  let offsetY = 0;
  let rotation = 0;
  let extraZoom = 1;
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
  if (motion === "tracking") extraZoom += pulse * intensity * 0.035;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (composition === "cinema") {
    const focusX = alternating ? 0.9 - 0.8 * progress : 0.1 + 0.8 * progress;
    const imageZoom = (1.02 + 0.14 * speed * dir) * extraZoom;
    ctx.save();
    ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
    ctx.rotate(rotation);
    ctx.scale(imageZoom, imageZoom);
    cover(ctx, image, imageWidth, imageHeight, -width / 2, -height / 2, width, height, 1, focusX, 0.5);
    ctx.restore();
    vignette(ctx, width, height, 0.75);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, 36 * scaleY);
    ctx.fillRect(0, height - 36 * scaleY, width, 36 * scaleY);
    drawCinematicParticles(ctx, width, height, Math.max(0, options.particleTime ?? 0) * 4);
  } else if (composition === "moldura") {
    ctx.save();
    ctx.filter = "blur(18px) brightness(.3) grayscale(.7)";
    cover(ctx, image, imageWidth, imageHeight, -40 * scaleX, -40 * scaleY, width + 80 * scaleX, height + 80 * scaleY, 1.1);
    ctx.filter = "none";
    ctx.restore();
    vignette(ctx, width, height, 0.8);

    // O HTML aproxima simultaneamente a moldura e a imagem dentro dela.
    const frameScale = 0.9 + 0.08 * speed * progress;
    const frameWidth = 900 * scaleX * frameScale;
    const frameHeight = 500 * scaleY * frameScale;
    const left = (width - frameWidth) / 2;
    const top = (height - frameHeight) / 2 - 15 * scaleY;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.8)";
    ctx.shadowBlur = 40 * scale;
    ctx.shadowOffsetY = 18 * scaleY;
    ctx.fillStyle = "#eee";
    ctx.fillRect(left - 8 * scaleX, top - 8 * scaleY, frameWidth + 16 * scaleX, frameHeight + 16 * scaleY);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, left, top, frameWidth, frameHeight, (1.02 + 0.1 * speed * dir) * extraZoom, 0.5, 0.5);
    ctx.restore();
  } else {
    ctx.fillStyle = "#f2f0ec";
    ctx.fillRect(0, 0, width, height);
    const paperScale = 0.92 + 0.055 * speed * progress;
    const paperWidth = 980 * scaleX * paperScale;
    const paperHeight = 540 * scaleY * paperScale;
    const angle = (alternating ? 1 : -1) * (0.05 - 0.012 * speed * progress);
    ctx.save();
    ctx.translate(width / 2 + offsetX * 0.25, height / 2 + offsetY * 0.25);
    ctx.rotate(angle + rotation * 0.25);
    ctx.shadowColor = "rgba(0,0,0,.28)";
    ctx.shadowBlur = 30 * scale;
    ctx.shadowOffsetY = 14 * scaleY;
    ctx.fillStyle = "#fff";
    ctx.fillRect(-paperWidth / 2 - 16 * scaleX, -paperHeight / 2 - 16 * scaleY, paperWidth + 32 * scaleX, paperHeight + 32 * scaleY);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, -paperWidth / 2, -paperHeight / 2, paperWidth, paperHeight, (1.01 + 0.08 * speed * dir) * extraZoom, 0.5, 0.5);
    ctx.restore();

    const cornerProgress = clamp01((options.slideTime ?? 0) / 0.45);
    drawPaperCorners(ctx, width, height, scale, cornerProgress);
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
  ctx.restore();
}
