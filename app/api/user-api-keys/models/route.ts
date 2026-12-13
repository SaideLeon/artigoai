import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/blogger";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerUser } from "@/lib/partners-server";
import {
  discoverGeminiModelsForKey,
  discoverOpenAiModelsForKey,
  resolveRawKeyForTest,
} from "@/lib/user-api-keys";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { erro: "Origem não autorizada." },
      { status: 403 }
    );
  }

  const user = await getAuthenticatedServerUser();
  if (!user) {
    return NextResponse.json(
      {
        erro: "Inicie sessão com Google para consultar modelos disponíveis.",
        code: "AUTH_REQUIRED",
      },
      { status: 401 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { erro: "Serviço de banco de dados indisponível no servidor." },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      provider?: unknown;
      apiKey?: unknown;
    };

    const provider =
      body.provider === undefined || body.provider === "gemini"
        ? "gemini"
        : body.provider === "openai"
        ? "openai"
        : null;

    if (!provider) {
      return NextResponse.json(
        {
          erro: "Descoberta dinâmica de modelos suportada para Gemini e OpenAI.",
        },
        { status: 400 }
      );
    }

    let apiKeyToQuery: string | null =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : null;

    if (!apiKeyToQuery) {
      try {
        const resolved = await resolveRawKeyForTest({
          admin,
          userId: user.id,
          provider,
        });
        apiKeyToQuery = resolved.apiKey;
      } catch {
        // Sem chave guardada ainda: devolve catálogo curado completo
        apiKeyToQuery = null;
      }
    }

    const result =
      provider === "openai"
        ? await discoverOpenAiModelsForKey(apiKeyToQuery)
        : await discoverGeminiModelsForKey(apiKeyToQuery);

    return NextResponse.json(
      {
        ok: true,
        provider,
        source: result.source,
        models: result.models,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível consultar os modelos disponíveis.",
      },
      { status: 400 }
    );
  }
}
