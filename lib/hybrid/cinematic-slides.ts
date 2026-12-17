export type CinematicImageComposition = "cinema" | "moldura" | "papel";
export type CinematicSlideTransition = "none" | "feixe" | "dourado" | "empurrar" | "circulo";

type CameraMotion = "zoom" | "tilt" | "tracking" | "diagonal" | "parallax" | "light-sweep";

export type CinematicSlideStyleOverride = CinematicImageComposition | "auto";
export type CinematicTransitionOverride = CinematicSlideTransition | "auto";
export type CinematicCameraMotion = CameraMotion;
export type CinematicCameraDirection = "left" | "right" | "up" | "down" | "diagonal";

/** Duração padrão do loop cinematográfico contínuo. */
export const CINEMATIC_SLIDE_SECONDS = 4;
/** Duração histórica das transições do protótipo; mantida para compatibilidade. */
export const CINEMATIC_TRANSITION_SECONDS = 0.45;
export const CINEMATIC_HTML_MOTION_SPEED = 2.5;

export function getCinematicSlideTiming(localTime: number, slideSeconds = CINEMATIC_SLIDE_SECONDS) {
  const safeTime = Number.isFinite(localTime) ? Math.max(0, localTime) : 0;
  const safeDuration = Number.isFinite(slideSeconds) ? Math.max(0.25, slideSeconds) : CINEMATIC_SLIDE_SECONDS;
  const cycleIndex = Math.floor(safeTime / safeDuration);
  const cycleTime = safeTime - cycleIndex * safeDuration;
  // Loop periódico: começa e termina no mesmo estado, com velocidade zero
  // nos extremos. Assim, a imagem não salta nem reinicia visivelmente a cada ciclo.
  const phase = cycleTime / safeDuration;
  const progress = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
  return {
    cycleIndex,
    cycleTime,
    phase,
    progress: clamp01(progress),
    // Mantido por compatibilidade com consumidores antigos: não há transição
    // entre slides dentro de uma cena narrativa.
    transitionProgress: 1,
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
  speed?: number;
  progress: number;
  sceneIndex: number;
  particleTime?: number;
  /** Tempo desde o início da cena narrativa; não reinicia a cada loop. */
  slideTime?: number;
  /** Progresso monotónico da expansão da moldura. */
  frameProgress?: number;
  /** Progresso monotónico do zoom interno após a moldura estabilizar. */
  imageZoomProgress?: number;
};
const CINEMATIC_PARTICLE_COUNT = 45;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Zoom assimétrico para a composição cinema: aproximação rápida e retorno
 * deliberadamente lento. O ciclo continua periódico e termina no mesmo
 * enquadramento em que começou, sem saltos visuais.
 */
export function getAsymmetricCinemaZoomProgress(
  localTime: number,
  slideSeconds = 8,
  zoomInFraction = 0.38,
) {
  const safeTime = Number.isFinite(localTime) ? Math.max(0, localTime) : 0;
  const safeDuration = Number.isFinite(slideSeconds) ? Math.max(0.25, slideSeconds) : 8;
  const fraction = Math.max(0.25, Math.min(0.45, zoomInFraction));
  const phase = (safeTime % safeDuration) / safeDuration;

  // Curva cossenoidal: velocidade progressiva e contínua, sem arrancada súbita.
  // A aproximação dura 38% do ciclo; o retorno, mais lento, ocupa os 62% restantes.
  if (phase < fraction) {
    const approach = phase / fraction;
    return 0.5 - 0.5 * Math.cos(Math.PI * approach);
  }

  const returnPhase = (phase - fraction) / (1 - fraction);
  return 0.5 + 0.5 * Math.cos(Math.PI * returnPhase);
}

/**
 * A composição "moldura" tem duas fases sequenciais:
 * 1) a moldura cresce durante os primeiros 4 segundos;
 * 2) depois fica imóvel e apenas a imagem interna aumenta lentamente o zoom.
 * Nenhuma das fases regressa ao estado inicial dentro da mesma cena.
 */
const smootherStep = (value: number) => {
  const p = clamp01(value);
  return p * p * p * (p * (p * 6 - 15) + 10);
};

/**
 * Na composição moldura, a moldura cresce uma única vez. Depois de estabilizar,
 * a imagem interna faz uma aproximação progressiva e um retorno ainda mais lento.
 * O ciclo ocupa exatamente o tempo restante da cena e termina no enquadramento
 * inicial, sem reiniciar nem alterar a moldura.
 */
export function getFrameGrowthTiming(
  localTime: number,
  sceneDuration: number,
  frameGrowthSeconds = 4,
  zoomInFraction = 0.38,
) {
  const time = Number.isFinite(localTime) ? Math.max(0, localTime) : 0;
  const duration = Number.isFinite(sceneDuration) ? Math.max(0, sceneDuration) : 0;
  const growthDuration = Math.max(0.25, frameGrowthSeconds);
  const frameProgress = smootherStep(time / growthDuration);
  const remainingDuration = Math.max(0, duration - growthDuration);
  const fraction = Math.max(0.25, Math.min(0.45, zoomInFraction));

  if (remainingDuration <= 0 || time <= growthDuration || time >= duration) {
    return { frameProgress, imageZoomProgress: 0 };
  }

  const phase = (time - growthDuration) / remainingDuration;
  if (phase <= fraction) {
    const approach = phase / fraction;
    return {
      frameProgress,
      imageZoomProgress: 0.5 - 0.5 * Math.cos(Math.PI * approach),
    };
  }

  const returnPhase = (phase - fraction) / (1 - fraction);
  return {
    frameProgress,
    imageZoomProgress: 0.5 + 0.5 * Math.cos(Math.PI * returnPhase),
  };
}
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
 * Mantém os mesmos 45 pontos, cor, distribuição e velocidades do protótipo.
 * A área virtual 1280x720 é escalada para qualquer resolução do vídeo.
 */
function drawCinematicParticles(ctx: CanvasRenderingContext2D, width: number, height: number, time: number) {
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const radiusScale = Math.min(scaleX, scaleY);
  ctx.save();
  ctx.fillStyle = "rgba(175,180,185,.38)";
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
    width / 2, height / 2, height * 0.3,
    width / 2, height / 2, height * 0.65
  );
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function drawPaperCorners(ctx: CanvasRenderingContext2D, width: number, height: number, scale: number, progress: number) {
  const length = 60 * scale * easeInOut(progress / 0.45);
  const insetX = 60 * (width / 1280);
  const insetY = 36 * (height / 720);
  ctx.save();
  ctx.strokeStyle = "#C4472F";
  ctx.lineWidth = 3 * scale;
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
    const cinemaZoomProgress = getAsymmetricCinemaZoomProgress(options.slideTime ?? progress * 8);
    const focusX = alternating ? 0.9 - 0.8 * cinemaZoomProgress : 0.1 + 0.8 * cinemaZoomProgress;
    // Amplitude mais discreta para tornar o movimento legível, sem parecer um salto.
    const imageZoom = (1.02 + 0.035 * speed * cinemaZoomProgress) * extraZoom;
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

    // Fase 1: a moldura cresce uma única vez. Fase 2: fica fixa enquanto
    // apenas a imagem interna continua a aproximar-se, sem qualquer recuo no loop.
    const frameMotion = smootherStep(clamp01(options.frameProgress ?? progress));
    const innerZoomMotion = smootherStep(clamp01(options.imageZoomProgress ?? progress));
    const frameScale = 0.9 + 0.08 * speed * frameMotion;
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
    const innerImageZoom = (1.02 + 0.14 * innerZoomMotion) * extraZoom;
    cover(ctx, image, imageWidth, imageHeight, left, top, frameWidth, frameHeight, innerImageZoom, 0.5, 0.5);
    ctx.restore();
  } else {
    ctx.fillStyle = "#f2f0ec";
    ctx.fillRect(0, 0, width, height);
    const paperScale = 0.92 + 0.055 * speed * progress;
    const paperWidth = 980 * scaleX * paperScale;
    const paperHeight = 540 * scaleY * paperScale;
    const angle = (alternating ? 1 : -1) * (0.05 - 0.012 * speed * progress);
    ctx.save();
    ctx.translate(width / 2 + offsetX * 0.25, height / 2 - 10 * scaleY + offsetY * 0.25);
    ctx.rotate(angle + rotation * 0.25);
    ctx.shadowColor = "rgba(0,0,0,.28)";
    ctx.shadowBlur = 30 * scale;
    ctx.shadowOffsetY = 14 * scaleY;
    ctx.fillStyle = "#fff";
    ctx.fillRect(-paperWidth / 2 - 16 * scaleX, -paperHeight / 2 - 16 * scaleY, paperWidth + 32 * scaleX, paperHeight + 32 * scaleY);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, -paperWidth / 2, -paperHeight / 2, paperWidth, paperHeight, (1.01 + 0.08 * speed * dir) * extraZoom, 0.5, 0.5);
    ctx.restore();

    drawPaperCorners(ctx, width, height, scale, options.slideTime ?? 0);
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
