import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/blogger";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerUser } from "@/lib/partners-server";
import {
  resolveRawKeyForTest,
  testProviderApiKeyConnection,
} from "@/lib/user-api-keys";
import { isValidUserApiProviderId } from "@/lib/user-api-keys-catalog";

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
        erro: "Inicie sessão com Google para testar suas chaves de API.",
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
    const body = (await req.json().catch(() => null)) as {
      provider?: unknown;
      apiKey?: unknown;
      modelOverride?: unknown;
      imageModelOverride?: unknown;
      baseUrl?: unknown;
    } | null;

    if (!body || !isValidUserApiProviderId(body.provider)) {
      return NextResponse.json(
        { erro: "Provedor de API inválido para teste." },
        { status: 400 }
      );
    }

    const { apiKey, baseUrl } = await resolveRawKeyForTest({
      admin,
      userId: user.id,
      provider: body.provider,
      submittedApiKey:
        typeof body.apiKey === "string" ? body.apiKey : undefined,
      submittedBaseUrl:
        typeof body.baseUrl === "string" ? body.baseUrl : undefined,
    });

    const result = await testProviderApiKeyConnection({
      provider: body.provider,
      apiKey,
      model:
        typeof body.imageModelOverride === "string"
          ? body.imageModelOverride
          : typeof body.modelOverride === "string"
          ? body.modelOverride
          : undefined,
      baseUrl,
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, erro: result.error }, { status: 400 });
    }

    return NextResponse.json(
      { ok: true, message: result.message },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível testar a chave de API.",
      },
      { status: 400 }
    );
  }
}
