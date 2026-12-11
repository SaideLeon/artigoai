import { NextResponse } from "next/server";
import { generateArticleText } from "@/lib/ai-providers";
import { pickUserTextProvider, resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";
import { clampWordsToDuration, type WhiteboardWord } from "@/lib/whiteboard/srt";

export const maxDuration = 45;

type HybridScene = {
  id: string;
  startTime: number;
  endTime: number;
  engine: "kinetic" | "whiteboard";
  narration: string;
  visualGoal: string;
  kineticText: string;
  whiteboardVisual: string;
  transition: "cut" | "fade" | "wipe";
  reason: string;
};

function extractJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("A IA não devolveu um plano JSON válido.");
  return JSON.parse(raw.slice(start, end + 1));
}

export async function POST(req: Request) {
  try {
    const body = await req.json() as { words?: unknown; durationSeconds?: unknown; idioma?: unknown; styleNotes?: unknown };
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

    const prompt = `Você é o diretor visual de um Hybrid Video Engine. Divida a narração em cenas contínuas e escolha, para cada cena, exatamente um motor: "kinetic" ou "whiteboard".
NARRAÇÃO COM TEMPOS (segundos): ${narration}
DURAÇÃO TOTAL: ${duration.toFixed(2)}s. IDIOMA: ${idioma}.
PREFERÊNCIAS: ${notes || "Escolha o estilo mais adequado ao significado."}

CRITÉRIOS DE DIREÇÃO:
- KINETIC: frases de impacto, conceitos abstratos, números, perguntas fortes, slogans e conclusões que merecem tipografia grande e ritmo.
- WHITEBOARD: explicações, processos, relações de causa e efeito, comparações, etapas, mecanismos e conceitos que ficam mais claros com desenhos.
- Não alternar mecanicamente. Mantenha o mesmo motor quando a ideia visual ainda estiver em desenvolvimento.
- Cortes em pausas/fronteiras de frases, sem perder palavras. Primeira cena começa em 0. Cada cena deve ter pelo menos 1.8s, salvo quando a duração total for menor.
- Não invente fala: narration deve ser um trecho literal da transcrição.
- kineticText deve ser curto e composto apenas por palavras presentes no trecho.
- whiteboardVisual deve descrever uma ilustração concreta e simples, não uma imagem genérica.
- reason explica em uma frase por que o motor escolhido comunica melhor aquele trecho.
- transitions: cut, fade ou wipe. JSON somente.

Formato obrigatório:
{"scenes":[{"id":"scene-1","startTime":0,"endTime":5,"engine":"kinetic","narration":"trecho literal","visualGoal":"objetivo visual","kineticText":"TEXTO CURTO","whiteboardVisual":"descrição do desenho alternativo","transition":"cut","reason":"justificativa"}]}

Retorne de 3 a 18 cenas quando a duração permitir. As cenas devem cobrir do início ao fim sem lacunas nem sobreposição.`;
    const result = await generateArticleText(prompt, { userProvider: provider, timeoutMs: 35_000, perAttemptTimeoutMs: 30_000, maxModelsToTry: 2 });
    const parsed = extractJson(result.text) as { scenes?: unknown };
    if (!Array.isArray(parsed.scenes)) throw new Error("O plano gerado não contém cenas.");
    const scenes: HybridScene[] = parsed.scenes.slice(0, 24).map((raw, index) => {
      const s = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const startTime = Math.max(0, Math.min(duration, Number(s.startTime ?? 0)));
      const endTime = Math.max(startTime + 0.5, Math.min(duration, Number(s.endTime ?? duration)));
      const engine: HybridScene["engine"] = s.engine === "whiteboard" ? "whiteboard" : "kinetic";
      return {
        id: typeof s.id === "string" ? s.id.slice(0, 40) : `scene-${index + 1}`,
        startTime, endTime, engine,
        narration: typeof s.narration === "string" ? s.narration.slice(0, 1200) : "",
        visualGoal: typeof s.visualGoal === "string" ? s.visualGoal.slice(0, 240) : "",
        kineticText: typeof s.kineticText === "string" ? s.kineticText.slice(0, 100) : "",
        whiteboardVisual: typeof s.whiteboardVisual === "string" ? s.whiteboardVisual.slice(0, 300) : "",
        transition: (s.transition === "fade" || s.transition === "wipe" ? s.transition : "cut") as HybridScene["transition"],
        reason: typeof s.reason === "string" ? s.reason.slice(0, 220) : "",
      };
    }).filter(s => s.endTime > s.startTime && s.narration.trim());
    if (!scenes.length) throw new Error("A IA não conseguiu montar cenas utilizáveis.");
    scenes.sort((a, b) => a.startTime - b.startTime);
    return NextResponse.json({ scenes, durationSeconds: duration, provider: result.provedor, model: result.modelo, usedOwnKey: Boolean(result.usedOwnKey) });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar o plano híbrido." }, { status: 500 });
  }
}
