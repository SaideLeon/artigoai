import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedServerContext } from "@/lib/partners-server";

export async function GET() {
  const ctx = await getAuthenticatedServerContext();
  if (!ctx) return NextResponse.json({ erro:"Autenticação necessária." },{status:401});
  const { data, error } = await ctx.supabase.from("mailboxes")
    .select("id,address,display_name,status,created_at")
    .eq("owner_id",ctx.user.id).order("created_at",{ascending:true});
  if (error) return NextResponse.json({ erro:error.message },{status:500});
  return NextResponse.json({ ok:true, mailboxes:data ?? [] });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthenticatedServerContext();
  if (!ctx) return NextResponse.json({ erro:"Autenticação necessária." },{status:401});
  let body: { localPart?:unknown; displayName?:unknown };
  try { body = await req.json(); } catch { return NextResponse.json({erro:"JSON inválido."},{status:400}); }
  const localPart = typeof body.localPart === "string" ? body.localPart.trim().toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9._-]{1,30}$/.test(localPart)) {
    return NextResponse.json({erro:"Use 2 a 31 caracteres: letras, números, ponto, hífen ou sublinhado."},{status:400});
  }
  const { data, error } = await ctx.supabase.rpc("create_artificializar_mailbox",{p_local_part:localPart});
  if (error) {
    const message = error.message.includes("ADDRESS_TAKEN") ? "Este endereço já está em uso."
      : error.message.includes("MAILBOX_LIMIT") ? "O limite atual é de 3 endereços por utilizador."
      : error.message.includes("INVALID_ADDRESS") ? "Endereço inválido."
      : error.message;
    return NextResponse.json({erro:message},{status:error.message.includes("MAILBOX_LIMIT")?409:400});
  }
  const row = Array.isArray(data) ? data[0] : data;
  const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0,80) : "";
  if (displayName && row?.id) {
    await ctx.supabase.from("mailboxes").update({display_name:displayName}).eq("id",row.id);
  }
  return NextResponse.json({ok:true,mailbox:{...row,display_name:displayName}},{status:201});
}
