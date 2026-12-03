-- =============================================================================
-- 19. Histórico de Sugestões de Temas via Sitemap (Anti-Repetição por Blog)
-- Dependências: 01_extensions_and_users.sql
-- =============================================================================

create table if not exists public.blog_topic_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  site_origin text not null,
  sitemap_url text not null default '',
  normalized_topic text not null,
  topic text not null,
  description text not null default '',
  keywords jsonb not null default '[]'::jsonb,
  rationale text not null default '',
  status text not null default 'suggested'
    check (status in ('suggested', 'used', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists blog_topic_suggestions_user_site_norm_uidx
  on public.blog_topic_suggestions (user_id, site_origin, normalized_topic);

create index if not exists blog_topic_suggestions_user_site_created_idx
  on public.blog_topic_suggestions (user_id, site_origin, created_at desc);

alter table public.blog_topic_suggestions enable row level security;

drop policy if exists "blog_topic_suggestions_owner_all" on public.blog_topic_suggestions;
create policy "blog_topic_suggestions_owner_all"
  on public.blog_topic_suggestions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_blog_topic_suggestions_updated_at on public.blog_topic_suggestions;
create trigger trg_blog_topic_suggestions_updated_at
  before update on public.blog_topic_suggestions
  for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';
