import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/blogger";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerUser } from "@/lib/partners-server";
import {
  deleteUserApiKeyEntry,
  loadUserApiKeysSummary,
  saveUserApiKeyEntry,
  saveUserApiKeyPreferences,
} from "@/lib/user-api-keys";
import {
  isValidPreferredAudioProvider,
  isValidPreferredImageProvider,
  isValidPreferredTextProvider,
  isValidUserApiProviderId,
} from "@/lib/user-api-keys-catalog";

export async function GET() {
  const user = await getAuthenticatedServerUser();
  if (!user) {
    return NextResponse.json(
      {
        erro: "Inicie sessão com Google para gerir suas próprias chaves de API.",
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
    const state = await loadUserApiKeysSummary(admin, user.id);
    return NextResponse.json(state, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível carregar suas chaves de API.",
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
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
        erro: "Inicie sessão com Google para guardar suas chaves de API.",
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
      audioModelOverride?: unknown;
      transcribeModelOverride?: unknown;
      baseUrl?: unknown;
      isActive?: unknown;
      preferences?: {
        useCustomKeys?: unknown;
        preferredTextProvider?: unknown;
        preferredImageProvider?: unknown;
        preferredAudioProvider?: unknown;
      };
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { erro: "Dados inválidos para atualizar definições de API." },
        { status: 400 }
      );
    }

    let message = "Definições de chaves de API atualizadas.";

    if (body.preferences && typeof body.preferences === "object") {
      const prefs = body.preferences;
      await saveUserApiKeyPreferences({
        admin,
        userId: user.id,
        useCustomKeys:
          typeof prefs.useCustomKeys === "boolean"
            ? prefs.useCustomKeys
            : undefined,
        preferredTextProvider: isValidPreferredTextProvider(
          prefs.preferredTextProvider
        )
          ? prefs.preferredTextProvider
          : undefined,
        preferredImageProvider: isValidPreferredImageProvider(
          prefs.preferredImageProvider
        )
          ? prefs.preferredImageProvider
          : undefined,
        preferredAudioProvider: isValidPreferredAudioProvider(
          prefs.preferredAudioProvider
        )
          ? prefs.preferredAudioProvider
          : undefined,
      });
      message = "Preferências de provedores guardadas.";
    }

    if (body.provider !== undefined) {
      if (!isValidUserApiProviderId(body.provider)) {
        return NextResponse.json(
          { erro: "Provedor de API inválido." },
          { status: 400 }
        );
      }

      await saveUserApiKeyEntry({
        admin,
        userId: user.id,
        provider: body.provider,
        apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
        modelOverride:
          typeof body.modelOverride === "string"
            ? body.modelOverride
            : undefined,
        imageModelOverride:
          typeof body.imageModelOverride === "string"
            ? body.imageModelOverride
            : undefined,
        audioModelOverride:
          typeof body.audioModelOverride === "string"
            ? body.audioModelOverride
            : undefined,
        transcribeModelOverride:
          typeof body.transcribeModelOverride === "string"
            ? body.transcribeModelOverride
            : undefined,
        baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
        isActive:
          typeof body.isActive === "boolean" ? body.isActive : undefined,
      });

      message =
        typeof body.apiKey === "string" && body.apiKey.trim()
          ? "Chave cifrada e guardada com segurança no servidor."
          : "Configuração do provedor atualizada.";
    }

    const state = await loadUserApiKeysSummary(admin, user.id);
    return NextResponse.json(
      {
        ...state,
        message,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível guardar a chave de API.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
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
        erro: "Inicie sessão com Google para remover chaves de API.",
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
    const url = new URL(req.url);
    let provider: unknown = url.searchParams.get("provider");
    if (!provider) {
      const body = (await req.json().catch(() => null)) as {
        provider?: unknown;
      } | null;
      provider = body?.provider;
    }

    if (!isValidUserApiProviderId(provider)) {
      return NextResponse.json(
        { erro: "Identificador de provedor inválido." },
        { status: 400 }
      );
    }

    await deleteUserApiKeyEntry({
      admin,
      userId: user.id,
      provider,
    });

    const state = await loadUserApiKeysSummary(admin, user.id);
    return NextResponse.json(
      {
        ...state,
        message: "Chave removida com sucesso.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Não foi possível remover a chave de API.",
      },
      { status: 500 }
    );
  }
}
