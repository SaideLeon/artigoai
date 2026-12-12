import { NextResponse } from "next/server";
import { generateArticleText } from "@/lib/ai-providers";
import { pickUserTextProvider, resolveUserRuntimeKeysForRequest } from "@/lib/user-api-keys";

export const maxDuration = 45;

function extractJson(raw: string) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("A IA não devolveu metadados válidos.");
  return JSON.parse(raw.slice(start, end + 1));
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { words?: unknown; idioma?: unknown; durationSeconds?: unknown; topicHint?: unknown };
    const words = Array.isArray(body.words) ? body.words
      .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === "object"))
      .map(w => typeof w.w === "string" ? w.w : "").filter(Boolean) : [];
    const transcript = words.join(" ").slice(0, 24000);
    if (transcript.trim().length < 40) return NextResponse.json({ erro: "A narração é demasiado curta para criar os metadados." }, { status: 400 });
    const idioma = typeof body.idioma === "string" ? body.idioma.slice(0, 60) : "Português";
    const topicHint = typeof body.topicHint === "string" ? body.topicHint.slice(0, 300) : "";
    const runtime = await resolveUserRuntimeKeysForRequest();
    const provider = pickUserTextProvider(runtime);
    const prompt = `Crie metadados de publicação para YouTube, em ${idioma}, baseados fielmente na transcrição. Não invente factos, promessas ou nomes que não estejam sustentados.
Tema/contexto opcional: ${topicHint || "inferir apenas da narração"}.
Transcrição: ${transcript}

Retorne SOMENTE JSON válido neste formato:
{"title":"título claro, interessante e pesquisável, idealmente até 70 caracteres","description":"descrição natural em 2 a 4 parágrafos, resumo fiel, contexto e convite discreto à interação; não inventar links","tags":["tag1","tag2"]}
Regras: título sem clickbait enganoso; descrição pronta para colar no YouTube; 8 a 15 tags relevantes, sem #, sem duplicados, cada tag curta. Não inclua timestamps se não forem fornecidos como capítulos.`;
    const result = await generateArticleText(prompt, { userProvider: provider, timeoutMs: 35_000, perAttemptTimeoutMs: 30_000, maxModelsToTry: 2 });
    const parsed = extractJson(result.text) as { title?: unknown; description?: unknown; tags?: unknown };
    const title = typeof parsed.title === "string" ? parsed.title.trim().slice(0, 100) : "";
    const description = typeof parsed.description === "string" ? parsed.description.trim().slice(0, 5000) : "";
    const tags = Array.isArray(parsed.tags) ? [...new Set(parsed.tags.filter((t): t is string => typeof t === "string").map(t => t.trim().replace(/^#+/, "").slice(0, 40)).filter(Boolean))].slice(0, 15) : [];
    if (!title || !description || tags.length < 3) throw new Error("A IA devolveu metadados incompletos. Tente novamente.");
    return NextResponse.json({ title, description, tags, provider: result.provedor, model: result.modelo });
  } catch (error) {
    return NextResponse.json({ erro: error instanceof Error ? error.message : "Falha ao gerar metadados do YouTube." }, { status: 500 });
  }
}
