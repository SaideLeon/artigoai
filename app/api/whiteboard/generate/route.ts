import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import {
  generateArticleText,
  isProviderTimeoutError,
  normalizePlano,
} from "@/lib/ai-providers";
import {
  attachGuestQuotaCookie,
  enforceGenerationQuota,
} from "@/lib/usage-enforcement";
import {
  pickUserTextProvider,
  resolveUserRuntimeKeysForRequest,
} from "@/lib/user-api-keys";
import { WHITEBOARD_ICON_CATALOG } from "@/lib/whiteboard/catalog";
import {
  compileWhiteboardScenesToJs,
  normalizeAndValidateScenePlan,
} from "@/lib/whiteboard/scenes";
import {
  clampWordsToDuration,
  findSpeechPauses,
  type WhiteboardWord,
} from "@/lib/whiteboard/srt";

export const maxDuration = 60;

const WHITEBOARD_ELEMENT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING },
    t: { type: Type.NUMBER },
    d: { type: Type.NUMBER },
    text: { type: Type.STRING },
    label: { type: Type.STRING },
    x: { type: Type.INTEGER },
    y: { type: Type.INTEGER },
    w: { type: Type.INTEGER },
    h: { type: Type.INTEGER },
    x0: { type: Type.INTEGER },
    y0: { type: Type.INTEGER },
    x1: { type: Type.INTEGER },
    y1: { type: Type.INTEGER },
    x2: { type: Type.INTEGER },
    y2: { type: Type.INTEGER },
    t0: { type: Type.NUMBER },
    t1: { type: Type.NUMBER },
    size: { type: Type.INTEGER },
    radius: { type: Type.INTEGER },
    color: { type: Type.STRING },
    align: { type: Type.STRING },
    highlightWord: { type: Type.STRING },
    circleWord: { type: Type.STRING },
    name: { type: Type.STRING },
    icon: { type: Type.STRING },
    mood: { type: Type.STRING },
    who: { type: Type.STRING },
    rot: { type: Type.NUMBER },
    pulse: { type: Type.BOOLEAN },
    cx: { type: Type.INTEGER },
    cy: { type: Type.INTEGER },
    rx: { type: Type.INTEGER },
    ry: { type: Type.INTEGER },
    a0: { type: Type.NUMBER },
    a1: { type: Type.NUMBER },
    width: { type: Type.INTEGER },
    fill: { type: Type.STRING },
    pop: { type: Type.BOOLEAN },
    strokes: {
      type: Type.ARRAY,
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.ARRAY,
          items: { type: Type.INTEGER },
        },
      },
    },
  },
  required: ["kind"],
};

const WHITEBOARD_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    scenes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          startTime: { type: Type.NUMBER },
          elements: {
            type: Type.ARRAY,
            items: WHITEBOARD_ELEMENT_SCHEMA,
          },
        },
        required: ["label", "startTime", "elements"],
      },
    },
    transitions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    keywords: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    post: {
      type: Type.OBJECT,
      properties: {
        titulo: { type: Type.STRING },
        descricao: { type: Type.STRING },
        hashtags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ["titulo", "descricao", "hashtags"],
    },
  },
  required: ["scenes", "transitions", "keywords", "post"],
};


const WHITEBOARD_REVIEW_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    sceneReviews: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      sceneIndex: { type: Type.INTEGER }, status: { type: Type.STRING }, summary: { type: Type.STRING },
    }, required: ["sceneIndex", "status", "summary"] } },
    changes: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      sceneIndex: { type: Type.INTEGER }, action: { type: Type.STRING }, elementIndex: { type: Type.INTEGER },
      replacement: WHITEBOARD_ELEMENT_SCHEMA, reason: { type: Type.STRING },
    }, required: ["sceneIndex", "action", "reason"] } },
  },
  required: ["sceneReviews", "changes"],
};
type WhiteboardReviewReport = {
  sceneReviews: Array<{ sceneIndex: number; status: "approved" | "corrected" | "warning"; summary: string }>;
  correctedItems: number; appliedChanges: number; provider?: string; model?: string; status: "completed" | "skipped"; note?: string;
};
function extractJsonObject(rawText: string): Record<string, unknown> {
  const start = rawText.indexOf("{"), end = rawText.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("A IA não retornou JSON válido.");
  return JSON.parse(rawText.slice(start, end + 1)) as Record<string, unknown>;
}
function applyWhiteboardReviewChanges(plan: ReturnType<typeof normalizeAndValidateScenePlan>, rawChanges: unknown, durationSeconds: number, spokenWords: WhiteboardWord[]) {
  const draft = JSON.parse(JSON.stringify(plan)) as { scenes: Array<{ elements: unknown[] }> };
  let applied = 0;
  if (Array.isArray(rawChanges)) for (const raw of rawChanges.slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>, si = Number(c.sceneIndex);
    if (!Number.isInteger(si) || si < 0 || si >= draft.scenes.length) continue;
    const els = draft.scenes[si].elements, ei = Number(c.elementIndex);
    if (c.action === "remove" && Number.isInteger(ei) && ei >= 0 && ei < els.length) { els.splice(ei, 1); applied++; }
    else if (c.action === "replace" && Number.isInteger(ei) && ei >= 0 && ei < els.length && c.replacement && typeof c.replacement === "object") { els[ei] = c.replacement; applied++; }
    else if (c.action === "add" && c.replacement && typeof c.replacement === "object" && els.length < 14) { els.push(c.replacement); applied++; }
  }
  return { plan: applied ? normalizeAndValidateScenePlan(draft, durationSeconds, spokenWords) : plan, applied };
}

function buildCompactTimedWordsText(words: WhiteboardWord[]): string {
  if (words.length <= 360) {
    return words.map((w) => `${w.w}:${w.ini.toFixed(1)}`).join(" ");
  }
  const stride = Math.ceil(words.length / 360);
  return words
    .map((w, i) => (i % stride === 0 ? `${w.w}@${w.ini.toFixed(1)}` : w.w))
    .join(" ");
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      words?: unknown;
      durationSeconds?: unknown;
      topicHint?: unknown;
      idioma?: unknown;
      styleNotes?: unknown;
      plano?: unknown;
      sessionKey?: unknown;
    };

    const rawDuration = Number(body.durationSeconds);
    if (!Number.isFinite(rawDuration) || rawDuration < 2 || rawDuration > 600) {
      return NextResponse.json(
        {
          erro: "A duração do áudio deve estar entre 2 segundos e 10 minutos.",
        },
        { status: 400 }
      );
    }

    const rawWords = Array.isArray(body.words) ? body.words : [];
    const words: WhiteboardWord[] = clampWordsToDuration(
      rawWords
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === "object"))
        .map((w) => ({
          w: typeof w.w === "string" ? w.w : "",
          ini: Number(w.ini ?? 0),
          fim: Number(w.fim ?? 0),
        })),
      rawDuration
    );

    if (words.length === 0 || words.length > 2500) {
      return NextResponse.json(
        {
          erro: "Envie entre 1 e 2.500 palavras com tempos para gerar as cenas do vídeo.",
        },
        { status: 400 }
      );
    }

    const userRuntime = await resolveUserRuntimeKeysForRequest();
    const userTextProvider = pickUserTextProvider(userRuntime);
    const requestedPlano = normalizePlano(body.plano);

    const quotaDecision = userTextProvider
      ? null
      : await enforceGenerationQuota({
          req,
          requestedPlano,
          action: "article",
          sessionKey:
            typeof body.sessionKey === "string" ? body.sessionKey : undefined,
        });

    if (quotaDecision && !quotaDecision.allowed) {
      return NextResponse.json(
        {
          erro: quotaDecision.error,
          code: quotaDecision.code,
          quota: quotaDecision.snapshot,
        },
        { status: quotaDecision.status }
      );
    }

    const pauses = findSpeechPauses(words, 0.28);
    const timedWordsText = buildCompactTimedWordsText(words);
    const pausesText =
      pauses.length > 0
        ? pauses
            .slice(0, 26)
            .map(
              (p) =>
                `- ${p.start.toFixed(2)}s..${p.end.toFixed(2)}s (corte=${p.midpoint.toFixed(
                  2
                )}s${p.isSentenceEnd ? ", FIM" : ""}, após "${p.afterWord}")`
            )
            .join("\n")
        : "- Sem pausas longas; corte entre frases a cada 5-8s.";

    const iconListText = WHITEBOARD_ICON_CATALOG.map((i) => i.id).join(", ");
    const idioma =
      typeof body.idioma === "string" && body.idioma.trim()
        ? body.idioma.trim()
        : "Português (Brasil)";
    const topicHint =
      typeof body.topicHint === "string" && body.topicHint.trim()
        ? body.topicHint.trim().slice(0, 140)
        : "";
    const styleNotes =
      typeof body.styleNotes === "string" && body.styleNotes.trim()
        ? body.styleNotes.trim().slice(0, 300)
        : "";

    const targetScenesMin = Math.max(4, Math.min(12, Math.round(rawDuration / 6.0)));
    const targetScenesMax = Math.max(
      targetScenesMin + 2,
      Math.min(18, Math.round(rawDuration / 3.8))
    );

    const prompt = `Você é diretor sênior de motion graphics Whiteboard Doodle 9:16 (1080x1920), no estilo rico, vibrante e expressivo do Claude.
Gere um plano JSON altamente estilizado, colorido e 100% sincronizado palavra-a-palavra com a locução abaixo.

LOCUÇÃO (${rawDuration.toFixed(2)}s, ${idioma}, timestamps exatos em segundos):
"""
${timedWordsText}
"""

PAUSAS >= 0.28s (ótimos pontos médios para cortes startTime entre cenas):
${pausesText}
${topicHint ? `
Tema principal: "${topicHint}"` : ""}
${styleNotes ? `
Instruções visuais extras: ${styleNotes}` : ""}

REGRAS OBRIGATÓRIAS DE SINCRONIA, COR E ESTILIZAÇÃO:
1. ABERTURA INSTANTÂNEA & ZERO VAZIOS (CRÍTICO):
   - A Cena 0 começa em startTime = 0 e DEVE começar a desenhar EM t = 0.00..0.10s (ex.: gancho visual imediato com coinDrop/character/icon grande + título + sparkle), ANTES ou junto da 1ª palavra falada! Nunca deixe o início vazio.
   - Em TODAS as cenas seguintes, os primeiros itens começam logo em (startTime + 0.12s) e os últimos terminam ~0.3s antes do próximo corte.
   - NUNCA deixe mais de 1.8 segundos sem nenhum novo traço, ícone, seta, marca-texto, círculo, sticker ou ilustração correspondente ao que o narrador está dizendo naquele instante!
   - Use entre ${targetScenesMin} e ${targetScenesMax} cenas, com 6 a 10 elementos coordenados por cena (ritmo vivo e cinematográfico).

2. CORES VIVAS & MUDANÇA CONSTANTE DA CANETA:
   - Paleta disponível para "color": "BL" (azul #1E5BFF), "RD" (vermelho #FF2E3E), "G" (verde #16A34A), "OR" (laranja #F97316), "PR" (roxo #7C3AED), "TL" (turquesa #0EA5E9), "K" (preto).
   - ALTERNE cores vibrantes ("BL", "RD", "G", "OR", "PR", "TL") em ícones, setas, sublinhados, caixas, elipses, stickers e palavras-chave para que o lápis/caneta mude de cor visivelmente ao longo de todo o vídeo! Evite telas monocromáticas só em "K".

3. COMPOSIÇÃO RICA (ESTILO CLAUDE):
   - Área segura: x 95..985, y 220..1440 (legendas ocupam y=1500..1650).
   - Hierarquia visual por cena (sem sobrepor):
     * Topo (y 310..480): título curto impactante (56..118px) + "highlightWord" (marca-texto amarelo) ou "circleWord" (círculo vermelho) + "underline" colorido.
     * Centro herói (y 520..980): ícone grande (200..320px) ou personagem expressivo ("character", máx 2/cena) ou diagrama em fluxo ("icon" -> "arrow" -> "icon" -> "arrow" -> "icon") ou grade 2x2 ou comparação (esquerda vs direita com "crossOut" vs "certo") ou cartão com "box" (use fill suave ex: "rgba(219,234,254,0.65)").
     * Apoio (y 1040..1380): linhas ("row" alternando cores), balão de pensamento ("ellipse"), adesivo ("sticker"), faíscas ("sparkle"), ou CTA final ("box" com pulse=true + "text" + "cursor").

4. TIPOS DE ELEMENTOS ("kind"):
   - text: { kind:"text", t, d, text, x, y, size(48..120), color, align("c"|"l"), highlightWord?, circleWord? }
   - underline: { kind:"underline", t, d, x1, x2, y, color }
   - icon: { kind:"icon", name, t, d, x, y, size(140..340), color } -> name APENAS de: ${iconListText}
   - character: { kind:"character", mood("fw"|"ft"|"fi"|"fm"|"fs"), t, x, y, size(180..270), who } -> ex: "jovem.f", "adulto.m.oculos", "medico", "filosofo", "empresaria", "estudante"
   - arrow: { kind:"arrow", t, d, x1, y1, x2, y2, color }
   - coinDrop: { kind:"coinDrop", t, x, y, size }
   - sticker: { kind:"sticker", t, x, y, text(<=16 chars), color, rot(-0.25..0.25) }
   - sparkle: { kind:"sparkle", t, x, y, radius(30..75) }
   - cursor: { kind:"cursor", t0, t1, x0, y0, x1, y1 }
   - row: { kind:"row", icon, y, t, label(<=36 chars), color }
   - box: { kind:"box", t, d, x, y, w, h, color, pulse?, fill? }
   - crossOut: { kind:"crossOut", t, d, x1, y1, x2, y2, color }
   - ellipse: { kind:"ellipse", t, d, cx, cy, rx, ry, color, width?, fill?, pop? } -> ideal para balões de pensamento, halos de destaque ou círculos
   - path: { kind:"path", t, d, strokes:[[[x,y],...]], color, width?, fill?, pop? } -> traços livres para conexões, gráficos ou formas extras

5. TRANSIÇÕES & POST (${idioma}):
   - transitions: exatamente (scenes.length - 1) itens alternando "w", "z", "p".
   - keywords: 8 a 14 palavras-chave ditas na locução.
   - post: titulo (<=70 chars, sem hashtags), descricao (2-3 linhas fiéis à fala, sem hashtags), hashtags (8-12 minúsculas sem acento).

Responda APENAS com JSON válido seguindo o schema.`;

    const result = await generateArticleText(prompt, {
      responseSchema: WHITEBOARD_PLAN_SCHEMA, userProvider: userTextProvider,
      timeoutMs: 28_000, perAttemptTimeoutMs: 24_000, maxModelsToTry: 2,
    });
    const parsedRaw = extractJsonObject(result.text);
    let plan = normalizeAndValidateScenePlan(parsedRaw, rawDuration, words);
    let reviewReport: WhiteboardReviewReport = {
      sceneReviews: plan.scenes.map((scene, sceneIndex) => ({ sceneIndex, status: "warning", summary: "A revisão semântica ainda não foi concluída." })),
      correctedItems: 0, appliedChanges: 0, status: "skipped",
      note: "A revisão inteligente não pôde ser concluída; o storyboard original foi preservado.",
    };
    try {
      const sceneContext = plan.scenes.map((scene, sceneIndex) => {
        const nextStart = plan.scenes[sceneIndex + 1]?.startTime ?? rawDuration;
        const narration = words.filter(w => w.ini >= scene.startTime && w.ini < nextStart).map(w => w.w).join(" ");
        return { sceneIndex, label: scene.label, interval: [scene.startTime, nextStart], narration, elements: scene.elements };
      });
      const reviewPrompt = `Você é o SUPERVISOR SEMÂNTICO independente do diretor de vídeos Whiteboard.
Audite cada cena e cada elemento comparando-os com o trecho narrado no mesmo intervalo. JSON válido não significa cena correta.
LOCUÇÃO COM TEMPOS: ${timedWordsText}
CENAS, NARRAÇÃO E ELEMENTOS: ${JSON.stringify(sceneContext)}
CATÁLOGO DE ÍCONES PERMITIDOS: ${iconListText}
CRITÉRIOS:
- Julgue pelo significado da frase completa, não por palavra isolada.
- Ícones, personagens, expressões, textos, diagramas e objetos devem representar a mensagem narrada naquele intervalo.
- Remova metáforas confusas, elementos sem relação ou contraditórios; verifique se a ação/mood do personagem faz sentido.
- Verifique a ordem temporal; não antecipe conceitos ainda não narrados.
- Preserve setas, caixas e sublinhados úteis; não encha a tela.
- Se faltar ilustração essencial, adicione no máximo um elemento simples à cena.
- Não altere tempos, duração, locução, transições ou metadados. Use somente ícones permitidos.
- sceneReviews deve conter uma avaliação por cena: sceneIndex, status ("approved", "corrected" ou "warning") e resumo curto em português.
- changes contém SOMENTE correções necessárias. action="remove" usa elementIndex; "replace" substitui elementIndex pelo objeto replacement; "add" acrescenta replacement. Índices referem-se à ordem original dos elementos.
- Cada mudança exige reason. Máximo de 24 mudanças. Se tudo estiver adequado, changes=[].
Responda somente JSON conforme o schema.`;
      const rr = await generateArticleText(reviewPrompt, {
        responseSchema: WHITEBOARD_REVIEW_SCHEMA, userProvider: userTextProvider,
        timeoutMs: 17_000, perAttemptTimeoutMs: 15_000, maxModelsToTry: 1,
      });
      const rawReview = extractJsonObject(rr.text);
      const applied = applyWhiteboardReviewChanges(plan, rawReview.changes, rawDuration, words);
      plan = applied.plan;
      const reviews = Array.isArray(rawReview.sceneReviews) ? rawReview.sceneReviews : [];
      const mapped: Array<{ sceneIndex: number; status: "approved" | "corrected" | "warning"; summary: string }> = reviews.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object")).map((x): { sceneIndex: number; status: "approved" | "corrected" | "warning"; summary: string } => ({
        sceneIndex: Math.round(Number(x.sceneIndex)),
        status: (x.status === "corrected" || x.status === "warning" ? x.status : "approved") as "approved" | "corrected" | "warning",
        summary: typeof x.summary === "string" ? x.summary.slice(0, 220) : "Cena revisada.",
      }));
      reviewReport = {
        sceneReviews: plan.scenes.map((scene, sceneIndex) => mapped.find(x => x.sceneIndex === sceneIndex) ?? {
          sceneIndex, status: "warning" as const, summary: "O supervisor não devolveu avaliação para esta cena.",
        }),
        correctedItems: applied.applied, appliedChanges: applied.applied,
        provider: rr.provedor, model: rr.modelo, status: "completed",
      };
    } catch (reviewError) {
      reviewReport.note = reviewError instanceof Error
        ? `Revisão indisponível: ${reviewError.message.slice(0, 160)}. O plano original foi mantido.`
        : "Revisão indisponível; o plano original foi mantido.";
    }
    const scenesCode = compileWhiteboardScenesToJs(plan);

    const response = NextResponse.json({
      plan,
      scenesCode,
      provedor: result.provedor,
      modelo: result.modelo,
      usedOwnKey: Boolean(result.usedOwnKey),
      review: reviewReport,
      ...(quotaDecision && quotaDecision.allowed
        ? { quota: quotaDecision.snapshot }
        : {}),
    });

    return attachGuestQuotaCookie(
      response,
      quotaDecision && quotaDecision.allowed
        ? quotaDecision.updatedGuestCookieValue
        : undefined
    );
  } catch (e) {
    const isTimeout = isProviderTimeoutError(e);
    return NextResponse.json(
      {
        erro: isTimeout
          ? "A montagem das cenas demorou mais que o normal. Tente novamente agora (se o áudio for longo, prefira até 90s)."
          : e instanceof Error
          ? e.message
          : "Erro ao gerar roteiro visual das cenas whiteboard.",
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
