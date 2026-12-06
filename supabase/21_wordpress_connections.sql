-- =============================================================================
-- 21. Conexões com WordPress.org (Palavra-passe de aplicação cifrada no servidor)
-- =============================================================================
-- Sem policies RLS: apenas o servidor (service_role) lê e grava nesta tabela.
-- O navegador nunca tem acesso às palavras-passe de aplicação.

create table if not exists public.wordpress_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  site_url text not null,
  site_name text,
  username text not null,
  app_password_enc text not null,
  created_at timestamptz not null default now()
);

alter table public.wordpress_connections enable row level security;
