export type CinematicImageComposition = "cinema" | "moldura" | "papel";
export type CinematicSlideTransition = "none" | "feixe" | "dourado" | "empurrar" | "circulo";

type CameraMotion = "zoom" | "tilt" | "tracking" | "diagonal" | "light-sweep" | "slide-zoom";

export type CinematicSlideStyleOverride = CinematicImageComposition | "auto";
export type CinematicTransitionOverride = CinematicSlideTransition | "auto";
export type CinematicCameraMotion = CameraMotion;

/** Migra valores persistidos em projetos antigos para movimentos suportados. */
export function normalizeCinematicCameraMotion(motion?: string | null): CinematicCameraMotion {
  if (motion === "parallax" || motion === "pan" || motion === "rack-focus") return "slide-zoom";
  return (CINEMATIC_MOTIONS as readonly string[]).includes(motion || "")
    ? (motion as CinematicCameraMotion)
    : "zoom";
}
export type CinematicCameraDirection = "left" | "right" | "up" | "down" | "diagonal";

/** Duração padrão do loop cinematográfico contínuo. */
export const CINEMATIC_SLIDE_SECONDS = 4;
/** Duração exata das transições do documento HTML (0.45s). */
export const CINEMATIC_TRANSITION_SECONDS = 0.45;
export const CINEMATIC_HTML_MOTION_SPEED = 2.5;

export const HTML_SLIDE_TRANSITIONS: readonly Exclude<CinematicSlideTransition, "none">[] = [
  "feixe",
  "dourado",
  "empurrar",
  "circulo",
];

/**
 * Curva de progresso do slide no documento HTML: arranque rápido com desaceleração suave
 * ao longo de toda a duração do slide (`dur + TR`).
 */
export function getHtmlSlideProgress(
  localTime: number,
  slideDuration: number,
  transitionDuration = CINEMATIC_TRANSITION_SECONDS
): number {
  const safeTime = Number.isFinite(localTime) ? Math.max(0, localTime) : 0;
  const safeDuration = Number.isFinite(slideDuration) ? Math.max(0.25, slideDuration) : CINEMATIC_SLIDE_SECONDS;
  const safeTr = Number.isFinite(transitionDuration) ? Math.max(0, transitionDuration) : CINEMATIC_TRANSITION_SECONDS;
  const l = clamp01(safeTime / Math.max(0.25, safeDuration + safeTr));
  return 0.4 * l + 0.6 * (1 - Math.pow(1 - l, 3));
}

/**
 * Sequência exata das transições entre slides do documento HTML:
 * slide 0 sem transição; os seguintes alternam `feixe`, `dourado`, `empurrar`, `circulo`.
 */
export function getHtmlTransitionForSceneIndex(sceneIndex: number): CinematicSlideTransition {
  const index = Number.isFinite(sceneIndex) ? Math.floor(sceneIndex) : 0;
  if (index <= 0) return "none";
  return HTML_SLIDE_TRANSITIONS[(index - 1) % HTML_SLIDE_TRANSITIONS.length];
}

/**
 * Fade de entrada (0.3s) e saída (0.4s) do documento HTML.
 */
export function getGlobalCinemaFadeAlpha(time: number, totalDuration: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(totalDuration) || totalDuration <= 0) return 0;
  return clamp01(Math.max(1 - time / 0.3, 1 - (totalDuration - time) / 0.4, 0));
}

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
  "zoom", "tracking", "diagonal", "tilt", "light-sweep", "slide-zoom",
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
  /** Modo de apresentação: "html" replica fielmente o protótipo HTML; "loop" mantém curvas legadas. */
  presentationMode?: "html" | "loop";
  /** Título e subtítulo opcionais estilo HTML (Cormorant Garamond + barra dourada/vermelha). */
  title?: string;
  subtitle?: string;
  /** Progresso monotónico da expansão da moldura (usado apenas no modo "loop"). */
  frameProgress?: number;
  /** Progresso monotónico do zoom interno após a moldura estabilizar (usado apenas no modo "loop"). */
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

  if (phase < fraction) {
    const approach = phase / fraction;
    return 0.5 - 0.5 * Math.cos(Math.PI * approach);
  }

  const returnPhase = (phase - fraction) / (1 - fraction);
  return 0.5 + 0.5 * Math.cos(Math.PI * returnPhase);
}

const smootherStep = (value: number) => {
  const p = clamp01(value);
  return p * p * p * (p * (p * 6 - 15) + 10);
};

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
 * Partículas cinematográficas douradas do documento HTML (`rgba(255,220,160,.45)`).
 * Mantém os mesmos 45 pontos, distribuição e velocidades do protótipo, escalados
 * da área virtual 1280x720 para qualquer resolução do vídeo.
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
  const outerRadius = Math.max(width, height) * 0.65;
  const gradient = ctx.createRadialGradient(
    width / 2, height / 2, height * 0.3,
    width / 2, height / 2, outerRadius
  );
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function drawPaperCorners(ctx: CanvasRenderingContext2D, width: number, height: number, scale: number, slideTime: number) {
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const length = 60 * scale * easeInOut(clamp01(slideTime / 0.45));
  const insetX = 60 * scaleX;
  const topY = 36 * scaleY;
  const bottomY = height - 56 * scaleY;
  ctx.save();
  ctx.strokeStyle = "#c4472f";
  ctx.lineWidth = 3 * scale;
  for (const [x, y, sx, sy] of [
    [insetX, topY, 1, 1],
    [width - insetX, topY, -1, 1],
    [insetX, bottomY, 1, -1],
    [width - insetX, bottomY, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x + length * sx, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + length * sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSlideTitles(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  title: string,
  subtitle: string,
  slideTime: number,
  px: number,
  py: number,
  darkText: boolean
) {
  const cleanTitle = title.trim();
  const cleanSub = subtitle.trim();
  if (!cleanTitle && !cleanSub) return;

  const scaleX = width / 1280;
  const scaleY = height / 720;
  const scale = Math.min(scaleX, scaleY);
  const a = easeInOut(clamp01((slideTime - 0.3) / 0.35));
  if (a <= 0.001) return;

  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(px - (1 - a) * 40 * scaleX, py);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = darkText ? "#1d1a16" : "#f3ede0";
  ctx.shadowColor = darkText ? "transparent" : "rgba(0,0,0,.9)";
  ctx.shadowBlur = darkText ? 0 : 14 * scale;

  const titleSize = Math.round(46 * scale);
  ctx.font = `500 ${titleSize}px "Cormorant Garamond", Georgia, serif`;
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(3 * scale).toFixed(2)}px`;
  }
  if (cleanTitle) {
    ctx.fillText(cleanTitle.toLocaleUpperCase(), 0, 0, Math.round(900 * scaleX));
  }

  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.fillStyle = darkText ? "#c4472f" : "#c9a96a";
  ctx.fillRect(0, 16 * scaleY, 140 * scaleX * a, Math.max(1.5, 2 * scaleY));

  if (cleanSub) {
    const subSize = Math.round(20 * scale);
    ctx.fillStyle = darkText ? "#1d1a16" : "#f3ede0";
    ctx.shadowColor = darkText ? "transparent" : "rgba(0,0,0,.9)";
    ctx.shadowBlur = darkText ? 0 : 14 * scale;
    ctx.font = `500 ${subSize}px system-ui, sans-serif`;
    if ("letterSpacing" in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(6 * scale).toFixed(2)}px`;
    }
    ctx.fillText(cleanSub.toLocaleUpperCase(), 0, 48 * scaleY, Math.round(900 * scaleX));
  }
  ctx.restore();
}

/**
 * Recria fielmente as três composições de slides do documento HTML (`cinema`, `moldura`, `papel`),
 * adaptadas para qualquer proporção de vídeo (16:9, 9:16, 1:1) e qualidade de exportação.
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
  const motion = normalizeCinematicCameraMotion(options.motion);
  const direction = options.direction ?? "right";
  const alternating = options.sceneIndex % 2 === 1;
  const dir = alternating ? 1 - progress : progress;
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const scale = Math.min(scaleX, scaleY);
  const slideTime = Math.max(0, options.slideTime ?? progress * CINEMATIC_SLIDE_SECONDS);
  const useHtmlMode = options.presentationMode !== "loop";

  const eased = easeInOut(progress);
  const pulse = Math.sin(progress * Math.PI);
  const travelX = width * intensity * 0.12;
  const travelY = height * intensity * 0.10;
  let offsetX = 0;
  let offsetY = 0;
  let rotation = 0;
  let extraZoom = 1;
  if (motion === "tracking") {
    offsetX = (eased - 0.5) * travelX * (direction === "left" ? -1 : 1);
  }
  if (motion === "slide-zoom") {
    // A imagem entra pela direita, estabiliza no centro e só então avança em zoom.
    const arrival = easeInOut(clamp01(progress / 0.42));
    const approach = easeInOut(clamp01((progress - 0.42) / 0.58));
    offsetX = width * 0.52 * (1 - arrival);
    extraZoom = 1 + 0.24 * approach;
  }
  if (motion === "tilt") {
    offsetY = (eased - 0.5) * travelY * (direction === "up" ? -1 : 1);
    rotation = pulse * intensity * 0.018;
  }
  if (motion === "diagonal") {
    offsetX = (eased - 0.5) * travelX;
    offsetY = (eased - 0.5) * travelY;
  }

  if (motion === "tracking") extraZoom += pulse * intensity * 0.035;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (composition === "cinema") {
    const cinemaProgress = useHtmlMode
      ? progress
      : getAsymmetricCinemaZoomProgress(options.slideTime ?? progress * 8);
    const cinemaDir = alternating ? 1 - cinemaProgress : cinemaProgress;
    const focusX = motion === "slide-zoom" ? 0.5 : alternating ? 0.9 - 0.8 * cinemaProgress : 0.1 + 0.8 * cinemaProgress;
    const imageZoom = useHtmlMode
      ? (1.02 + 0.14 * speed * cinemaDir) * extraZoom
      : (1.02 + 0.035 * speed * cinemaProgress) * extraZoom;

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
    drawCinematicParticles(ctx, width, height, Math.max(0, options.particleTime ?? slideTime) * 4);
    if (options.title || options.subtitle) {
      drawSlideTitles(ctx, width, height, options.title || "", options.subtitle || "", slideTime, 70 * scaleX, height - 175 * scaleY, false);
    }
  } else if (composition === "moldura") {
    ctx.save();
    ctx.filter = "blur(18px) brightness(.3) grayscale(.7)";
    cover(ctx, image, imageWidth, imageHeight, -40 * scaleX, -40 * scaleY, width + 80 * scaleX, height + 80 * scaleY, 1.1, 0.5, 0.5);
    ctx.filter = "none";
    ctx.restore();
    vignette(ctx, width, height, 0.8);

    const frameMotion = useHtmlMode
      ? progress
      : smootherStep(clamp01(options.frameProgress ?? progress));
    // No novo movimento, a moldura fica estável: quem se desloca e avança é a pintura.
    const frameScale = motion === "slide-zoom" ? 0.94 : 0.9 + 0.08 * speed * frameMotion;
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
    if (motion === "slide-zoom") {
      // Entrada rápida pela direita (32% iniciais), seguida de avanço contínuo
      // da própria imagem. A moldura não cresce nem compete com o movimento.
      const arrival = 1 - Math.pow(1 - clamp01(progress / 0.32), 3);
      const pushIn = 1 - Math.pow(1 - clamp01(progress), 2);
      const imageZoom = 1.03 + 0.52 * pushIn;
      const imageOffsetX = frameWidth * 0.46 * (1 - arrival) - frameWidth * 0.045 * pushIn;
      const imageOffsetY = -frameHeight * 0.018 * pushIn;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, frameWidth, frameHeight);
      ctx.clip();
      ctx.translate(left + frameWidth / 2 + imageOffsetX, top + frameHeight / 2 + imageOffsetY);
      ctx.scale(imageZoom, imageZoom);
      cover(ctx, image, imageWidth, imageHeight, -frameWidth / 2, -frameHeight / 2, frameWidth, frameHeight, 1, 0.5, 0.48);
      ctx.restore();
    } else {
      const innerImageZoom = useHtmlMode
        ? (1.02 + 0.1 * speed * dir) * extraZoom
        : (1.02 + 0.14 * smootherStep(clamp01(options.imageZoomProgress ?? progress))) * extraZoom;
      cover(ctx, image, imageWidth, imageHeight, left, top, frameWidth, frameHeight, innerImageZoom, 0.5, 0.5);
    }
    ctx.restore();
    if (options.title || options.subtitle) {
      drawSlideTitles(ctx, width, height, options.title || "", options.subtitle || "", slideTime, 70 * scaleX, 80 * scaleY, false);
    }
  } else {
    ctx.fillStyle = "#f2f0ec";
    ctx.fillRect(0, 0, width, height);
    const paperScale = 0.92 + 0.055 * speed * progress;
    const paperWidth = 980 * scaleX * paperScale;
    const paperHeight = 540 * scaleY * paperScale;
    const angle = (alternating ? 1 : -1) * (0.05 - 0.012 * speed * progress);
    ctx.save();
    ctx.translate(width / 2 + (motion === "slide-zoom" ? offsetX * 0.25 : offsetX * 0.25), height / 2 - 10 * scaleY + offsetY * 0.25);
    ctx.rotate(angle + rotation * 0.25);
    ctx.shadowColor = "rgba(0,0,0,.28)";
    ctx.shadowBlur = 30 * scale;
    ctx.shadowOffsetY = 14 * scaleY;
    ctx.fillStyle = "#fff";
    ctx.fillRect(-paperWidth / 2 - 16 * scaleX, -paperHeight / 2 - 16 * scaleY, paperWidth + 32 * scaleX, paperHeight + 32 * scaleY);
    ctx.shadowColor = "transparent";
    cover(ctx, image, imageWidth, imageHeight, -paperWidth / 2, -paperHeight / 2, paperWidth, paperHeight, (1.01 + 0.08 * speed * dir) * extraZoom, 0.5, 0.5);
    ctx.restore();

    drawPaperCorners(ctx, width, height, scale, slideTime);
    if (options.title || options.subtitle) {
      drawSlideTitles(ctx, width, height, options.title || "", options.subtitle || "", slideTime, 90 * scaleX, height - 90 * scaleY, true);
    }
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

function drawFlare(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  y: number,
  cx: number,
  alpha: number
) {
  const scaleX = width / 1280;
  const scaleY = height / 720;
  const halfSpan = 500 * scaleX;
  const gr = ctx.createLinearGradient(cx - halfSpan, 0, cx + halfSpan, 0);
  gr.addColorStop(0, "rgba(120,170,255,0)");
  gr.addColorStop(0.5, `rgba(210,230,255,${alpha})`);
  gr.addColorStop(1, "rgba(120,170,255,0)");
  ctx.save();
  ctx.fillStyle = gr;
  ctx.fillRect(cx - halfSpan, y - 3 * scaleY, halfSpan * 2, 6 * scaleY);
  ctx.globalAlpha = 0.25;
  ctx.fillRect(cx - halfSpan, y - 16 * scaleY, halfSpan * 2, 32 * scaleY);
  ctx.restore();
}

/**
 * Transições cinematográficas exatas do documento HTML (`empurrar`, `circulo`, `dourado`, `feixe`).
 * Assume que o slide que sai já foi desenhado em `ctx` e o novo slide está em `incomingCanvas`.
 */
export function drawCinematicTransition(
  ctx: CanvasRenderingContext2D,
  incomingCanvas: CanvasImageSource,
  transition: CinematicSlideTransition,
  rawProgress: number
) {
  if (transition === "none") {
    ctx.drawImage(incomingCanvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
    return;
  }

  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const scaleX = width / 1280;
  const scale = Math.min(scaleX, height / 720);
  const p = clamp01(rawProgress);
  const e = easeInOut(p);

  ctx.save();
  if (transition === "empurrar") {
    ctx.drawImage(incomingCanvas, width * (1 - e), 0, width, height);
  } else if (transition === "circulo") {
    const maxRadius = Math.hypot(width / 2, height / 2) * 1.03;
    const radius = e * maxRadius;
    ctx.save();
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(incomingCanvas, 0, 0, width, height);
    ctx.restore();
    if (p < 1) {
      ctx.lineWidth = 14 * scale * (1 - e);
      ctx.strokeStyle = "#111";
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (transition === "dourado") {
    if (p > 0.5) {
      ctx.drawImage(incomingCanvas, 0, 0, width, height);
    }
    const cx = -500 * scaleX + e * (width + 1000 * scaleX);
    const alpha = Math.sin(Math.PI * p);
    const halfBeam = 450 * scaleX;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.transform(1, 0, 0.25, 1, -90 * scaleX, 0);
    const gr = ctx.createLinearGradient(cx - halfBeam, 0, cx + halfBeam, 0);
    gr.addColorStop(0, "rgba(255,190,70,0)");
    gr.addColorStop(0.5, `rgba(255,235,160,${alpha})`);
    gr.addColorStop(1, "rgba(255,190,70,0)");
    ctx.fillStyle = gr;
    ctx.fillRect(cx - halfBeam, 0, halfBeam * 2, height);
    ctx.restore();
  } else {
    // feixe: escurece, passa a linha de luz azul-prateada, revela
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, p * 2.2)})`;
    ctx.fillRect(0, 0, width, height);
    if (p > 0.5) {
      ctx.save();
      ctx.globalAlpha = easeInOut((p - 0.5) * 2);
      ctx.drawImage(incomingCanvas, 0, 0, width, height);
      ctx.restore();
    }
    drawFlare(
      ctx,
      width,
      height,
      height / 2,
      -300 * scaleX + e * (width + 600 * scaleX),
      Math.sin(Math.PI * p)
    );
  }
  ctx.restore();
}
