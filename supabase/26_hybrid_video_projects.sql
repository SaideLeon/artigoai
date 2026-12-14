-- Persistência integral dos projetos Ohóna Vídeo.
-- Os binários ficam no Storage; a tabela guarda caminhos e estado editável do projeto.
create table if not exists public.hybrid_video_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Meu Projeto de Vídeo',
  format text not null default 'horizontal' check (format in ('vertical','horizontal','square')),
  audio_storage_path text,
  audio_file_name text,
  audio_mime_type text,
  audio_duration_seconds double precision not null default 0 check (audio_duration_seconds >= 0),
  words jsonb not null default '[]'::jsonb,
  scenes jsonb not null default '[]'::jsonb,
  export_settings jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hybrid_video_projects_user_updated_idx
  on public.hybrid_video_projects(user_id, updated_at desc);
alter table public.hybrid_video_projects enable row level security;
drop policy if exists hybrid_video_projects_select_own on public.hybrid_video_projects;
create policy hybrid_video_projects_select_own on public.hybrid_video_projects for select to authenticated using (auth.uid() = user_id);
drop policy if exists hybrid_video_projects_insert_own on public.hybrid_video_projects;
create policy hybrid_video_projects_insert_own on public.hybrid_video_projects for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists hybrid_video_projects_update_own on public.hybrid_video_projects;
create policy hybrid_video_projects_update_own on public.hybrid_video_projects for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists hybrid_video_projects_delete_own on public.hybrid_video_projects;
create policy hybrid_video_projects_delete_own on public.hybrid_video_projects for delete to authenticated using (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hybrid-video-assets', 'hybrid-video-assets', false, 52428800,
  array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm','audio/flac','audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists hybrid_video_assets_select_own on storage.objects;
create policy hybrid_video_assets_select_own on storage.objects for select to authenticated
using (bucket_id = 'hybrid-video-assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists hybrid_video_assets_insert_own on storage.objects;
create policy hybrid_video_assets_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'hybrid-video-assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists hybrid_video_assets_update_own on storage.objects;
create policy hybrid_video_assets_update_own on storage.objects for update to authenticated
using (bucket_id = 'hybrid-video-assets' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'hybrid-video-assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists hybrid_video_assets_delete_own on storage.objects;
create policy hybrid_video_assets_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'hybrid-video-assets' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.set_hybrid_video_projects_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists hybrid_video_projects_updated_at on public.hybrid_video_projects;
create trigger hybrid_video_projects_updated_at before update on public.hybrid_video_projects
for each row execute function public.set_hybrid_video_projects_updated_at();
