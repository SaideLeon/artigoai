-- =============================================================================
-- 20. Conexões OAuth com Google Blogger (refresh token cifrado no servidor)
-- =============================================================================
-- Sem policies RLS: apenas o servidor (service_role) lê e grava nesta tabela.
-- O navegador nunca tem acesso aos tokens.

create table if not exists public.blogger_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token_enc text not null,
  blog_id text,
  blog_name text,
  created_at timestamptz not null default now()
);

alter table public.blogger_connections enable row level security;
