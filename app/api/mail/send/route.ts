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
  const admin=getSupabaseAdminClient();
  if(!admin) return NextResponse.json({erro:"Serviço de dados indisponível."},{status:503});
  try {
    const result=await sendMailboxMessage(admin,{userId:ctx.user.id,mailboxId:body.mailboxId,to:strings(body.to),cc:strings(body.cc),bcc:strings(body.bcc),subject:body.subject,text:body.text,replyTo:typeof body.replyTo==="string"?body.replyTo:undefined,inReplyTo:typeof body.inReplyTo==="string"?body.inReplyTo:undefined});
    return NextResponse.json({ok:true,id:result.id,message:result.message});
  } catch(err) {
    const message=err instanceof Error?err.message:"EMAIL_SEND_FAILED";
    const status=message==="MAILBOX_NOT_FOUND"?404:message==="EMAIL_SERVICE_UNCONFIGURED"?503:message==="RECIPIENT_REQUIRED"||message==="SUBJECT_AND_BODY_REQUIRED"?400:502;
    return NextResponse.json({erro:message==="EMAIL_SERVICE_UNCONFIGURED"?"O envio de e-mails não está configurado.":message},{status});
  }
}
