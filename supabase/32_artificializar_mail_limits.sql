-- Serializa criação por utilizador e aplica uma quota diária de envio.
create table if not exists public.mail_send_events (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_mail_send_events_user_date
  on public.mail_send_events(user_id, created_at desc);
alter table public.mail_send_events enable row level security;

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
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  if v_local !~ '^[a-z0-9][a-z0-9._-]{1,30}$' then raise exception 'INVALID_ADDRESS'; end if;
  if (select count(*) from public.mailboxes where owner_id = v_user_id) >= 3 then
    raise exception 'MAILBOX_LIMIT';
  end if;
  insert into public.mailboxes(owner_id,address) values(v_user_id,v_local || '@artificializar.site')
    returning * into v_box;
  return v_box;
exception when unique_violation then raise exception 'ADDRESS_TAKEN';
end;
$$;
revoke all on function public.create_artificializar_mailbox(text) from public;
grant execute on function public.create_artificializar_mailbox(text) to authenticated;

create or replace function public.reserve_artificializar_mail_send()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_user_id uuid := auth.uid(); v_count integer;
begin
  if v_user_id is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 1));
  select count(*) into v_count from public.mail_send_events
    where user_id=v_user_id and created_at >= date_trunc('day',now());
  if v_count >= 50 then return false; end if;
  insert into public.mail_send_events(user_id) values(v_user_id);
  return true;
end;
$$;
revoke all on function public.reserve_artificializar_mail_send() from public;
grant execute on function public.reserve_artificializar_mail_send() to authenticated;
notify pgrst, 'reload schema';
