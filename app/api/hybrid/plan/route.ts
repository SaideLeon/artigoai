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
    const format =
      body.format === "horizontal"
        ? "horizontal"
        : body.format === "square"
        ? "square"
        : "vertical";
    const formatDesc =
      format === "horizontal"
        ? "horizontal widescreen 16:9 (1920x1080)"
        : format === "square"
        ? "quadrado 1:1 (1080x1080)"
        : "vertical 9:16 (1080x1920)";
    const duration = Number(body.durationSeconds);
    if (!Number.isFinite(duration) || duration < 2 || duration > 1800) {
      return NextResponse.json({ erro: "A duração deve estar entre 2 segundos e 30 minutos." }, { status: 400 });
    }
    const words = clampWordsToDuration(
      (Array.isArray(body.words) ? body.words : [])
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === "object"))
        .map(w => ({ w: typeof w.w === "string" ? w.w : "", ini: Number(w.ini ?? 0), fim: Number(w.fim ?? 0) })),
      duration,
    );
    if (!words.length || words.length > 8000) {
      return NextResponse.json({ erro: "É necessário enviar entre 1 e 8.000 palavras com timestamps." }, { status: 400 });
    }

    const runtime = await resolveUserRuntimeKeysForRequest();
    const provider = pickUserTextProvider(runtime);
    const narration = words.map(w => `${w.w}[${w.ini.toFixed(2)}-${w.fim.toFixed(2)}]`).join(" ");
    const idioma = typeof body.idioma === "string" ? body.idioma.slice(0, 60) : "Português";
    const notes = typeof body.styleNotes === "string" ? body.styleNotes.slice(0, 500) : "";
    // Referência visual: pelo menos 4 imagens por minuto (120 imagens em 30 minutos).
    const minimumImageScenes = Math.max(1, Math.ceil(duration / 15));

    const prompt = `Você é o diretor visual e diretor de fotografia de um Hybrid Video Engine. Divida a narração em cenas contínuas e escolha, para cada cena, exatamente um motor: "kinetic" ou "image". Para cada cena IMAGE, escolha também movimento de câmara e, se justificado, um efeito ambiental.
NARRAÇÃO COM TEMPOS (segundos): ${narration}
DURAÇÃO TOTAL: ${duration.toFixed(2)}s. IDIOMA: ${idioma}.
PREFERÊNCIAS: ${notes || "Escolha o estilo mais adequado ao significado."}

QUANTIDADE DE IMAGENS (REGRA PRIORITÁRIA E OBRIGATÓRIA):
- Crie NO MÍNIMO ${minimumImageScenes} cenas distintas com motor "image" (4 imagens por minuto; um vídeo de 5 minutos deve ter pelo menos 20 imagens).
- Não economize imagens para reduzir custo: a prioridade é variedade visual, cobertura das ideias e riqueza narrativa.
- Cada cena "image" representa uma imagem nova e específica, não reutilize o mesmo prompt nem repita o mesmo enquadramento.
- Distribua as imagens ao longo de TODO o vídeo, do início ao fim. Não concentre imagens apenas na abertura.
- Quando a narração mudar de ideia, exemplo, local, personagem, emoção ou situação, crie uma nova cena e uma nova imagem.
- Para atingir a quantidade mínima, subdivida trechos longos em cenas menores usando os timestamps das palavras. Preserve rigorosamente a ordem e o texto falado.
- Pode criar mais imagens que o mínimo quando houver mudanças visuais relevantes. Não reduza a quantidade para economizar chamadas.
- Não existe limite máximo fixo de cenas ou imagens. Inclua todas as mudanças visuais relevantes e todas as cenas IMAGE necessárias para cobrir a narração integralmente. Não corte, resuma nem descarte cenas para respeitar qualquer quantidade máxima.

CRITÉRIOS DE DIREÇÃO:
- KINETIC: use com moderação no gancho inicial (2s a 5s), MAS É OBRIGATÓRIO para toda citação literal, versículo bíblico citado textualmente e citação direta de qualquer pessoa. Nunca transforme uma citação literal em imagem. Preserve integralmente as palavras citadas em kineticText/narration, dividindo em blocos animados quando necessário, sem resumir nem reescrever.
- IMAGE: deve continuar a ser o motor predominante em todo o desenvolvimento, explicações, exemplos, contextos, ambientes e fechamento. As cenas IMAGE devem ser maioria sempre que isso não exigir apagar ou converter citações obrigatórias.
- IMAGE: use em todo o desenvolvimento da história, situações, explicações, contextos, exemplos e fechamento. Cada imagem deve ficar em cena pelo tempo necessário para acompanhar a fala, sem cortes excessivamente rápidos.
- imagePrompt deve descrever uma imagem ${formatDesc}, cinematográfica, sem texto, sem letras, sem logótipos, com composição clara e coerência estética entre cenas.
- Cortes em pausas/fronteiras de frases, sem perder palavras. A primeira cena começa em 0. Cada cena deve ter pelo menos 1.8s, salvo quando a duração total for menor.
- Não invente fala: narration deve ser um trecho literal e contínuo da transcrição, com os timestamps correspondentes.
- kineticText deve ser curto e composto apenas por palavras presentes no trecho.
- imagePrompt deve ser um prompt visual completo e específico. Em cenas kinetic, imagePrompt deve ser vazio.
- reason explica em uma frase por que o motor escolhido comunica melhor aquele trecho.
- DIREÇÃO CINEMATOGRÁFICA (somente IMAGE): cameraMotion: zoom, pan, tilt, tracking, diagonal, parallax, rack-focus ou light-sweep. Varie movimentos consecutivos considerando composição, sujeito, emoção e duração; evite repetir o mesmo movimento em cenas adjacentes. cameraDirection: left, right, up, down ou diagonal. cameraIntensity: número 0.15–0.65, preferencialmente subtil.
- environmentEffect: none, dust, fog, rain, snow ou smoke. Use none quando não houver justificação física/narrativa. Poeira em ambientes secos/partículas iluminadas; névoa em florestas, montanhas e atmosfera húmida; chuva apenas em contexto chuvoso/temporal; neve apenas em cenário frio/neve; fumo apenas com fonte plausível (fogo, combustão ou indústria). environmentIntensity: número 0–0.5. Efeitos são opcionais e não devem aparecer em todas as cenas.
- Cenas KINETIC não recebem movimento nem efeito ambiental.
- transitions: cut, fade ou wipe. JSON somente.

Formato obrigatório:
{"scenes":[{"id":"scene-1","startTime":0,"endTime":3.5,"engine":"kinetic","narration":"trecho literal","visualGoal":"objetivo visual","kineticText":"TEXTO CURTO","imagePrompt":"","transition":"cut","reason":"Gancho inicial em Kinetic Typography para prender atenção."},{"id":"scene-2","startTime":3.5,"endTime":10,"engine":"image","narration":"trecho literal","visualGoal":"objetivo visual","kineticText":"","imagePrompt":"prompt da imagem cinematográfica ${format === "horizontal" ? "16:9" : format === "square" ? "1:1" : "9:16"}","cameraMotion":"parallax","cameraDirection":"left","cameraIntensity":0.35,"environmentEffect":"fog","environmentIntensity":0.2,"transition":"fade","reason":"Cena visual cinematográfica para ilustrar o desenvolvimento."}]}

Retorne pelo menos ${minimumImageScenes} cenas IMAGE, além das cenas KINETIC necessárias. As cenas devem cobrir do início ao fim sem lacunas nem sobreposição. Não agrupe várias mudanças visuais numa única imagem.`;
    const result = await generateArticleText(prompt, { userProvider: provider, timeoutMs: 35_000, perAttemptTimeoutMs: 30_000, maxModelsToTry: 2 });
    const parsed = extractJson(result.text) as { scenes?: unknown };
    if (!Array.isArray(parsed.scenes)) throw new Error("O plano gerado não contém cenas.");
    const rawScenes: HybridPlanScene[] = parsed.scenes.map((raw, index) => {
      const s = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const startTime = Math.max(0, Math.min(duration, Number(s.startTime ?? 0)));
      const endTime = Math.max(startTime + 0.5, Math.min(duration, Number(s.endTime ?? duration)));
      const engine: HybridPlanScene["engine"] = s.engine === "image" ? "image" : "kinetic";
      return {
        id: typeof s.id === "string" ? s.id.slice(0, 40) : `scene-${index + 1}`,
        startTime, endTime, engine,
        narration: typeof s.narration === "string" ? s.narration.slice(0, 1200) : "",
        visualGoal: typeof s.visualGoal === "string" ? s.visualGoal.slice(0, 240) : "",
        kineticText: typeof s.kineticText === "string" ? s.kineticText.slice(0, 1200) : "",
        imagePrompt: typeof s.imagePrompt === "string" ? s.imagePrompt.slice(0, 1200) : "",
        cameraMotion: (["zoom","pan","tilt","tracking","diagonal","parallax","rack-focus","light-sweep"].includes(String(s.cameraMotion)) ? String(s.cameraMotion) : "pan") as HybridPlanScene["cameraMotion"],
        cameraDirection: (["left","right","up","down","diagonal"].includes(String(s.cameraDirection)) ? String(s.cameraDirection) : "right") as HybridPlanScene["cameraDirection"],
        cameraIntensity: Math.max(0.15, Math.min(0.65, Number(s.cameraIntensity) || 0.3)),
        environmentEffect: (["none","dust","fog","rain","snow","smoke"].includes(String(s.environmentEffect)) ? String(s.environmentEffect) : "none") as HybridPlanScene["environmentEffect"],
        environmentIntensity: Math.max(0, Math.min(0.5, Number(s.environmentIntensity) || 0)),
        transition: (s.transition === "fade" || s.transition === "wipe" ? s.transition : "cut") as HybridPlanScene["transition"],
        reason: typeof s.reason === "string" ? s.reason.slice(0, 220) : "",
      };
    }).filter(s => s.endTime > s.startTime && s.narration.trim());
    if (!rawScenes.length) throw new Error("A IA não conseguiu montar cenas utilizáveis.");
    const scenes = normalizeHybridScenes(rawScenes, duration, format);
    return NextResponse.json({ scenes, durationSeconds: duration, minimumImageScenes, provider: result.provedor, model: result.modelo, usedOwnKey: Boolean(result.usedOwnKey) });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao criar o plano híbrido." }, { status: 500 });
  }
}
