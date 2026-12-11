export type HybridPlanScene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "image";
  narration: string;
  visualGoal: string;
  kineticText: string;
  imagePrompt: string;
  transition: "cut" | "fade" | "wipe";
  reason: string;
};

export function isQuoteNarration(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/["“”«»]/.test(trimmed)) return true;
  return /\b(como disse|segundo|afirmou|escreveu|citou|dizia|nas palavras de|provérbio|ditado)\b/i.test(
    trimmed
  );
}

function buildFallbackKineticText(narration: string): string {
  const words = narration
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.slice(0, 4).join(" ").toLocaleUpperCase() || "DESTAQUE";
}

function buildFallbackImagePrompt(
  scene: HybridPlanScene,
  format: "vertical" | "horizontal" = "vertical"
): string {
  const base = (scene.visualGoal || scene.narration || "").trim();
  const orientation =
    format === "horizontal"
      ? "horizontal widescreen 16:9"
      : "vertical 9:16";
  return base
    ? `Fotografia cinematográfica ${orientation} representando: ${base}. Iluminação natural dramática, profundidade de campo, sem texto, sem letras, sem logótipos.`
    : `Fotografia cinematográfica ${orientation} atmosférica e realista, sem texto, sem letras, sem logótipos.`;
}

export function normalizeHybridScenes(
  inputScenes: HybridPlanScene[],
  duration: number,
  format: "vertical" | "horizontal" = "vertical"
): HybridPlanScene[] {
  if (!inputScenes.length) return [];

  const scenes = inputScenes
    .map((s) => ({ ...s }))
    .sort((a, b) => a.startTime - b.startTime);

  // 1. Primeiros segundos sempre em Kinetic Typography para prender atenção
  if (scenes.length >= 2) {
    const first = scenes[0];
    const firstDur = first.endTime - first.startTime;
    if (first.engine !== "kinetic") {
      if (firstDur > 6.5) {
        const splitAt = Number(
          Math.min(
            first.startTime + 4.0,
            first.startTime + firstDur * 0.4
          ).toFixed(2)
        );
        const words = first.narration.trim().split(/\s+/).filter(Boolean);
        const splitWordCount = Math.max(
          1,
          Math.min(words.length - 1, Math.round(words.length * 0.4))
        );
        const hookNarration = words.slice(0, splitWordCount).join(" ");
        const restNarration = words.slice(splitWordCount).join(" ");
        if (hookNarration && restNarration) {
          scenes.splice(
            0,
            1,
            {
              ...first,
              id: `${first.id}-hook`,
              endTime: splitAt,
              engine: "kinetic",
              narration: hookNarration,
              kineticText:
                first.kineticText || buildFallbackKineticText(hookNarration),
              imagePrompt: "",
              reason:
                "Abertura em tipografia cinética para captar atenção nos primeiros segundos.",
            },
            {
              ...first,
              startTime: splitAt,
              engine: "image",
              narration: restNarration,
              kineticText: "",
              imagePrompt:
                first.imagePrompt || buildFallbackImagePrompt(first, format),
            }
          );
        } else {
          first.engine = "kinetic";
          first.kineticText =
            first.kineticText || buildFallbackKineticText(first.narration);
          first.imagePrompt = "";
        }
      } else {
        first.engine = "kinetic";
        first.kineticText =
          first.kineticText || buildFallbackKineticText(first.narration);
        first.imagePrompt = "";
      }
    }
  }

  // 2. Citações devem aparecer em Kinetic Typography
  for (let i = 1; i < scenes.length; i++) {
    const scene = scenes[i];
    if (isQuoteNarration(scene.narration) && scene.engine !== "kinetic") {
      scene.engine = "kinetic";
      scene.kineticText =
        scene.kineticText || buildFallbackKineticText(scene.narration);
      scene.imagePrompt = "";
      scene.reason =
        scene.reason ||
        "Citação destacada com Kinetic Typography para dar ênfase.";
    }
  }

  // 3. Garantir que há sempre mais cenas de imagem do que cenas Kinetic
  let imageCount = scenes.filter((s) => s.engine === "image").length;
  let kineticCount = scenes.length - imageCount;

  if (scenes.length >= 3 && imageCount <= kineticCount) {
    // Primeiro converte cenas Kinetic que não sejam a abertura nem citações
    const nonQuoteCandidates = scenes
      .map((s, idx) => ({ s, idx, dur: s.endTime - s.startTime }))
      .filter(
        ({ s, idx }) =>
          idx > 0 && s.engine === "kinetic" && !isQuoteNarration(s.narration)
      )
      .sort((a, b) => b.dur - a.dur);

    for (const candidate of nonQuoteCandidates) {
      if (imageCount > kineticCount) break;
      candidate.s.engine = "image";
      candidate.s.imagePrompt =
        candidate.s.imagePrompt || buildFallbackImagePrompt(candidate.s, format);
      candidate.s.kineticText = "";
      imageCount++;
      kineticCount--;
    }

    // Caso ainda haja empate/excesso (ex.: vídeo só de citações), converte excedentes mais longas mantendo abertura + citações principais
    if (imageCount <= kineticCount) {
      const remainingCandidates = scenes
        .map((s, idx) => ({ s, idx, dur: s.endTime - s.startTime }))
        .filter(({ s, idx }) => idx > 0 && s.engine === "kinetic")
        .sort((a, b) => b.dur - a.dur);

      for (const candidate of remainingCandidates) {
        if (imageCount > kineticCount) break;
        candidate.s.engine = "image";
        candidate.s.imagePrompt =
          candidate.s.imagePrompt || buildFallbackImagePrompt(candidate.s, format);
        candidate.s.kineticText = "";
        imageCount++;
        kineticCount--;
      }
    }
  } else if (
    scenes.length === 2 &&
    scenes[0].engine === "kinetic" &&
    scenes[1].engine === "kinetic"
  ) {
    scenes[1].engine = "image";
    scenes[1].imagePrompt =
      scenes[1].imagePrompt || buildFallbackImagePrompt(scenes[1], format);
    scenes[1].kineticText = "";
  }

  // 4. Sanitizar campos obrigatórios por motor
  return scenes.map((scene) => {
    const startTime = Math.max(0, Math.min(duration, scene.startTime));
    const endTime = Math.max(startTime + 0.5, Math.min(duration, scene.endTime));
    if (scene.engine === "image") {
      return {
        ...scene,
        startTime,
        endTime,
        kineticText: "",
        imagePrompt:
          scene.imagePrompt.trim() || buildFallbackImagePrompt(scene, format),
      };
    }
    return {
      ...scene,
      startTime,
      endTime,
      kineticText:
        scene.kineticText.trim() || buildFallbackKineticText(scene.narration),
      imagePrompt: "",
    };
  });
}
