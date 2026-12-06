import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import {
  assertSafeWordPressSiteUrl,
  buildWordPressAuthHeader,
  fetchWordPressCategories,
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

export async function GET(req: NextRequest) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { authenticated: false, connected: false, categories: [] },
        { status: 401 }
      );
    }

    const { data: row, error: dbErr } = await admin
      .from("wordpress_connections")
      .select("site_url, site_name, username, app_password_enc, created_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (dbErr) {
      if (isMissingTableError(dbErr)) {
        return NextResponse.json({
          authenticated: true,
          connected: false,
          categories: [],
          tableMissing: true,
        });
      }
      return NextResponse.json(
        {
          authenticated: true,
          connected: false,
          categories: [],
          erro: "Não foi possível consultar a conexão do WordPress.",
        },
        { status: 500 }
      );
    }

    if (!row || !row.app_password_enc || !row.site_url || !row.username) {
      return NextResponse.json({
        authenticated: true,
        connected: false,
        siteUrl: null,
        siteName: null,
        username: null,
        categories: [],
      });
    }

    const shouldVerify =
      req.nextUrl.searchParams.get("test") === "1" ||
      req.nextUrl.searchParams.get("refresh") === "1";

    if (!shouldVerify) {
      return NextResponse.json({
        authenticated: true,
        connected: true,
        siteUrl: row.site_url,
        siteName: row.site_name || row.site_url,
        username: row.username,
        categories: [],
        createdAt: row.created_at,
      });
    }

    try {
      const appPassword = decrypt(row.app_password_enc);
      if (req.nextUrl.searchParams.get("test") === "1") {
        const verified = await verifyWordPressConnection({
          siteUrl: row.site_url,
          username: row.username,
          appPassword,
        });
        if (verified.siteName && verified.siteName !== row.site_name) {
          await admin
            .from("wordpress_connections")
            .update({ site_name: verified.siteName })
            .eq("user_id", user.id);
        }
        return NextResponse.json({
          authenticated: true,
          connected: true,
          testedOk: true,
          siteUrl: verified.siteUrl,
          siteName: verified.siteName,
          username: verified.username,
          wpUser: verified.wpUser,
          categories: verified.categories,
          createdAt: row.created_at,
        });
      }

      const safeUrl = await assertSafeWordPressSiteUrl(row.site_url);
      const authHeader = buildWordPressAuthHeader(row.username, appPassword);
      const categories = await fetchWordPressCategories(safeUrl, authHeader);
      return NextResponse.json({
        authenticated: true,
        connected: true,
        siteUrl: safeUrl,
        siteName: row.site_name || safeUrl,
        username: row.username,
        categories,
        createdAt: row.created_at,
      });
    } catch (err) {
      const msg =
        err instanceof WordPressApiError
          ? err.message
          : "Não foi possível validar a conexão com o site WordPress.";
      return NextResponse.json({
        authenticated: true,
        connected: true,
        testedOk: false,
        testError: msg,
        siteUrl: row.site_url,
        siteName: row.site_name || row.site_url,
        username: row.username,
        categories: [],
        createdAt: row.created_at,
      });
    }
  } catch (e) {
    return NextResponse.json(
      {
        authenticated: false,
        connected: false,
        categories: [],
        erro: (e as Error).message,
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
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
      return NextResponse.json({ erro: "Sessão inválida." }, { status: 401 });
    }

    const { error: delErr } = await admin
      .from("wordpress_connections")
      .delete()
      .eq("user_id", user.id);

    if (delErr) {
      return NextResponse.json(
        { erro: "Não foi possível desconectar o WordPress." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, connected: false });
  } catch (e) {
    return NextResponse.json(
      { erro: (e as Error).message },
      { status: 500 }
    );
  }
}
