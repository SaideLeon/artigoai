import { NextResponse } from "next/server";
import { generateArticleText } from "@/lib/ai-providers";
import { DEFAULT_BIBLICAL_ART_DIRECTION, CONTEXTUAL_IMAGE_DIRECTION_RULES } from "@/lib/hybrid/plan-rules";
import { pickUserTextProvider, resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";

export const maxDuration = 60;

type InputPart = { id?: unknown; startTime?: unknown; endTime?: unknown; description?: unknown };
const motions = ["zoom", "tilt", "tracking", "diagonal", "parallax", "light-sweep"] as const;
const compositions = ["cinema", "moldura", "papel"] as const;
const slideTransitions = ["none", "feixe", "dourado", "empurrar", "circulo"] as const;
const directions = ["left", "right", "up", "down", "diagonal"] as const;
const effects = ["none", "rain", "snow", "smoke"] as const;

function extractJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("O diretor não devolveu um plano JSON válido.");
  return JSON.parse(raw.slice(start, end + 1));
}

export async function POST(req: Request) {
  try {
    const body = await req.json() as {
      scene?: { id?: unknown; startTime?: unknown; endTime?: unknown; narration?: unknown; visualGoal?: unknown };
      parts?: InputPart[];
      words?: Array<{ w?: unknown; ini?: unknown; fim?: unknown }>;
      format?: unknown;
      style?: unknown;
      command?: unknown;
    };
    const scene = body.scene || {};
    const start = Number(scene.startTime);
    const end = Number(scene.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      return NextResponse.json({ erro: "O intervalo da cena selecionada é inválido." }, { status: 400 });
    if (!Array.isArray(body.parts) || body.parts.length < 1 || body.parts.some(part =>
      typeof part.description !== "string" || !part.description.trim() ||
      !Number.isFinite(Number(part.startTime)) || !Number.isFinite(Number(part.endTime)) ||
      Number(part.endTime) <= Number(part.startTime)
    )) return NextResponse.json({ erro: "Cada imagem precisa de uma descrição e de um intervalo temporal válido." }, { status: 400 });

    const parts = body.parts.map((part, index) => ({
      id: typeof part.id === "string" ? part.id.slice(0, 80) : "part-" + (index + 1),
      startTime: Math.max(start, Number(part.startTime)),
      endTime: Math.min(end, Number(part.endTime)),
      description: String(part.description).slice(0, 1800),
    }));
    if (parts.some(part => part.endTime <= part.startTime))
      return NextResponse.json({ erro: "Uma das divisões ficou sem duração. Reduz a quantidade de imagens ou seleciona uma cena mais longa." }, { status: 400 });

    const words = (Array.isArray(body.words) ? body.words : [])
      .filter(word => typeof word.w === "string" && Number.isFinite(Number(word.ini)) && Number.isFinite(Number(word.fim)))
      .map(word => ({ word: String(word.w).slice(0, 100), start: Number(word.ini), end: Number(word.fim) }))
      .filter(word => word.end > start && word.start < end).slice(0, 8000);
    const format =
      body.format === "vertical"
        ? "vertical 9:16"
        : body.format === "square"
        ? "quadrado 1:1"
        : "horizontal 16:9";
    const style = typeof body.style === "string" ? body.style.slice(0, 500) : "pintura bíblica clássica e gravura histórica";
    const command = typeof body.command === "string" ? body.command.slice(0, 1500) : "";
    const narration = typeof scene.narration === "string" ? scene.narration.slice(0, 5000) : "";
    const timedWords = words.map(word => word.word + " [" + word.start.toFixed(2) + "-" + word.end.toFixed(2) + "s]").join(" ");
    const prompt = [
      "És o Diretor Cinematográfico do Ohóna Vídeo. A direção visual automática inicial já foi feita; agora estás a aperfeiçoar APENAS uma cena selecionada pelo utilizador.",
      "CENA ORIGINAL: " + String(scene.id || "cena").slice(0, 80),
      "INTERVALO TOTAL: " + start.toFixed(2) + "–" + end.toFixed(2) + " segundos.",
      "NARRAÇÃO ORIGINAL: " + narration,
      DEFAULT_BIBLICAL_ART_DIRECTION,
      CONTEXTUAL_IMAGE_DIRECTION_RULES,
      "PALAVRAS COM TIMESTAMPS: " + (timedWords || "Não disponível"),
      "FORMATO: " + format + ". ESTILO VISUAL PADRÃO OBRIGATÓRIO: pintura bíblica clássica, gravura histórica e ilustração religiosa antiga. PREFERÊNCIA COMPLEMENTAR: " + style + ". A preferência não pode remover a identidade visual padrão.",
      "COMANDO ADICIONAL DO UTILIZADOR: " + (command || "Nenhum comando adicional."),
      "O utilizador decidiu a quantidade de imagens e escreveu uma descrição individual para CADA uma. Respeita rigorosamente essas descrições: não substituas a ideia criativa, não acrescentes personagens ou acontecimentos contraditórios. Podes enriquecer a descrição para produzir um prompt visual completo, claro e coerente com a narração.",
      "Devolve exatamente " + parts.length + " elementos, na mesma ordem, um por cada entrada abaixo. Não juntes, não elimines e não acrescentes imagens.",
      "Para cada elemento mantém exatamente startTime e endTime recebidos; cria imagePrompt completo, baseado na descrição do utilizador e no contexto da narração, em pintura clássica, gravura histórica ou ilustração religiosa antiga, nunca fotografia realista. Se a descrição mencionar objeto ou elemento material, inclui pelo menos uma pessoa visível a interagir com ele; nunca gerar o objeto isolado. Vestuário, acessórios, arquitetura e ambiente devem corresponder à época e cultura narradas. Sem texto, letras, legendas ou logótipos.",
      "Escolhe imageComposition alternando entre cinema, moldura e papel. cinema: imagem em ecrã inteiro com barras cinematográficas e partículas douradas; moldura: fotografia central com moldura clara e fundo desfocado escuro; papel: fotografia impressa em papel claro, ligeiramente inclinada, com cantoneiras vermelhas. Não acrescentes títulos nem partículas no prompt.",
      "Escolhe slideTransition alternando entre feixe, dourado, empurrar e circulo (usando none apenas na primeira parte se não houver corte prévio).",
      "Escolhe cameraMotion entre zoom, tilt, tracking, diagonal, parallax e light-sweep. Não uses pan nem rack-focus. cameraDirection entre left, right, up, down e diagonal; cameraIntensity entre 0.15 e 0.65.",
      "Escolhe environmentEffect entre none, rain, snow e smoke. Nunca uses dust nem fog. Usa none se não houver justificação visual/narrativa. environmentIntensity entre 0 e 0.5.",
      "reason deve justificar brevemente a escolha cinematográfica com base na composição, emoção ou narração. Evita movimentos idênticos consecutivos quando houver alternativas justificadas. A duração e a legibilidade têm prioridade sobre movimentos excessivos.",
      "As palavras com timestamps servem para compreender o momento narrativo de cada intervalo; não inventes nem reescrevas a narração.",
      "ENTRADAS: " + JSON.stringify(parts),
      "Responde APENAS com JSON válido: {\"parts\":[{\"id\":\"part-1\",\"startTime\":0,\"endTime\":3,\"description\":\"descrição original\",\"imagePrompt\":\"prompt visual completo\",\"imageComposition\":\"moldura\",\"slideTransition\":\"none\",\"cameraMotion\":\"tracking\",\"cameraDirection\":\"right\",\"cameraIntensity\":0.32,\"environmentEffect\":\"none\",\"environmentIntensity\":0,\"reason\":\"justificação\"}]}"
    ].join("\n");

    const runtime = await resolveUserRuntimeKeysForRequest();
    const provider = pickUserTextProvider(runtime);
    const result = await generateArticleText(prompt, { userProvider: provider, timeoutMs: 55_000, perAttemptTimeoutMs: 45_000, maxModelsToTry: 2 });
    const parsed = extractJson(result.text) as { parts?: unknown };
    if (!Array.isArray(parsed.parts) || parsed.parts.length !== parts.length)
      throw new Error("O diretor não devolveu o mesmo número de imagens solicitado. Tenta preparar o plano novamente.");

    const normalized = parsed.parts.map((raw, index) => {
      const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const requested = parts[index];
      const motion = motions.includes(String(value.cameraMotion) as typeof motions[number]) ? String(value.cameraMotion) as typeof motions[number] : "zoom";
      const direction = directions.includes(String(value.cameraDirection) as typeof directions[number]) ? String(value.cameraDirection) as typeof directions[number] : "right";
      const effect = effects.includes(String(value.environmentEffect) as typeof effects[number]) ? String(value.environmentEffect) as typeof effects[number] : "none";
      return {
        id: requested.id, startTime: requested.startTime, endTime: requested.endTime, description: requested.description,
        imagePrompt: typeof value.imagePrompt === "string" ? value.imagePrompt.slice(0, 4000) : requested.description,
        imageComposition: compositions.includes(String(value.imageComposition) as typeof compositions[number]) ? String(value.imageComposition) as typeof compositions[number] : "cinema",
        slideTransition: slideTransitions.includes(String(value.slideTransition) as typeof slideTransitions[number]) ? String(value.slideTransition) as typeof slideTransitions[number] : "none",
        cameraMotion: motion, cameraDirection: direction,
        cameraIntensity: Math.max(0.15, Math.min(0.65, Number(value.cameraIntensity) || 0.3)),
        environmentEffect: effect,
        environmentIntensity: effect === "none" ? 0 : Math.max(0, Math.min(0.5, Number(value.environmentIntensity) || 0.2)),
        reason: typeof value.reason === "string" ? value.reason.slice(0, 300) : "Movimento escolhido de acordo com a composição da imagem.",
      };
    });
    return NextResponse.json({ parts: normalized, provider: result.provedor, model: result.modelo, usedOwnKey: Boolean(result.usedOwnKey) });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao preparar a direção cinematográfica da cena." }, { status: 500 });
  }
}