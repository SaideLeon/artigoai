import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/cakto-fulfillment";
import { getAuthenticatedServerContext } from "@/lib/partners-server";
import { sendMailboxMessage } from "@/lib/mail";

export async function POST(req:NextRequest) {
  const ctx=await getAuthenticatedServerContext();
  if(!ctx) return NextResponse.json({erro:"Autenticação necessária."},{status:401});
  let body:{mailboxId?:unknown;to?:unknown;cc?:unknown;bcc?:unknown;subject?:unknown;text?:unknown;replyTo?:unknown;inReplyTo?:unknown};
  try{body=await req.json();}catch{return NextResponse.json({erro:"JSON inválido."},{status:400});}
  const strings=(value:unknown)=>Array.isArray(value)?value.filter((v):v is string=>typeof v==="string").slice(0,20):[];
  if(typeof body.mailboxId!=="string" || typeof body.subject!=="string" || typeof body.text!=="string") return NextResponse.json({erro:"Preencha remetente, assunto e mensagem."},{status:400});
  const {data:ownedBox,error:boxError}=await ctx.supabase.from("mailboxes").select("id")
    .eq("id",body.mailboxId).eq("owner_id",ctx.user.id).eq("status","active").maybeSingle();
  if(boxError || !ownedBox) return NextResponse.json({erro:"Caixa de correio não encontrada."},{status:404});
  const admin=getSupabaseAdminClient();
  if(!admin) return NextResponse.json({erro:"Serviço de dados indisponível."},{status:503});
  const {data:quotaAllowed,error:quotaError}=await ctx.supabase.rpc("reserve_artificializar_mail_send");
  if(quotaError) return NextResponse.json({erro:"Não foi possível validar o limite de envio."},{status:503});
  if(quotaAllowed!==true) return NextResponse.json({erro:"Atingiste o limite de 50 e-mails enviados hoje."},{status:429});
  try {
    const result=await sendMailboxMessage(admin,{userId:ctx.user.id,mailboxId:body.mailboxId,to:strings(body.to),cc:strings(body.cc),bcc:strings(body.bcc),subject:body.subject,text:body.text,replyTo:typeof body.replyTo==="string"?body.replyTo:undefined,inReplyTo:typeof body.inReplyTo==="string"?body.inReplyTo:undefined});
    return NextResponse.json({ok:true,id:result.id,message:result.message});
  } catch(err) {
    const message=err instanceof Error?err.message:"EMAIL_SEND_FAILED";
    if(message.startsWith("EMAIL_SENT_BUT_NOT_SAVED:")) return NextResponse.json({ok:true,sent:true,warning:"O e-mail foi enviado, mas não foi possível guardar a cópia na pasta Enviados."},{status:202});
    const status=message==="MAILBOX_NOT_FOUND"?404:message==="EMAIL_SERVICE_UNCONFIGURED"?503:message==="RECIPIENT_REQUIRED"||message==="SUBJECT_AND_BODY_REQUIRED"?400:502;
    return NextResponse.json({erro:message==="EMAIL_SERVICE_UNCONFIGURED"?"O envio de e-mails não está configurado.":message},{status});
  }
}
