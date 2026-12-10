import { readFile } from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  formatGeminiError,
  generateArticleText,
  getGeminiBetaClient,
} from "@/lib/ai-providers";
import {
  GEMINI_TTS_MODELS,
  GEMINI_TTS_VOICES,
  OFFICIAL_COURSE_MODULES,
  TTS_STYLE_PRESETS,
  YOUTUBE_LEAD_PRESETS,
  estimateSpeechSeconds,
  formatDurationMmSs,
  sanitizeForTtsNarration,
  splitTextForTts,
  type CourseModuleBlueprint,
  type GeminiTtsModelId,
  type GeminiTtsVoiceName,
  type GeneratedYoutubeScript,
  type LeadGoalPreset,
  type ScriptCreationMode,
  type ScriptEnhanceAction,
  type ScriptSceneCue,
  type VideoDurationPreset,
} from "@/lib/admin-scripts-shared";

export {
  GEMINI_TTS_MODELS,
  GEMINI_TTS_VOICES,
  OFFICIAL_COURSE_MODULES,
  TTS_STYLE_PRESETS,
  YOUTUBE_LEAD_PRESETS,
  estimateSpeechSeconds,
  formatDurationMmSs,
  sanitizeForTtsNarration,
  splitTextForTts,
  type CourseModuleBlueprint,
  type GeminiTtsModelId,
  type GeminiTtsVoiceName,
  type GeneratedYoutubeScript,
  type LeadGoalPreset,
  type ScriptCreationMode,
  type ScriptEnhanceAction,
  type ScriptSceneCue,
  type VideoDurationPreset,
};

const SCRIPT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    tituloModulo: { type: Type.STRING },
    resumoAula: { type: Type.STRING },
    hookInicial: { type: Type.STRING },
    cenasGravacao: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          ordem: { type: Type.INTEGER },
          tempoEstimado: { type: Type.STRING },
          telaRota: { type: Type.STRING },
          acaoNaTela: { type: Type.STRING },
          locucao: { type: Type.STRING },
        },
        required: [
          "ordem",
          "tempoEstimado",
          "telaRota",
          "acaoNaTela",
          "locucao",
        ],
      },
    },
    textoNarracaoPuro: { type: Type.STRING },
    titulosYoutube: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    descricaoYoutube: { type: Type.STRING },
    comentarioFixado: { type: Type.STRING },
    tagsYoutube: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    "tituloModulo",
    "resumoAula",
    "hookInicial",
    "cenasGravacao",
    "textoNarracaoPuro",
    "titulosYoutube",
    "descricaoYoutube",
    "comentarioFixado",
    "tagsYoutube",
  ],
};

export async function loadPlatformLlmsContext(): Promise<string> {
  try {
    const filePath = path.join(process.cwd(), "public", "llms.txt");
    const content = await readFile(filePath, "utf8");
    return content.slice(0, 26000);
  } catch {
    return [
      "Mulebi (https://criador.artificializar.site): gerador de artigos para blogs com IA.",
      "Rotas: / (landing), /studio (estúdio principal), /mascote (Mulébi 3D), /parceiro.",
      "Funcionalidades: Sugestão com IA, até 5 links primários, Narração por Voz (Groq Whisper + Gemini), 6 estilos de imagem (NVIDIA FLUX.3 Klein 1344x768 retangular 16:9), Editor com pré-visualização de imagem e regeneração, Auditoria SEO, Baixar HTML limpo.",
      "Planos Cakto BRL: Grátis (2 artigos/mês, 14 imagens), Starter (R$ 34,90/mês, 14 artigos, 98 imagens), Pro (R$ 94,90/mês, 33 artigos, 231 imagens), Agência (R$ 149,90/mês, 48 artigos, 336 imagens).",
    ].join("\n");
  }
}

export type GenerateAdminScriptInput = {
  modo: ScriptCreationMode;
  numeroModulo?: number;
  tituloModulo?: string;
  tema?: string;
  ditadoBruto?: string;
  objetivoConversao?: LeadGoalPreset;
  duracao?: VideoDurationPreset;
  tomLocucao?: string;
  idioma?: string;
  linkDestino?: string;
  notasAdmin?: string;
};

function describeDurationTarget(duracao: VideoDurationPreset): {
  label: string;
  wordRange: string;
  sceneRange: string;
} {
  if (duracao === "short_60s") {
    return {
      label: "Curto / YouTube Shorts (45 a 60 segundos)",
      wordRange: "120 a 160 palavras faladas",
      sceneRange: "3 a 4 cenas rápidas",
    };
  }
  if (duracao === "completo_8_12m") {
    return {
      label: "Aula / Tutorial Completo (6 a 10 minutos)",
      wordRange: "750 a 1.150 palavras faladas",
      sceneRange: "7 a 10 cenas detalhadas",
    };
  }
  return {
    label: "Vídeo Direto YouTube (3 a 5 minutos)",
    wordRange: "420 a 680 palavras faladas",
    sceneRange: "5 a 7 cenas bem sincronizadas",
  };
}

function describeConversionGoal(goal: LeadGoalPreset, linkDestino: string): string {
  switch (goal) {
    case "assinatura_planos":
      return `Converter espectadores interessados em escala editorial para conhecer os planos Starter (R$ 34,90/mês), Pro (R$ 94,90/mês) ou Agência (R$ 149,90/mês) no site ${linkDestino}.`;
    case "programa_parceiros":
      return `Apresentar o sistema e convidar criadores/afiliados a conhecer o Mulebi e o Programa de Parceiros (comissões recorrentes de 20% a 35% sobre planos pagos) através de ${linkDestino}.`;
    case "teste_gratis_studio":
    default:
      return `Captar leads levando o espectador a acessar ${linkDestino} e testar o estúdio gratuitamente sem precisar de cartão de crédito (2 artigos grátis por mês).`;
  }
}

function parseStructuredScriptResponse(
  rawText: string,
  fallbackMeta: {
    id?: string;
    modo: ScriptCreationMode;
    numeroModulo?: number;
    tituloFallback: string;
    idioma: string;
    duracao: VideoDurationPreset;
    modeloTexto: string;
    criadoEm?: string;
  }
): GeneratedYoutubeScript {
  const jsonMatch = rawText.match(/\{[\s\S]*\}/)?.[0];
  if (!jsonMatch) {
    throw new Error(
      "O modelo não retornou um roteiro estruturado válido. Tente novamente."
    );
  }

  const parsed = JSON.parse(jsonMatch) as Partial<GeneratedYoutubeScript>;

  const cenasRaw = Array.isArray(parsed.cenasGravacao)
    ? parsed.cenasGravacao
    : [];
  const cenasGravacao: ScriptSceneCue[] = cenasRaw.map((cena, idx) => ({
    ordem:
      typeof cena?.ordem === "number" && Number.isFinite(cena.ordem)
        ? cena.ordem
        : idx + 1,
    tempoEstimado:
      typeof cena?.tempoEstimado === "string" && cena.tempoEstimado.trim()
        ? cena.tempoEstimado.trim()
        : `Cena ${idx + 1}`,
    telaRota:
      typeof cena?.telaRota === "string" && cena.telaRota.trim()
        ? cena.telaRota.trim()
        : "/studio",
    acaoNaTela:
      typeof cena?.acaoNaTela === "string" && cena.acaoNaTela.trim()
        ? cena.acaoNaTela.trim()
        : "Mostrar painel correspondente na tela",
    locucao: sanitizeForTtsNarration(
      typeof cena?.locucao === "string" ? cena.locucao : ""
    ),
  }));

  const rawNarracao =
    typeof parsed.textoNarracaoPuro === "string" &&
    parsed.textoNarracaoPuro.trim()
      ? parsed.textoNarracaoPuro
      : cenasGravacao
          .map((c) => c.locucao)
          .filter(Boolean)
          .join("\n\n");

  const textoNarracaoPuro = sanitizeForTtsNarration(rawNarracao);

  return {
    id:
      fallbackMeta.id ??
      `scr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    modo: fallbackMeta.modo,
    numeroModulo:
      fallbackMeta.modo === "curso_modulo"
        ? fallbackMeta.numeroModulo
        : undefined,
    tituloModulo:
      typeof parsed.tituloModulo === "string" && parsed.tituloModulo.trim()
        ? parsed.tituloModulo.trim()
        : fallbackMeta.tituloFallback,
    resumoAula:
      typeof parsed.resumoAula === "string" ? parsed.resumoAula.trim() : "",
    hookInicial:
      typeof parsed.hookInicial === "string"
        ? sanitizeForTtsNarration(parsed.hookInicial)
        : "",
    cenasGravacao,
    textoNarracaoPuro,
    titulosYoutube: Array.isArray(parsed.titulosYoutube)
      ? parsed.titulosYoutube
          .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
          .slice(0, 5)
      : [fallbackMeta.tituloFallback],
    descricaoYoutube:
      typeof parsed.descricaoYoutube === "string"
        ? parsed.descricaoYoutube.trim()
        : "",
    comentarioFixado:
      typeof parsed.comentarioFixado === "string"
        ? parsed.comentarioFixado.trim()
        : "",
    tagsYoutube: Array.isArray(parsed.tagsYoutube)
      ? parsed.tagsYoutube
          .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
          .slice(0, 15)
      : ["mulebi", "gerador de artigos", "blog com ia"],
    idioma: fallbackMeta.idioma,
    duracao: fallbackMeta.duracao,
    criadoEm: fallbackMeta.criadoEm ?? new Date().toISOString(),
    modeloTexto: fallbackMeta.modeloTexto,
  };
}

export async function generateAdminYoutubeScript(
  input: GenerateAdminScriptInput
): Promise<GeneratedYoutubeScript> {
  const llmsDoc = await loadPlatformLlmsContext();
  const modo: ScriptCreationMode =
    input.modo === "curso_modulo"
      ? "curso_modulo"
      : input.modo === "ditado_livre"
      ? "ditado_livre"
      : "video_leads";
  const duracao: VideoDurationPreset =
    input.duracao === "short_60s" ||
    input.duracao === "completo_8_12m" ||
    input.duracao === "direto_3_5m"
      ? input.duracao
      : modo === "curso_modulo"
      ? "completo_8_12m"
      : "direto_3_5m";

  const idioma = input.idioma?.trim() || "Português (Brasil)";
  const tomLocucao =
    input.tomLocucao?.trim() || "Didático, claro e envolvente";
  const linkDestino =
    input.linkDestino?.trim() || "https://criador.artificializar.site";
  const objetivoConversao: LeadGoalPreset =
    input.objetivoConversao === "assinatura_planos" ||
    input.objetivoConversao === "programa_parceiros"
      ? input.objetivoConversao
      : "teste_gratis_studio";

  const moduleBlueprint =
    modo === "curso_modulo"
      ? OFFICIAL_COURSE_MODULES.find((m) => m.numero === input.numeroModulo) ??
        null
      : null;

  const tituloBase =
    input.tituloModulo?.trim() ||
    moduleBlueprint?.titulo ||
    input.tema?.trim() ||
    (modo === "ditado_livre"
      ? "Roteiro Organizado a partir do Ditado do Administrador"
      : "Como usar o Mulebi para criar artigos completos com IA");

  const durSpec = describeDurationTarget(duracao);
  const convSpec = describeConversionGoal(objetivoConversao, linkDestino);
  const ditadoBruto = input.ditadoBruto?.trim() || "";

  if (modo === "ditado_livre" && ditadoBruto.length < 8) {
    throw new Error(
      "Escreva ou dite suas ideias livremente (mínimo 8 caracteres) para o Gemini organizar o roteiro."
    );
  }

  const modeObjectiveBlock =
    modo === "ditado_livre"
      ? `MODO: ORGANIZAÇÃO DE DITADO LIVRE E DESORGANIZADO DO ADMINISTRADOR
O administrador ditou/escreveu ideias livremente sem organização abaixo:
"""
${ditadoBruto}
"""
SUA TAREFA NO MODO DITADO LIVRE:
- Leia todo o ditado bruto com atenção, preservando as ideias centrais, o ângulo e a intenção original do administrador.
- REMOVA inconsistências, contradições, frases soltas inacabadas, vícios de fala ("tipo", "né", "então", "aí", "quer dizer") e ideias repetidas.
- Se o ditado mencionar recursos ou planos do Mulebi de forma imprecisa, alinhe com os fatos reais da documentação sem inventar funções.
- Reordene os pontos em sequência lógica, clara e envolvente para gravação de áudio e vídeo.`
      : modo === "curso_modulo"
      ? "MODO: MÓDULO DE CURSO BEM ROTEIRIZADO PARA YOUTUBE (explicando exatamente como o sistema funciona na prática, tela por tela)"
      : "MODO: VÍDEO DE CAPTAÇÃO DE LEADS E TRÁFEGO NO YOUTUBE (apresentar dor real -> demonstração em gravação de tela -> convite forte para acessar o site)";

  const prompt = `Você é um roteirista sênior de YouTube, diretor de screencast e designer de locução para áudio criando material oficial para o administrador da plataforma Mulebi.

DOCUMENTAÇÃO REAL E COMPLETA DO SISTEMA (use exclusivamente estes fatos, rotas, botões, preços e regras quando citar o Mulebi — NUNCA invente botões ou recursos que não existam):
"""
${llmsDoc}
"""

OBJETIVO DESTA GERAÇÃO:
${modeObjectiveBlock}
${
  moduleBlueprint
    ? `- Módulo Oficial Selecionado: Módulo ${moduleBlueprint.numero} — ${moduleBlueprint.titulo}\n- Foco de tela sugerido: ${moduleBlueprint.focoTela}\n- Objetivo pedagógico: ${moduleBlueprint.objetivo}`
    : ""
}
- Tema / Título de trabalho: "${tituloBase}"
- Idioma da locução e do texto: ${idioma}
- Estilo / Tom da fala: ${tomLocucao}
- Duração alvo: ${durSpec.label} (${durSpec.wordRange}, dividido em ${durSpec.sceneRange})
- Meta de conversão / Captação de leads: ${convSpec}
${input.notasAdmin?.trim() ? `- Instruções adicionais do administrador: ${input.notasAdmin.trim()}` : ""}

REGRAS CRÍTICAS DE QUALIDADE DO ROTEIRO PARA CRIAÇÃO DE ÁUDIO:
1. ENQUADRAMENTO EXPLÍCITO "NESTE VÍDEO":
   - O roteiro será narrado para gerar áudio de um vídeo. Por isso, situe o espectador de forma direta e cristalina usando a expressão "neste vídeo" (ex.: "Neste vídeo você vai aprender...", "Aqui neste vídeo eu te mostro na prática...", "Neste vídeo vamos ver passo a passo..."), no idioma solicitado (${idioma}).
   - EVITE expressões vagas ou de texto escrito (como "neste tutorial escrito", "nesta página abaixo", "neste módulo de texto"). Deixe sempre óbvio para quem apenas ouve o áudio que ele está acompanhando o que acontece neste vídeo.
2. CLAREZA E LIMPEZA PARA SÍNTESE DE VOZ (TTS):
   - Zero repetições desnecessárias, zero contradições e zero frases confusas.
   - Use frases diretas, naturais para falar em voz alta, com vírgulas e pontos finais bem posicionados para a IA de áudio respirar com naturalidade.
3. Cada cena em "cenasGravacao" representa um trecho cronológico da gravação:
   - "ordem": número inteiro sequencial (1, 2, 3...).
   - "tempoEstimado": faixa clara (ex.: "0:00 - 0:25").
   - "telaRota": qual página/aba/painel exato mostrar na tela (ex.: "/studio -> Painel esquerdo -> Links de Referência").
   - "acaoNaTela": o movimento exato do cursor, preenchimento ou clique a ser gravado.
   - "locucao": texto exato que será falado durante essa cena.
4. "textoNarracaoPuro" DEVE ser a junção fluida, contínua e limpa de TODA a fala do vídeo ("hookInicial" + todas as locuções das cenas em sequência contínua, sem repetir ideias do hook na cena 1), escrita em parágrafos limpos para ser colada diretamente em um modelo de IA de geração de áudio (TTS):
   - PROIBIDO incluir colchetes [...], parênteses de direção cênica, marcações Markdown (#, **, *), bullet points ou timestamps dentro de "textoNarracaoPuro".
   - Ao citar o site na fala, diga de forma natural (ex.: "acesse o link na descrição para testar no site do Mulebi").
5. O vídeo precisa funcionar como canal de aquisição de leads no YouTube:
   - Hook inicial forte prendendo a atenção nos primeiros segundos já deixando claro o que será mostrado neste vídeo.
   - Demonstração visual honesta e precisa.
   - CTA claro no final levando o espectador a clicar no link da descrição (${linkDestino}) e conhecer o site.
6. No pacote YouTube SEO:
   - "titulosYoutube": 3 variações fortes de título para YouTube (atraentes e otimizadas para busca).
   - "descricaoYoutube": descrição pronta para YouTube contendo resumo, capítulos baseados nas cenas e chamada clara com o link ${linkDestino}.
   - "comentarioFixado": comentário pronto para fixar no topo do vídeo convidando a acessar o site.
   - "tagsYoutube": 8 a 12 tags relevantes para YouTube SEO.

Responda APENAS com JSON válido seguindo o schema.`;

  const result = await generateArticleText(prompt, {
    responseSchema: SCRIPT_SCHEMA,
  });

  return parseStructuredScriptResponse(result.text, {
    modo,
    numeroModulo:
      modo === "curso_modulo"
        ? input.numeroModulo ?? moduleBlueprint?.numero
        : undefined,
    tituloFallback: tituloBase,
    idioma,
    duracao,
    modeloTexto: result.modelo,
  });
}

export async function enhanceAdminScript(input: {
  script: GeneratedYoutubeScript;
  acao: ScriptEnhanceAction;
  acrescimoTexto?: string;
}): Promise<GeneratedYoutubeScript> {
  const llmsDoc = await loadPlatformLlmsContext();
  const acao: ScriptEnhanceAction =
    input.acao === "acrescentar" ? "acrescentar" : "melhorar";
  const acrescimo = input.acrescimoTexto?.trim() || "";

  if (acao === "acrescentar" && acrescimo.length < 3) {
    throw new Error(
      "Informe ou dite o que deseja acrescentar ao roteiro."
    );
  }

  const cenasAtuaisTexto = input.script.cenasGravacao
    .map(
      (c) =>
        `Cena ${c.ordem} (${c.tempoEstimado}) [${c.telaRota}] | Tela: ${c.acaoNaTela} | Locução: ${c.locucao}`
    )
    .join("\n");

  const prompt = `Você é um editor-chefe de roteiros para criação de áudio e vídeos do administrador do Mulebi.

DOCUMENTAÇÃO REAL DO SISTEMA (para manter precisão técnica caso o Mulebi seja citado):
"""
${llmsDoc}
"""

ROTEIRO ATUAL A SER REVISADO:
- Título: ${input.script.tituloModulo}
- Idioma: ${input.script.idioma}
- Hook atual: ${input.script.hookInicial}
- Texto completo atual para áudio:
"""
${input.script.textoNarracaoPuro}
"""
- Cenas atuais:
"""
${cenasAtuaisTexto}
"""

AÇÃO SOLICITADA: ${
    acao === "acrescentar"
      ? `ACRESCENTAR E INTEGRAR NOVO CONTEÚDO AO ROTEIRO\nO administrador pediu para acrescentar/ditar este novo trecho ou instrução (pode estar desorganizado):\n"""\n${acrescimo}\n"""\nIntegre essas novas ideias no lugar mais lógico do roteiro, harmonizando com o texto existente sem repetir informações e sem criar contradições.`
      : `MELHORAR, LIMPAR E APERFEIÇOAR O ROTEIRO ATUAL\nElimine qualquer repetição, redundância ou inconsistência entre parágrafos/cenas, deixe as frases ainda mais naturais e fluidas para geração de áudio (TTS), fortaleça o hook e o CTA final.`
  }

REGRAS OBRIGATÓRIAS:
1. O roteiro DEVE usar o enquadramento claro "neste vídeo" (ex.: "Neste vídeo...", "Aqui neste vídeo...") no idioma ${input.script.idioma}, deixando perfeitamente claro para quem ouve o áudio o que está sendo apresentado.
2. "textoNarracaoPuro" deve continuar 100% limpo para colar em IA de áudio (sem colchetes, sem markdown, sem timestamps, sem bullets e sem repetir o hook na cena 1).
3. Atualize também "cenasGravacao", "hookInicial", "resumoAula" e os campos de YouTube ("titulosYoutube", "descricaoYoutube", "comentarioFixado", "tagsYoutube") para refletir perfeitamente a nova versão do roteiro.

Responda APENAS com JSON válido seguindo o schema.`;

  const result = await generateArticleText(prompt, {
    responseSchema: SCRIPT_SCHEMA,
  });

  return parseStructuredScriptResponse(result.text, {
    id: input.script.id,
    modo: input.script.modo,
    numeroModulo: input.script.numeroModulo,
    tituloFallback: input.script.tituloModulo,
    idioma: input.script.idioma,
    duracao: input.script.duracao,
    modeloTexto: result.modelo,
    criadoEm: input.script.criadoEm,
  });
}

function extractWavPcmPayload(wavBuffer: Buffer): {
  header: Buffer;
  pcmData: Buffer;
} {
  if (
    wavBuffer.length >= 44 &&
    wavBuffer.toString("ascii", 0, 4) === "RIFF" &&
    wavBuffer.toString("ascii", 8, 12) === "WAVE"
  ) {
    let offset = 12;
    while (offset + 8 <= wavBuffer.length) {
      const subchunkId = wavBuffer.toString("ascii", offset, offset + 4);
      const subchunkSize = wavBuffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      if (subchunkId === "data") {
        const safeEnd = Math.min(wavBuffer.length, dataStart + subchunkSize);
        return {
          header: wavBuffer.subarray(0, dataStart),
          pcmData: wavBuffer.subarray(dataStart, safeEnd),
        };
      }
      offset = dataStart + subchunkSize + (subchunkSize % 2);
    }
    return {
      header: wavBuffer.subarray(0, 44),
      pcmData: wavBuffer.subarray(44),
    };
  }

  const fallbackHeader = Buffer.alloc(44);
  fallbackHeader.write("RIFF", 0);
  fallbackHeader.writeUInt32LE(36 + wavBuffer.length, 4);
  fallbackHeader.write("WAVE", 8);
  fallbackHeader.write("fmt ", 12);
  fallbackHeader.writeUInt32LE(16, 16);
  fallbackHeader.writeUInt16LE(1, 20);
  fallbackHeader.writeUInt16LE(1, 22);
  fallbackHeader.writeUInt32LE(24000, 24);
  fallbackHeader.writeUInt32LE(48000, 28);
  fallbackHeader.writeUInt16LE(2, 32);
  fallbackHeader.writeUInt16LE(16, 34);
  fallbackHeader.write("data", 36);
  fallbackHeader.writeUInt32LE(wavBuffer.length, 40);
  return {
    header: fallbackHeader,
    pcmData: wavBuffer,
  };
}

export function mergeWavBuffers(wavBuffers: Buffer[]): Buffer {
  if (wavBuffers.length === 0) {
    throw new Error("Nenhum segmento de áudio foi retornado pelo Google TTS.");
  }
  if (wavBuffers.length === 1) {
    const { header, pcmData } = extractWavPcmPayload(wavBuffers[0]);
    if (header.length >= 44) {
      const copy = Buffer.from(header);
      copy.writeUInt32LE(copy.length - 8 + pcmData.length, 4);
      copy.writeUInt32LE(pcmData.length, copy.length - 4);
      return Buffer.concat([copy, pcmData]);
    }
    return wavBuffers[0];
  }

  const parsed = wavBuffers.map(extractWavPcmPayload);
  const baseHeader = Buffer.from(parsed[0].header);
  const pcmParts = parsed.map((p) => p.pcmData);
  const totalPcmLength = pcmParts.reduce((acc, buf) => acc + buf.length, 0);

  if (
    baseHeader.length >= 44 &&
    baseHeader.toString("ascii", 0, 4) === "RIFF"
  ) {
    baseHeader.writeUInt32LE(baseHeader.length - 8 + totalPcmLength, 4);
    baseHeader.writeUInt32LE(totalPcmLength, baseHeader.length - 4);
  }

  return Buffer.concat([baseHeader, ...pcmParts]);
}

export type SynthesizeTtsResult = {
  audioBase64: string;
  mimeType: "audio/wav";
  chunksCount: number;
  model: GeminiTtsModelId;
  voiceName: GeminiTtsVoiceName;
  durationApproxSeconds: number;
};

function isAuthOrQuotaError(error: unknown): boolean {
  const msg = (
    error instanceof Error ? error.message : String(error ?? "")
  ).toLowerCase();
  return (
    msg.includes("permission_denied") ||
    msg.includes("api_key_invalid") ||
    msg.includes("403") ||
    msg.includes("401") ||
    msg.includes("resource_exhausted") ||
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("billing")
  );
}

async function withTimeoutPromise<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutLabel: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(timeoutLabel);
          err.name = "TimeoutError";
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function synthesizeChunkViaInteractions(
  aiBeta: ReturnType<typeof getGeminiBetaClient>,
  params: {
    model: GeminiTtsModelId;
    chunkText: string;
    voiceName: GeminiTtsVoiceName;
    style: string;
    timeoutMs: number;
  }
): Promise<string | null> {
  const interaction = await withTimeoutPromise(
    aiBeta.interactions.create({
      model: params.model,
      input: [
        {
          type: "text",
          text: params.chunkText,
          ...(params.style
            ? {
                annotations: [
                  {
                    type: "speech_metadata" as const,
                    style: params.style,
                  },
                ],
              }
            : {}),
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: "pt-BR",
            voice: params.voiceName,
          },
        ],
      },
    }),
    params.timeoutMs,
    "Tempo esgotado na síntese de voz (Interactions)."
  );

  if (
    typeof interaction.output_audio?.data === "string" &&
    interaction.output_audio.data.length > 0
  ) {
    return interaction.output_audio.data;
  }

  for (const step of interaction.steps ?? []) {
    if (step.type === "model_output") {
      for (const contentPart of step.content ?? []) {
        if (
          contentPart.type === "audio" &&
          typeof contentPart.data === "string" &&
          contentPart.data.length > 0
        ) {
          return contentPart.data;
        }
      }
    }
  }

  return null;
}

async function synthesizeChunkViaBetaGenerateContent(
  aiBeta: ReturnType<typeof getGeminiBetaClient>,
  params: {
    model: GeminiTtsModelId;
    chunkText: string;
    voiceName: GeminiTtsVoiceName;
    style: string;
    includeSpeechMetadata: boolean;
    timeoutMs: number;
  }
): Promise<string | null> {
  const partPayload =
    params.includeSpeechMetadata && params.style
      ? {
          text: params.chunkText,
          speechMetadata: {
            style: params.style,
          },
        }
      : { text: params.chunkText };

  const response = await aiBeta.models.generateContent({
    model: params.model,
    contents: [
      {
        role: "user",
        parts: [partPayload],
      },
    ],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: params.voiceName },
        },
      },
      abortSignal: AbortSignal.timeout(params.timeoutMs),
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find(
    (p) =>
      typeof p?.inlineData?.data === "string" && p.inlineData.data.length > 0
  );
  return audioPart?.inlineData?.data ?? null;
}

export async function synthesizeScriptSpeechWithGoogle(params: {
  text: string;
  voiceName?: GeminiTtsVoiceName;
  model?: GeminiTtsModelId;
  styleInstruction?: string;
  apiKeyOverride?: string;
}): Promise<SynthesizeTtsResult> {
  const voiceName: GeminiTtsVoiceName = GEMINI_TTS_VOICES.some(
    (v) => v.id === params.voiceName
  )
    ? (params.voiceName as GeminiTtsVoiceName)
    : "Kore";

  const model: GeminiTtsModelId =
    params.model === "gemini-3.8-flash-tts"
      ? "gemini-3.8-flash-tts"
      : "gemini-3.8-flash-lite-tts";

  const chunks = splitTextForTts(params.text, 1600);
  if (chunks.length === 0) {
    throw new Error("Informe um texto de roteiro válido para gerar o áudio.");
  }

  const cleanOverride = params.apiKeyOverride?.trim();
  const aiBeta = cleanOverride
    ? new GoogleGenAI({
        apiKey: cleanOverride,
        apiVersion: "v1beta",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      })
    : getGeminiBetaClient();
  const style = params.styleInstruction?.trim() || "";
  const deadlineAt = Date.now() + 44_000;

  const synthesizeOneChunk = async (chunkText: string): Promise<Buffer> => {
    let base64Audio: string | null = null;
    let lastError: unknown = null;

    const rem1 = Math.max(8_000, Math.min(20_000, deadlineAt - Date.now()));
    try {
      base64Audio = await synthesizeChunkViaInteractions(aiBeta, {
        model,
        chunkText,
        voiceName,
        style,
        timeoutMs: rem1,
      });
    } catch (err) {
      if (isAuthOrQuotaError(err)) {
        throw formatGeminiError(err, Boolean(cleanOverride));
      }
      lastError = err;
    }

    if (!base64Audio) {
      const rem2 = deadlineAt - Date.now();
      if (rem2 >= 4_000) {
        try {
          base64Audio = await synthesizeChunkViaBetaGenerateContent(aiBeta, {
            model,
            chunkText,
            voiceName,
            style,
            includeSpeechMetadata: true,
            timeoutMs: Math.min(22_000, rem2),
          });
        } catch (err) {
          if (isAuthOrQuotaError(err)) {
            throw formatGeminiError(err, Boolean(cleanOverride));
          }
          lastError = err;

          const errText = (
            err instanceof Error ? err.message : String(err ?? "")
          ).toLowerCase();
          const rem3 = deadlineAt - Date.now();
          if (style && errText.includes("speechmetadata") && rem3 >= 4_000) {
            try {
              base64Audio = await synthesizeChunkViaBetaGenerateContent(aiBeta, {
                model,
                chunkText,
                voiceName,
                style,
                includeSpeechMetadata: false,
                timeoutMs: Math.min(18_000, rem3),
              });
            } catch (retryErr) {
              lastError = retryErr;
            }
          }
        }
      }
    }

    if (!base64Audio) {
      if (lastError) {
        throw formatGeminiError(lastError, Boolean(cleanOverride));
      }
      throw new Error(
        `O modelo ${model} não retornou dados de áudio para o bloco do roteiro.`
      );
    }

    return Buffer.from(base64Audio, "base64");
  };

  // Process up to 2 chunks concurrently to cut latency cleanly
  const clipBuffers: Buffer[] = new Array<Buffer>(chunks.length);
  for (let i = 0; i < chunks.length; i += 2) {
    const batch = chunks.slice(i, i + 2);
    const results = await Promise.all(batch.map((c) => synthesizeOneChunk(c)));
    for (let j = 0; j < results.length; j++) {
      clipBuffers[i + j] = results[j];
    }
  }

  const combinedWav = mergeWavBuffers(clipBuffers);
  const { pcmData } = extractWavPcmPayload(combinedWav);
  const durationApproxSeconds = Math.max(
    1,
    Math.round(pcmData.length / 48000)
  );

  return {
    audioBase64: combinedWav.toString("base64"),
    mimeType: "audio/wav",
    chunksCount: chunks.length,
    model,
    voiceName,
    durationApproxSeconds,
  };
}
