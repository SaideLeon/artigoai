import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { escapeHtml, getResendApiKey, isValidEmailAddress, sanitizeHeaderField } from "@/lib/email";

export type MailboxAddress = { id: string; owner_id: string; address: string; status: string };

export function parseMailboxRecipients(values: string[] | null | undefined): string[] {
  return Array.from(new Set((values ?? []).flatMap((value) =>
    String(value).split(",").map((part) => {
      const match = part.match(/<([^<>]+)>/);
      return (match?.[1] ?? part).trim().toLowerCase();
    }).filter(isValidEmailAddress)
  )));
}

export function plainTextToHtml(value: string): string {
  return value.split(/\n{2,}/).map((part) =>
    `<p style="white-space:pre-wrap;margin:0 0 14px">${escapeHtml(part)}</p>`
  ).join("");
}

export async function ingestInboundMailboxEmail(
  admin: SupabaseClient,
  email: {
    id: string; from: string; to: string[]; cc?: string[] | null;
    reply_to?: string[] | null; subject?: string | null; text?: string | null;
    html?: string | null; created_at?: string; message_id?: string | null;
    headers?: Record<string,string> | null; attachments?: Array<Record<string,unknown>> | null;
  }
): Promise<{ inserted: number; skipped: number }> {
  const recipients = parseMailboxRecipients(email.to);
  if (!recipients.length) return { inserted: 0, skipped: 1 };

  const { data: boxes, error } = await admin.from("mailboxes")
    .select("id,address,status").in("address", recipients).eq("status","active");
  if (error) throw new Error(error.message);
  if (!boxes?.length) return { inserted: 0, skipped: 1 };

  const fromMatch = String(email.from ?? "").match(/^(.*?)<([^<>]+)>$/);
  const fromEmail = (fromMatch?.[2] ?? email.from ?? "").trim().toLowerCase();
  const fromName = sanitizeHeaderField(fromMatch?.[1] ?? "").replace(/^["']|["']$/g,"").trim();
  const subject = sanitizeHeaderField(email.subject ?? "(Sem assunto)").slice(0,200) || "(Sem assunto)";
  const inReplyTo = Object.entries(email.headers ?? {}).find(([k])=>k.toLowerCase()==="in-reply-to")?.[1] ?? null;
  let inserted = 0;
  let skipped = 0;

  for (const box of boxes as MailboxAddress[]) {
    const { error: insertError } = await admin.from("mail_messages").insert({
      mailbox_id: box.id,
      provider_message_id: `${email.id}:${box.id}`,
      rfc_message_id: email.message_id ?? null,
      in_reply_to: inReplyTo,
      direction: "inbound",
      folder: "inbox",
      from_email: fromEmail,
      from_name: fromName || fromEmail,
      to_emails: [box.address],
      cc_emails: parseMailboxRecipients(email.cc),
      reply_to: email.reply_to?.[0] ?? fromEmail,
      subject,
      text_body: String(email.text ?? "").slice(0,200000),
      html_body: String(email.html ?? "").slice(0,500000) || null,
      attachments: email.attachments ?? [],
      received_at: email.created_at ?? new Date().toISOString(),
    });
    if (insertError?.code === "23505") { skipped++; continue; }
    if (insertError) throw new Error(insertError.message);
    inserted++;
  }
  return { inserted, skipped };
}

export async function sendMailboxMessage(admin: SupabaseClient, params: {
  userId: string; mailboxId: string; to: string[]; cc?: string[]; bcc?: string[];
  subject: string; text: string; replyTo?: string; inReplyTo?: string;
}): Promise<{ id: string; message: Record<string,unknown> }> {
  const apiKey = getResendApiKey();
  if (!apiKey) throw new Error("EMAIL_SERVICE_UNCONFIGURED");
  const { data: box, error: boxError } = await admin.from("mailboxes")
    .select("*").eq("id",params.mailboxId).eq("owner_id",params.userId).eq("status","active").maybeSingle();
  if (boxError) throw new Error(boxError.message);
  if (!box) throw new Error("MAILBOX_NOT_FOUND");

  const to = parseMailboxRecipients(params.to);
  const cc = parseMailboxRecipients(params.cc);
  const bcc = parseMailboxRecipients(params.bcc);
  if (!to.length) throw new Error("RECIPIENT_REQUIRED");
  const subject = sanitizeHeaderField(params.subject).slice(0,200);
  const text = params.text.trim().slice(0,100000);
  if (!subject || !text) throw new Error("SUBJECT_AND_BODY_REQUIRED");

  const headers: Record<string,string> = {};
  if (params.inReplyTo) {
    headers["In-Reply-To"] = sanitizeHeaderField(params.inReplyTo);
    headers["References"] = sanitizeHeaderField(params.inReplyTo);
  }

  const resend = new Resend(apiKey);
  const { data, error } = await resend.emails.send({
    from: box.display_name ? `${sanitizeHeaderField(box.display_name)} <${box.address}>` : box.address,
    to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}),
    subject, text, html: plainTextToHtml(text),
    ...(params.replyTo && isValidEmailAddress(params.replyTo) ? { replyTo: params.replyTo } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
  });
  if (error || !data?.id) throw new Error(error?.message ?? "EMAIL_SEND_FAILED");

  const now = new Date().toISOString();
  const { data: saved, error: saveError } = await admin.from("mail_messages").insert({
    mailbox_id: box.id, provider_message_id: `sent:${data.id}`,
    direction:"outbound", folder:"sent", is_read:true,
    from_email:box.address, from_name:box.display_name || box.address.split("@")[0],
    to_emails:to, cc_emails:cc, bcc_emails:bcc, reply_to:params.replyTo ?? box.address,
    subject, text_body:text, html_body:plainTextToHtml(text),
    in_reply_to:params.inReplyTo ?? null, received_at:now,
  }).select("*").single();
  if (saveError) throw new Error(`EMAIL_SENT_BUT_NOT_SAVED:${saveError.message}`);
  return { id:data.id, message:saved };
}
