/**
 * Regras partilhadas para manter cada imagem fiel ao trecho de narração.
 * Usadas pelo planeador inicial, pelo planeador em blocos e pelo diretor manual.
 */
export const CONTEXTUAL_IMAGE_DIRECTION_RULES = [
  "FIDELIDADE AO QUE É DITO (REGRA PRIORITÁRIA): antes de escrever imagePrompt, interpreta o trecho literal de narration e identifica o sujeito principal, a ação, a situação, a época e o lugar quando estiverem explícitos ou forem claramente necessários.",
  "Correspondência concreta: se a narração mencionar uma pessoa, mostra uma pessoa; se mencionar uma criança, mostra uma criança; se mencionar um idoso, mostra uma pessoa idosa; se mencionar uma família, mostra uma família. Não substituas pessoas mencionadas por plantas, chávenas, livros, estradas ou objetos simbólicos.",
  "Ação e emoção: se o trecho falar de alguém a pensar, mostra uma pessoa em atitude de reflexão; se falar de alguém a sofrer, mostra uma pessoa numa situação humana coerente com esse sofrimento; se falar de ajuda, mostra pessoas a ajudarem-se. A postura, expressão e ação devem corresponder ao que está a ser dito.",
  "Época histórica: se a narração situar os acontecimentos na Antiguidade, antes de Cristo, no período bíblico ou noutra época histórica, representa pessoas com vestuário, arquitetura, objetos e ambiente historicamente plausíveis para esse período. Não uses roupa, edifícios, tecnologia ou objetos modernos nessas cenas.",
  "Não inventes detalhes históricos específicos que a narração não sustente. Quando a época estiver indicada mas a localização/cultura não estiver, usa uma representação antiga plausível e visualmente coerente, sem afirmar uma identidade histórica não mencionada.",
  "Abstração e simbolismo: para ideias abstratas, fé, esperança, passagem do tempo ou conceitos sem sujeito concreto, podes usar paisagens, natureza, objetos ou metáforas. O simbolismo deve esclarecer ou aprofundar a narração, nunca desviar o assunto principal.",
  "Proporção: não forces pessoas em todas as cenas. Escolhe o elemento visual que melhor corresponde ao trecho. Porém, quando a narração descreve experiências humanas, pessoas devem ser o foco visual principal, não apenas silhuetas distantes ou elementos decorativos.",
  "Continuidade: mantém coerência de época, personagens, vestuário, cenário e aparência entre cenas consecutivas que pertencem ao mesmo acontecimento. Evita trocar inexplicavelmente a idade, identidade visual ou contexto.",
  "Teste antes de finalizar: pergunta se alguém que apenas vê a imagem consegue perceber a que parte da narração ela corresponde. Se a relação for vaga, genérica ou apenas estética, reescreve imagePrompt para ficar mais específico.",
  "Cada imagePrompt deve descrever o sujeito principal, ação, cenário e detalhes visuais relevantes. Não basta escrever apenas emoções genéricas como tristeza, esperança ou sofrimento."
].join("\n");

export type HybridPlanScene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "image";
  narration: string;
  visualGoal: string;
  kineticText: string;
  imagePrompt: string;
  imageComposition?: "cinema" | "moldura" | "papel";
  slideTransition?: "none" | "feixe" | "dourado" | "empurrar" | "circulo";
  cameraMotion?: "zoom" | "tilt" | "tracking" | "diagonal" | "parallax" | "light-sweep";
  cameraDirection?: "left" | "right" | "up" | "down" | "diagonal";
  cameraIntensity?: number;
  environmentEffect?: "none" | "rain" | "snow" | "smoke";
  environmentIntensity?: number;
  transition: "cut" | "fade" | "wipe";
  reason: string;
};

export function isQuoteNarration(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // Citações literais delimitadas por aspas, incluindo aspas tipográficas.
  if (/["“”«»„‟]/.test(trimmed)) return true;

  // Atribuições explícitas de citações diretas.
  if (/\b(como disse|segundo|afirmou|escreveu|citou|nas palavras de|citação direta|disse:|declarou:|ensinou:|respondeu:)\b/i.test(trimmed)) return true;

  // Referências bíblicas explícitas (ex.: João 3:16, 1 Coríntios capítulo 13 versículo 4).
  const bibleBook = /\b(?:G[eê]nesis|[ÊE]xodo|Lev[ií]tico|N[uú]meros|Deuteron[oô]mio|Josu[eé]|Ju[ií]zes|Rute|1\s*Samuel|2\s*Samuel|1\s*Reis|2\s*Reis|1\s*Cr[oô]nicas|2\s*Cr[oô]nicas|Esdras|Neemias|Ester|J[oó]|Salmos?|Prov[eé]rbios|Eclesiastes|Cantares|Isa[ií]as|Jeremias|Lamenta[cç][oõ]es|Ezequiel|Daniel|Oseias|Joel|Am[oó]s|Obadias|Jonas|Miqueias|Naum|Habacuque|Sofonias|Ageu|Zacarias|Malaquias|Mateus|Marcos|Lucas|Jo[aã]o|Atos|Romanos|1\s*Cor[ií]ntios|2\s*Cor[ií]ntios|G[aá]latas|Ef[eé]sios|Filipenses|Colossenses|1\s*Tessalonicenses|2\s*Tessalonicenses|1\s*Tim[oó]teo|2\s*Tim[oó]teo|Tito|Filemom|Hebreus|Tiago|1\s*Pedro|2\s*Pedro|1\s*Jo[aã]o|2\s*Jo[aã]o|3\s*Jo[aã]o|Judas|Apocalipse)\b/i;
  const hasBibleReference = bibleBook.test(trimmed) && /\b(?:\d{1,3}\s*[:：]\s*\d{1,3}|cap[ií]tulo\s+\d+.*vers[ií]culo\s+\d+|\d+\s+vers[ií]culo\s+\d+)\b/i.test(trimmed);
  if (hasBibleReference) return true;

  return false;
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
  format: "vertical" | "horizontal" | "square" = "vertical"
): string {
  const base = (scene.visualGoal || scene.narration || "").trim();
  const orientation =
    format === "horizontal"
      ? "horizontal widescreen 16:9"
      : format === "square"
      ? "quadrado 1:1"
      : "vertical 9:16";
  return base
    ? `Fotografia cinematográfica ${orientation} representando: ${base}. Iluminação natural dramática, profundidade de campo, sem texto, sem letras, sem logótipos.`
    : `Fotografia cinematográfica ${orientation} atmosférica e realista, sem texto, sem letras, sem logótipos.`;
}

export function normalizeHybridScenes(
  inputScenes: HybridPlanScene[],
  duration: number,
  format: "vertical" | "horizontal" | "square" = "vertical"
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

  // 2. Citações diretas e referências bíblicas devem aparecer em Kinetic Typography
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (isQuoteNarration(scene.narration) && scene.engine !== "kinetic") {
      scene.engine = "kinetic";
      scene.kineticText = scene.narration.trim();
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

    // Nunca converter abertura ou citações literais para imagem apenas para forçar a maioria.
    // O planeador deve criar cenas IMAGE suficientes para manter o vídeo maioritariamente cinematográfico.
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
        cameraMotion: (scene.cameraMotion as string) === "pan" || (scene.cameraMotion as string) === "rack-focus" ? "zoom" : scene.cameraMotion || "zoom",
        cameraDirection: scene.cameraDirection || "right",
        cameraIntensity: Math.max(0.15, Math.min(0.65, Number(scene.cameraIntensity) || 0.3)),
        environmentEffect: (scene.environmentEffect as string) === "dust" || (scene.environmentEffect as string) === "fog" ? "none" : scene.environmentEffect || "none",
        environmentIntensity: Math.max(0, Math.min(0.5, Number(scene.environmentIntensity) || 0)),
      };
    }
    return {
      ...scene,
      startTime,
      endTime,
      kineticText:
        scene.kineticText.trim() || buildFallbackKineticText(scene.narration),
      imagePrompt: "",
      cameraMotion: undefined,
      environmentEffect: "none",
      environmentIntensity: 0,
    };
  });
}
