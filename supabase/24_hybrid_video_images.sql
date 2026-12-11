create table if not exists public.hybrid_video_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  scene_id text not null,
  storage_path text not null,
  prompt text not null,
  start_time double precision,
  end_time double precision,
  provider text,
  model text,
  created_at timestamptz not null default now(),
  unique (user_id, video_id, scene_id)
);
create index if not exists hybrid_video_images_user_video_idx on public.hybrid_video_images (user_id, video_id, start_time);
alter table public.hybrid_video_images enable row level security;
drop policy if exists "hybrid_video_images_select_own" on public.hybrid_video_images;
create policy "hybrid_video_images_select_own" on public.hybrid_video_images for select using (auth.uid() = user_id);
drop policy if exists "hybrid_video_images_insert_own" on public.hybrid_video_images;
create policy "hybrid_video_images_insert_own" on public.hybrid_video_images for insert with check (auth.uid() = user_id);
drop policy if exists "hybrid_video_images_update_own" on public.hybrid_video_images;
create policy "hybrid_video_images_update_own" on public.hybrid_video_images for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "hybrid_video_images_delete_own" on public.hybrid_video_images;
create policy "hybrid_video_images_delete_own" on public.hybrid_video_images for delete using (auth.uid() = user_id);
