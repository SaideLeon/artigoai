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

function buildCompactTimedWordsText(words: WhiteboardWord[]): string {
  if (words.length <= 160) {
    return words.map((w) => `${w.w}:${w.ini.toFixed(1)}`).join(" ");
  }
  const stride = Math.ceil(words.length / 160);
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

    const targetScenesMin = Math.max(3, Math.min(9, Math.round(rawDuration / 8.5)));
    const targetScenesMax = Math.max(
      targetScenesMin + 1,
      Math.min(13, Math.round(rawDuration / 5.5))
    );

    const prompt = `Você é diretor sênior de animação Whiteboard Doodle 9:16 (1080x1920).
Gere um plano JSON enxuto, sincronizado e visualmente impactante para a locução abaixo.

LOCUÇÃO (${rawDuration.toFixed(2)}s, ${idioma}, timestamps em segundos):
"""
${timedWordsText}
"""

PAUSAS >= 0.28s (melhores pontos para startTime das cenas):
${pausesText}
${topicHint ? `\nTema: "${topicHint}"` : ""}
${styleNotes ? `\nEstilo visual: ${styleNotes}` : ""}

REGRAS:
1. CENAS ("scenes"):
   - Crie entre ${targetScenesMin} e ${targetScenesMax} cenas; use 3 a 5 elementos fortes por cena (evite excesso).
   - Cena 0 começa em startTime = 0. Cortes seguintes nos pontos médios das pausas.
   - Últimos itens terminam ~0.3s antes do corte; itens da nova cena iniciam em (startTime + 0.28s).
2. ÁREA SEGURA 9:16 (1080x1920):
   - x: 110..970, y: 240..1420 (legendas ficam em y=1500..1640).
   - Título/gancho no alto (y: 340..480), herói no centro (y: 540..980), apoio abaixo (y: 1080..1360). Sem sobreposição.
   - Cena 0: gancho rápido (text + icon/coinDrop/character). Cena final: se houver site/CTA, desenhe "box" (pulse=true) + "text" + "cursor".
3. TIPOS DE ELEMENTOS ("kind"):
   - text: { kind:"text", t, d, text, x, y, size(48..120), color("K"|"BL"|"RD"|"G"), align("c"|"l"), highlightWord?, circleWord? }
   - underline: { kind:"underline", t, d, x1, x2, y, color }
   - icon: { kind:"icon", name, t, d, x, y, size(140..320), color } -> name APENAS de: ${iconListText}
   - character: { kind:"character", mood("fw"|"ft"|"fi"|"fm"|"fs"), t, x, y, size(180..270), who } -> máx 2/cena (ex: "jovem.f", "adulto.m.oculos", "medico", "filosofo")
   - arrow: { kind:"arrow", t, d, x1, y1, x2, y2, color }
   - coinDrop: { kind:"coinDrop", t, x, y, size }
   - sticker: { kind:"sticker", t, x, y, text(<=16 chars), color, rot(-0.25..0.25) }
   - sparkle: { kind:"sparkle", t, x, y, radius(30..75) }
   - cursor: { kind:"cursor", t0, t1, x0, y0, x1, y1 }
   - row: { kind:"row", icon, y, t, label(<=36 chars) }
   - box: { kind:"box", t, d, x, y, w, h, color, pulse }
   - crossOut: { kind:"crossOut", t, d, x1, y1, x2, y2, color }
4. TRANSIÇÕES & POST (${idioma}):
   - transitions: exatamente (scenes.length - 1) itens alternando "w", "z", "p".
   - keywords: 6 a 12 palavras ditas na locução.
   - post: titulo (<=70 chars, sem hashtags), descricao (2-3 linhas fiéis à fala, sem hashtags), hashtags (8-12 minúsculas sem acento).

Responda APENAS com JSON válido seguindo o schema.`;

    const result = await generateArticleText(prompt, {
      responseSchema: WHITEBOARD_PLAN_SCHEMA,
      userProvider: userTextProvider,
      timeoutMs: 38_000,
      perAttemptTimeoutMs: 26_000,
      maxModelsToTry: 2,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/)?.[0];
    if (!jsonMatch) {
      throw new Error(
        "A IA não retornou um plano visual estruturado válido. Tente novamente."
      );
    }

    const parsedRaw = JSON.parse(jsonMatch) as unknown;
    const plan = normalizeAndValidateScenePlan(parsedRaw, rawDuration);
    const scenesCode = compileWhiteboardScenesToJs(plan);

    const response = NextResponse.json({
      plan,
      scenesCode,
      provedor: result.provedor,
      modelo: result.modelo,
      usedOwnKey: Boolean(result.usedOwnKey),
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
