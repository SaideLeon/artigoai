import { NextResponse } from "next/server";
import { requireSupremeAdmin } from "@/lib/partners-server";
import {
  listAdminManagedUsers,
  updateUserUnlimitedAccess,
} from "@/lib/admin-users";

export async function GET() {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { erro: auth.error },
      { status: auth.status }
    );
  }

  try {
    const result = await listAdminManagedUsers(auth.admin);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Falha ao carregar lista de utilizadores.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const auth = await requireSupremeAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { erro: auth.error },
      { status: auth.status }
    );
  }

  try {
    const body = (await req.json()) as {
      userId?: unknown;
      email?: unknown;
      unlimited?: unknown;
    };

    if (typeof body.unlimited !== "boolean") {
      return NextResponse.json(
        { erro: "Parâmetro 'unlimited' (boolean) é obrigatório." },
        { status: 400 }
      );
    }

    const res = await updateUserUnlimitedAccess({
      admin: auth.admin,
      grantedByEmail: auth.user.email ?? auth.user.id,
      userId: typeof body.userId === "string" ? body.userId : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
      unlimited: body.unlimited,
    });

    if (!res.ok) {
      return NextResponse.json(
        { erro: res.error },
        { status: res.status }
      );
    }

    const updated = await listAdminManagedUsers(auth.admin);
    return NextResponse.json({
      ok: true,
      message: res.message,
      userId: res.userId,
      ...updated,
    });
  } catch (err) {
    return NextResponse.json(
      {
        erro:
          err instanceof Error
            ? err.message
            : "Erro ao atualizar permissão de uso ilimitado.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return PATCH(req);
}
