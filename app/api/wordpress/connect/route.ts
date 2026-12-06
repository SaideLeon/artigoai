import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";
import {
  isSameOriginRequest,
  verifyWordPressConnection,
  WordPressApiError,
} from "@/lib/wordpress";

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes("could not find the table")
  );
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ erro: "Origem não autorizada." }, { status: 403 });
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        {
          erro: "Faça login com Google antes de conectar o seu site WordPress.",
          code: "AUTH_REQUIRED",
        },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      siteUrl?: unknown;
      username?: unknown;
      appPassword?: unknown;
      testOnly?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { erro: "Dados inválidos para conexão WordPress." },
        { status: 400 }
      );
    }

    const siteUrl = typeof body.siteUrl === "string" ? body.siteUrl : "";
    const username = typeof body.username === "string" ? body.username : "";
    const appPassword =
      typeof body.appPassword === "string" ? body.appPassword : "";
    const testOnly = Boolean(body.testOnly);

    const verified = await verifyWordPressConnection({
      siteUrl,
      username,
      appPassword,
    });

    if (testOnly) {
      return NextResponse.json({
        ok: true,
        tested: true,
        connected: false,
        siteUrl: verified.siteUrl,
        siteName: verified.siteName,
        username: verified.username,
        wpUser: verified.wpUser,
        categories: verified.categories,
      });
    }

    let encryptedPassword = "";
    try {
      encryptedPassword = encrypt(appPassword.trim());
    } catch (encErr) {
      return NextResponse.json(
        {
          erro:
            encErr instanceof Error
              ? encErr.message
              : "Chave de cifragem do servidor indisponível (TOKEN_ENCRYPTION_KEY).",
          code: "WP_ENCRYPTION_ERROR",
        },
        { status: 500 }
      );
    }

    const { error: upsertErr } = await admin
      .from("wordpress_connections")
      .upsert(
        {
          user_id: user.id,
          site_url: verified.siteUrl,
          site_name: verified.siteName,
          username: verified.username,
          app_password_enc: encryptedPassword,
        },
        { onConflict: "user_id" }
      );

    if (upsertErr) {
      return NextResponse.json(
        {
          erro: isMissingTableError(upsertErr)
            ? "A tabela wordpress_connections ainda não existe no Supabase. Execute a migração 21_wordpress_connections.sql."
            : "Não foi possível guardar a conexão com o WordPress no servidor.",
          code: isMissingTableError(upsertErr)
            ? "DB_TABLE_MISSING"
            : "DB_UPSERT_ERROR",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      tested: true,
      connected: true,
      siteUrl: verified.siteUrl,
      siteName: verified.siteName,
      username: verified.username,
      wpUser: verified.wpUser,
      categories: verified.categories,
    });
  } catch (err) {
    if (err instanceof WordPressApiError) {
      return NextResponse.json(
        { erro: err.message, code: err.code },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro inesperado ao validar a conexão com o WordPress.",
      },
      { status: 500 }
    );
  }
}
