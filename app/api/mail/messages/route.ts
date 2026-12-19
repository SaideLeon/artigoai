import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedServerContext } from "@/lib/partners-server";

const FOLDERS = new Set(["inbox","sent","archive","trash","starred"]);

export async function GET(req: NextRequest) {
  const ctx = await getAuthenticatedServerContext();
  if (!ctx) return NextResponse.json({erro:"Autenticação necessária."},{status:401});
  const url = new URL(req.url);
  const mailboxId = url.searchParams.get("mailboxId") ?? "";
  const folder = url.searchParams.get("folder") ?? "inbox";
  const search = (url.searchParams.get("search") ?? "").trim().slice(0,100);
  const offset = Math.max(0,Number(url.searchParams.get("offset") ?? 0) || 0);
  if (!mailboxId || !FOLDERS.has(folder)) return NextResponse.json({erro:"Caixa ou pasta inválida."},{status:400});
  const {data:box,error:boxError}=await ctx.supabase.from("mailboxes").select("id")
    .eq("id",mailboxId).eq("owner_id",ctx.user.id).eq("status","active").maybeSingle();
  if(boxError || !box) return NextResponse.json({erro:"Caixa de correio não encontrada."},{status:404});
  let query=ctx.supabase.from("mail_messages").select("id,mailbox_id,direction,folder,is_read,is_starred,from_email,from_name,to_emails,cc_emails,subject,text_body,html_body,attachments,received_at,rfc_message_id,in_reply_to")
    .eq("mailbox_id",mailboxId).order("received_at",{ascending:false}).range(offset,offset+39);
  if(folder==="starred") query=query.eq("is_starred",true).neq("folder","trash");
  else query=query.eq("folder",folder);
  if(search) query=query.or(`subject.ilike.%${search.replace(/[%_,()]/g," ")}%,from_email.ilike.%${search.replace(/[%_,()]/g," ")}%,text_body.ilike.%${search.replace(/[%_,()]/g," ")}%`);
  const {data,error}=await query;
  if(error) return NextResponse.json({erro:error.message},{status:500});
  const {count:unread}=await ctx.supabase.from("mail_messages").select("id",{count:"exact",head:true}).eq("mailbox_id",mailboxId).eq("folder","inbox").eq("is_read",false);
  return NextResponse.json({ok:true,messages:data??[],unread:unread??0,nextOffset:(data?.length??0)===40?offset+40:null});
}

export async function PATCH(req: NextRequest) {
  const ctx=await getAuthenticatedServerContext();
  if(!ctx) return NextResponse.json({erro:"Autenticação necessária."},{status:401});
  let body:{id?:unknown;is_read?:unknown;is_starred?:unknown;folder?:unknown};
  try{body=await req.json();}catch{return NextResponse.json({erro:"JSON inválido."},{status:400});}
  const id=typeof body.id==="string"?body.id:"";
  const patch:Record<string,unknown>={};
  if(typeof body.is_read==="boolean") patch.is_read=body.is_read;
  if(typeof body.is_starred==="boolean") patch.is_starred=body.is_starred;
  if(typeof body.folder==="string" && ["inbox","sent","archive","trash"].includes(body.folder)) patch.folder=body.folder;
  if(!id || !Object.keys(patch).length) return NextResponse.json({erro:"Alteração inválida."},{status:400});
  const {data,error}=await ctx.supabase.from("mail_messages").update(patch).eq("id",id).select("id").maybeSingle();
  if(error) return NextResponse.json({erro:error.message},{status:500});
  if(!data) return NextResponse.json({erro:"Mensagem não encontrada."},{status:404});
  return NextResponse.json({ok:true});
}
