import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import {
  generateArticleText,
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
    kind: {
      type: Type.STRING,
      description:
        "Tipo de elemento visual: text | underline | icon | character | arrow | coinDrop | sticker | sparkle | cursor | row | box | crossOut",
    },
    t: { type: Type.NUMBER, description: "Instante em segundos absolutos do vídeo" },
    d: { type: Type.NUMBER, description: "Duração do traçado em segundos (ex: 0.5)" },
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
    color: { type: Type.STRING, description: "K | BL | RD | G" },
    align: { type: Type.STRING, description: "c ou l" },
    highlightWord: { type: Type.STRING },
    circleWord: { type: Type.STRING },
    name: { type: Type.STRING, description: "Nome exato de um ícone do catálogo" },
    icon: { type: Type.STRING, description: "Nome do ícone para kind=row" },
    mood: { type: Type.STRING, description: "fw | ft | fi | fm | fs" },
    who: {
      type: Type.STRING,
      description:
        "Ex: adulto.m, jovem.f.oculos, idosa.escura, medica, filosofo, empresario",
    },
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
          label: {
            type: Type.STRING,
            description: "Título curto descrevendo a cena (ex: Gancho inicial, CTA final)",
          },
          startTime: {
            type: Type.NUMBER,
            description: "Início da cena em segundos absolutos (cena 0 = 0)",
          },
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
      items: { type: Type.STRING, description: "w | z | p" },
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
    const fullTranscript = words.map((w) => w.w).join(" ");
    const timedWordsText = words
      .map((w) => `${w.w}:${w.ini.toFixed(2)}`)
      .join(" ");
    const pausesText =
      pauses.length > 0
        ? pauses
            .map(
              (p) =>
                `- ${p.start.toFixed(2)}s -> ${p.end.toFixed(2)}s (corte ideal=${p.midpoint.toFixed(
                  2
                )}s${p.isSentenceEnd ? ", FIM DE FRASE" : ""}, após "${p.afterWord}")`
            )
            .join("\n")
        : "- Sem pausas longas detectadas; escolha pontos naturais entre frases a cada 4-8 segundos.";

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

    const targetScenesMin = Math.max(3, Math.min(18, Math.round(rawDuration / 6.5)));
    const targetScenesMax = Math.max(targetScenesMin + 2, Math.min(24, Math.round(rawDuration / 3.8)));

    const prompt = `Você é um diretor sênior de animação Whiteboard Doodle 9:16 (1080x1920 px, estilo mão desenhando no papel).

TRANSCRIÇÃO CORRIDA DA LOCUÇÃO (${rawDuration.toFixed(2)}s totais, idioma ${idioma}):
"""
${fullTranscript}
"""

PALAVRAS COM TEMPO EXATO DE INÍCIO (palavra:segundo):
"""
${timedWordsText}
"""

PAUSAS DETECTADAS >= 0.28s (melhores momentos para cortar entre cenas):
${pausesText}
${topicHint ? `\nTema principal informado: "${topicHint}"` : ""}
${styleNotes ? `\nPreferência de direção visual: ${styleNotes}` : ""}

REGRAS VISUAIS E DE SINCRONIZAÇÃO (SIGA RIGOROSAMENTE):
1. DURAÇÃO E CORTES ("scenes"):
   - Crie entre ${targetScenesMin} e ${targetScenesMax} cenas bem ritmadas.
   - A cena 0 SEMPRE começa em startTime = 0.
   - Os cortes seguintes (startTime) devem cair no ponto médio de pausas reais entre frases ou cláusulas, evitando cortar no meio de uma palavra.
   - Os últimos itens de uma cena terminam antes do corte (startTime da próxima cena - 0.3s); os itens da nova cena começam em (startTime + 0.28s) ou depois.
   - Ritmo dinâmico: algo novo aparece a cada 1.5s a 3.0s; cenas não ficam estáticas.

2. ÁREA SEGURA 9:16 (1080x1920):
   - Use SOMENTE x entre 110 e 970, e y entre 240 e 1420 (as legendas ocupam y=1500..1640 e botões das redes ficam abaixo).
   - Um elemento herói por cena: ícones grandes (size: 180 a 320), personagens (size: 200 a 280), texto curto (tamanhos 50 a 120; máximo ~5-7 palavras na tela por bloco).
   - Evite sobrepor textos e ícones no mesmo (x, y). Distribua bem: título no alto (y: 340..480), ilustração/personagem no centro (x: 340..720 ou esquerda/direita com seta, y: 540..980), reforço/conclusão abaixo (y: 1080..1360).

3. GANCHO E FECHO:
   - Primeiros 3 segundos (cena 0): comece com gancho forte (ex.: text impactante + icon ou coinDrop ou character + sparkle).
   - Cena final: se a locução citar site, link ou chamada para ação, desenhe uma "box" com pulse=true + "text" com o domínio/CTA + "cursor" clicando nela!

4. ELEMENTOS PERMITIDOS ("kind"):
   - "text": { kind:"text", t, d, text, x, y, size (48..130), color ("K"|"BL"|"RD"|"G"), align ("c"|"l"), highlightWord (opcional: uma palavra exata de "text" para marca-texto amarelo), circleWord (opcional: uma palavra exata de "text" para círculo vermelho) }
   - "underline": { kind:"underline", t, d, x1, x2, y, color }
   - "icon": { kind:"icon", name, t, d, x, y, size (120..360), color }. USE APENAS NOMES DESTA LISTA EXATA:
     ${iconListText}
   - "character": { kind:"character", mood ("fw"|"ft"|"fi"|"fm"|"fs"), t, x, y, size (170..290), who }.
     Máximo 2 personagens por cena! Use "who" descritivo com tokens separados por ponto quando combinar com a fala (ex: "jovem.f", "adulto.m.oculos", "idosa.escura", "medico", "filosofo", "empresario", "estudante"). Mantenha o mesmo protagonista consistente se ele reaparecer.
   - "arrow": { kind:"arrow", t, d, x1, y1, x2, y2, color }
   - "coinDrop": { kind:"coinDrop", t, x, y, size }
   - "sticker": { kind:"sticker", t, x, y, text (curto até 16 chars), color, rot (-0.25..0.25) }
   - "sparkle": { kind:"sparkle", t, x, y, radius (30..80) }
   - "cursor": { kind:"cursor", t0, t1, x0, y0, x1, y1 }
   - "row": { kind:"row", icon, y, t, label (até 36 chars) }
   - "box": { kind:"box", t, d, x, y, w, h, color, pulse }
   - "crossOut": { kind:"crossOut", t, d, x1, y1, x2, y2, color }

5. TRANSIÇÕES E PALAVRAS-CHAVE:
   - "transitions": array com exactamente (scenes.length - 1) itens alternando entre "w" (pano do apagador), "z" (zoom) e "p" (virada de página).
   - "keywords": 6 a 14 palavras-chave exatas ditas na locução que ficarão destacadas em azul nas legendas.

6. TEXTO DE POSTAGEM ("post" — para Reels / TikTok / YouTube Shorts no idioma ${idioma}):
   - "titulo": 1 linha, máximo 70 caracteres, começando pelo gancho principal (nunca "Vídeo sobre..."), sem hashtags, no máximo 1 emoji.
   - "descricao": 2 a 4 linhas curtas tiradas estritamente do que a locução disse (gancho + benefício + CTA), SEM hashtags no texto; se a fala mencionou site/link, inclua-o exatamente como falado.
   - "hashtags": 8 a 12 hashtags em minúsculas, sem acentos ou espaços (ex: "#dicas", "#shorts").

Responda APENAS com JSON válido seguindo o schema.`;

    const result = await generateArticleText(prompt, {
      responseSchema: WHITEBOARD_PLAN_SCHEMA,
      userProvider: userTextProvider,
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
    return NextResponse.json(
      {
        erro:
          e instanceof Error
            ? e.message
            : "Erro ao gerar roteiro visual das cenas whiteboard.",
      },
      { status: 500 }
    );
  }
}
