import { NextResponse } from "next/server";
import { generateArticleText } from "@/lib/ai-providers";
import {
  normalizeHybridScenes,
  type HybridPlanScene,
} from "@/lib/hybrid/plan-rules";
import { pickUserTextProvider, resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";
import { clampWordsToDuration } from "@/lib/whiteboard/srt";

export const maxDuration = 45;

function extractJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("A IA não devolveu um plano JSON válido.");
  return JSON.parse(raw.slice(start, end + 1));
}

export async function POST(req: Request) {
  try {
    const body = await req.json() as { words?: unknown; durationSeconds?: unknown; idioma?: unknown; styleNotes?: unknown; format?: unknown };
    const format = body.format === "horizontal" ? "horizontal" : "vertical";
    const formatDesc =
      format === "horizontal"
        ? "horizontal widescreen 16:9 (1920x1080)"
        : "vertical 9:16 (1080x1920)";
    const duration = Number(body.durationSeconds);
    if (!Number.isFinite(duration) || duration < 2 || duration > 600) {
      return NextResponse.json({ erro: "A duração deve estar entre 2 segundos e 10 minutos." }, { status: 400 });
    }
    const words = clampWordsToDuration(
      (Array.isArray(body.words) ? body.words : [])
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === "object"))
        .map(w => ({ w: typeof w.w === "string" ? w.w : "", ini: Number(w.ini ?? 0), fim: Number(w.fim ?? 0) })),
      duration,
    );
    if (!words.length || words.length > 2500) {
      return NextResponse.json({ erro: "É necessário enviar entre 1 e 2.500 palavras com timestamps." }, { status: 400 });
    }

    const runtime = await resolveUserRuntimeKeysForRequest();
    const provider = pickUserTextProvider(runtime);
    const narration = words.map(w => `${w.w}[${w.ini.toFixed(2)}-${w.fim.toFixed(2)}]`).join(" ");
    const idioma = typeof body.idioma === "string" ? body.idioma.slice(0, 60) : "Português";
    const notes = typeof body.styleNotes === "string" ? body.styleNotes.slice(0, 500) : "";

    const prompt = `Você é o diretor visual de um Hybrid Video Engine. Divida a narração em cenas contínuas e escolha, para cada cena, exatamente um motor: "kinetic" ou "image".
NARRAÇÃO COM TEMPOS (segundos): ${narration}
DURAÇÃO TOTAL: ${duration.toFixed(2)}s. IDIOMA: ${idioma}.
PREFERÊNCIAS: ${notes || "Escolha o estilo mais adequado ao significado."}

CRITÉRIOS DE DIREÇÃO:
- MAIORIA DE IMAGENS (obrigatório): a maior parte do vídeo (entre 65% e 85% das cenas, até 14 cenas IMAGE) deve usar o motor "image". Sempre deve haver MAIS cenas "image" do que cenas "kinetic".
- KINETIC (uso focado): use "kinetic" APENAS:
  1) Nos PRIMEIROS SEGUNDOS do vídeo (cena 1, começando em 0s com duração aproximada de 2s a 5s) para gerar gancho e chamar atenção imediata;
  2) Nas CITAÇÕES (frases citadas, entre aspas, provérbios ou falas atribuídas a alguém como "como disse...", "segundo...", "nas palavras de...").
- IMAGE: use "image" em todo o desenvolvimento da história, situações, explicações, contextos, exemplos e fechamento. Agrupe frases da mesma ideia em cenas visuais de 4s a 10s com composição rica e legendas em baixo.
- imagePrompt deve descrever uma imagem ${formatDesc}, cinematográfica, sem texto, sem letras, sem logótipos, com composição clara e coerência estética entre cenas.
- Cortes em pausas/fronteiras de frases, sem perder palavras. Primeira cena começa em 0. Cada cena deve ter pelo menos 1.8s, salvo quando a duração total for menor.
- Não invente fala: narration deve ser um trecho literal da transcrição.
- kineticText deve ser curto e composto apenas por palavras presentes no trecho.
- imagePrompt deve ser um prompt visual completo e específico. Em cenas kinetic, imagePrompt deve ser vazio.
- reason explica em uma frase por que o motor escolhido comunica melhor aquele trecho.
- transitions: cut, fade ou wipe. JSON somente.

Formato obrigatório:
{"scenes":[{"id":"scene-1","startTime":0,"endTime":3.5,"engine":"kinetic","narration":"trecho literal","visualGoal":"objetivo visual","kineticText":"TEXTO CURTO","imagePrompt":"","transition":"cut","reason":"Gancho inicial em Kinetic Typography para prender atenção."},{"id":"scene-2","startTime":3.5,"endTime":10,"engine":"image","narration":"trecho literal","visualGoal":"objetivo visual","kineticText":"","imagePrompt":"prompt da imagem cinematográfica ${format === "horizontal" ? "16:9" : "9:16"}","transition":"fade","reason":"Cena visual cinematográfica para ilustrar o desenvolvimento."}]}

Retorne de 3 a 16 cenas quando a duração permitir. As cenas devem cobrir do início ao fim sem lacunas nem sobreposição.`;
    const result = await generateArticleText(prompt, { userProvider: provider, timeoutMs: 35_000, perAttemptTimeoutMs: 30_000, maxModelsToTry: 2 });
    const parsed = extractJson(result.text) as { scenes?: unknown };
    if (!Array.isArray(parsed.scenes)) throw new Error("O plano gerado não contém cenas.");
    const rawScenes: HybridPlanScene[] = parsed.scenes.slice(0, 24).map((raw, index) => {
      const s = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const startTime = Math.max(0, Math.min(duration, Number(s.startTime ?? 0)));
      const endTime = Math.max(startTime + 0.5, Math.min(duration, Number(s.endTime ?? duration)));
      const engine: HybridPlanScene["engine"] = s.engine === "image" ? "image" : "kinetic";
      return {
        id: typeof s.id === "string" ? s.id.slice(0, 40) : `scene-${index + 1}`,
        startTime, endTime, engine,
        narration: typeof s.narration === "string" ? s.narration.slice(0, 1200) : "",
        visualGoal: typeof s.visualGoal === "string" ? s.visualGoal.slice(0, 240) : "",
        kineticText: typeof s.kineticText === "string" ? s.kineticText.slice(0, 100) : "",
        imagePrompt: typeof s.imagePrompt === "string" ? s.imagePrompt.slice(0, 1200) : "",
        transition: (s.transition === "fade" || s.transition === "wipe" ? s.transition : "cut") as HybridPlanScene["transition"],
        reason: typeof s.reason === "string" ? s.reason.slice(0, 220) : "",
      };
    }).filter(s => s.endTime > s.startTime && s.narration.trim());
    if (!rawScenes.length) throw new Error("A IA não conseguiu montar cenas utilizáveis.");
    const scenes = normalizeHybridScenes(rawScenes, duration, format);
    return NextResponse.json({ scenes, durationSeconds: duration, provider: result.provedor, model: result.modelo, usedOwnKey: Boolean(result.usedOwnKey) });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar o plano híbrido." }, { status: 500 });
  }
}
