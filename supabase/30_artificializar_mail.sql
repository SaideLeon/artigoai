-- Artificializar Mail: caixas individuais e mensagens persistidas.
-- Aplicar uma única vez no Supabase SQL Editor.

create table if not exists public.mailboxes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  address text not null unique,
  display_name text not null default '',
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mailboxes_address_format check (
    address = lower(address)
    and address ~ '^[a-z0-9][a-z0-9._-]{1,30}@artificializar\.site$'
  )
);

create index if not exists idx_mailboxes_owner on public.mailboxes(owner_id, created_at desc);

create table if not exists public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null references public.mailboxes(id) on delete cascade,
  provider_message_id text,
  rfc_message_id text,
  in_reply_to text,
  direction text not null check (direction in ('inbound','outbound')),
  folder text not null default 'inbox' check (folder in ('inbox','sent','archive','trash')),
  is_read boolean not null default false,
  is_starred boolean not null default false,
  from_email text not null,
  from_name text not null default '',
  to_emails text[] not null default '{}',
  cc_emails text[] not null default '{}',
  bcc_emails text[] not null default '{}',
  reply_to text,
  subject text not null default '(Sem assunto)',
  text_body text not null default '',
  html_body text,
  attachments jsonb not null default '[]'::jsonb,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(provider_message_id)
);

create index if not exists idx_mail_messages_mailbox_folder_date
  on public.mail_messages(mailbox_id, folder, received_at desc);
create index if not exists idx_mail_messages_unread
  on public.mail_messages(mailbox_id, is_read, received_at desc);
create index if not exists idx_mail_messages_rfc
  on public.mail_messages(rfc_message_id) where rfc_message_id is not null;

alter table public.mailboxes enable row level security;
alter table public.mail_messages enable row level security;

drop policy if exists mailboxes_owner_select on public.mailboxes;
create policy mailboxes_owner_select on public.mailboxes
  for select using (owner_id = auth.uid());
drop policy if exists mail_messages_owner_select on public.mail_messages;
create policy mail_messages_owner_select on public.mail_messages
  for select using (
    exists (select 1 from public.mailboxes b
      where b.id = mailbox_id and b.owner_id = auth.uid())
  );

-- A criação é atómica: evita duas sessões criarem a mesma caixa ou ultrapassarem o limite.
create or replace function public.create_artificializar_mailbox(p_local_part text)
returns public.mailboxes
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_local text := lower(trim(coalesce(p_local_part, '')));
  v_box public.mailboxes;
begin
  if v_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
  if v_local !~ '^[a-z0-9][a-z0-9._-]{1,30}$' then
    raise exception 'INVALID_ADDRESS';
  end if;
  if (select count(*) from public.mailboxes where owner_id = v_user_id) >= 3 then
    raise exception 'MAILBOX_LIMIT';
  end if;

  insert into public.mailboxes(owner_id, address)
  values (v_user_id, v_local || '@artificializar.site')
  returning * into v_box;
  return v_box;
exception when unique_violation then
  raise exception 'ADDRESS_TAKEN';
end;
$$;

revoke all on function public.create_artificializar_mailbox(text) from public;
grant execute on function public.create_artificializar_mailbox(text) to authenticated;

-- Atualizações de leitura/organização passam pela API autenticada e validam owner_id.
grant select on public.mailboxes, public.mail_messages to authenticated;
grant update (display_name, updated_at) on public.mailboxes to authenticated;
grant update (is_read, is_starred, folder) on public.mail_messages to authenticated;

alter publication supabase_realtime add table public.mail_messages;
notify pgrst, 'reload schema';
