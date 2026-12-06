-- =============================================================================
-- 22. Imagens de Demonstração dos 6 Estilos Visuais na Landing Page
-- Dependências: 01_extensions_and_users.sql e 06_realtime_and_storage.sql
-- =============================================================================

create table if not exists public.style_showcase_images (
  style_id text primary key,
  image_url text not null,
  storage_path text,
  prompt_used text not null,
  width integer not null default 1344,
  height integer not null default 768,
  modelo text not null default 'black-forest-labs/flux-3-image-klein',
  generated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint style_showcase_images_style_id_check check (
    style_id in (
      'editorial-flat',
      'fotografia-realista',
      'realismo-cinematografico',
      'render-3d-moderno',
      'aquarela-editorial',
      'minimalista-geometrico'
    )
  )
);

alter table public.style_showcase_images enable row level security;

-- Leitura pública para exibir os exemplos na Landing Page (/)
drop policy if exists "style_showcase_public_read" on public.style_showcase_images;
create policy "style_showcase_public_read"
  on public.style_showcase_images for select
  using (true);

-- Escrita reservada exclusivamente ao servidor (service_role) via painel admin.

notify pgrst, 'reload schema';
