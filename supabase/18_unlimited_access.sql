-- =============================================================================
-- 18. Uso Ilimitado para Administradores e Utilizadores Selecionados
-- Dependências: 01_extensions_and_users.sql, 03_billing_and_limits.sql, 13_superadmin_roles.sql
-- =============================================================================

-- 1) Colunas na tabela public.profiles para concessão administrativa de uso ilimitado
alter table public.profiles
  add column if not exists unlimited_access boolean not null default false;

alter table public.profiles
  add column if not exists unlimited_granted_at timestamptz;

alter table public.profiles
  add column if not exists unlimited_granted_by text;

create index if not exists idx_profiles_unlimited_access
  on public.profiles (id)
  where unlimited_access = true;

-- 2) Atualiza trigger de proteção de public.profiles para impedir que clientes
--    no browser alterem role ou unlimited_access (apenas servidor service_role / SQL Editor)
create or replace function public.protect_profile_role_field()
returns trigger
language plpgsql
security definer
set search_path = public
as $trg_role$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' and new.role is distinct from 'user' then
      raise exception 'Apenas o administrador do banco pode atribuir o papel superadmin.';
    end if;

    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'O campo role é protegido e só pode ser alterado pelo SQL Editor ou servidor.';
    end if;

    if tg_op = 'INSERT' and coalesce(new.unlimited_access, false) = true then
      raise exception 'Apenas o administrador supremo pode conceder uso ilimitado.';
    end if;

    if tg_op = 'UPDATE' and (
      new.unlimited_access is distinct from old.unlimited_access
      or new.unlimited_granted_at is distinct from old.unlimited_granted_at
      or new.unlimited_granted_by is distinct from old.unlimited_granted_by
    ) then
      raise exception 'Os campos de uso ilimitado são protegidos e só podem ser alterados pelo administrador supremo.';
    end if;
  end if;

  return new;
end;
$trg_role$;

drop trigger if exists trg_protect_profile_role_field on public.profiles;
create trigger trg_protect_profile_role_field
  before insert or update on public.profiles
  for each row execute procedure public.protect_profile_role_field();

-- 3) Permite 'unlimited' na constraint de plano em public.subscriptions
alter table public.subscriptions
  drop constraint if exists subscriptions_plan_check;

alter table public.subscriptions
  add constraint subscriptions_plan_check
  check (plan in ('free', 'starter', 'pro', 'agencia', 'custom', 'unlimited'));

notify pgrst, 'reload schema';
