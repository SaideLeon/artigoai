-- Processamento durável e incremental dos planos visuais do Ohóna Vídeo.
-- Cada job pertence a um projeto e é dividido em blocos temporais persistidos.
-- A aplicação processará um bloco por invocação HTTP; nenhuma geração longa depende
-- de uma única execução de 45 segundos.

create table if not exists public.hybrid_video_plan_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.hybrid_video_projects(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','processing','completed','failed','cancelled')),
  format text not null default 'horizontal'
    check (format in ('vertical','horizontal','square')),
  language text not null default 'Português',
  style_notes text not null default '',
  duration_seconds double precision not null
    check (duration_seconds >= 2 and duration_seconds <= 1800),
  input_word_count integer not null default 0
    check (input_word_count >= 0 and input_word_count <= 8000),
  total_chunks integer not null default 0 check (total_chunks >= 0),
  completed_chunks integer not null default 0 check (completed_chunks >= 0),
  final_scenes jsonb not null default '[]'::jsonb,
  last_error jsonb,
  request_id uuid not null default gen_random_uuid(),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hybrid_video_plan_jobs_project_owner_unique unique (id, project_id, user_id)
);

create index if not exists hybrid_video_plan_jobs_user_recent_idx
  on public.hybrid_video_plan_jobs(user_id, created_at desc);
create index if not exists hybrid_video_plan_jobs_project_idx
  on public.hybrid_video_plan_jobs(project_id, created_at desc);
create index if not exists hybrid_video_plan_jobs_active_idx
  on public.hybrid_video_plan_jobs(status, updated_at)
  where status in ('queued','processing');

create table if not exists public.hybrid_video_plan_chunks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hybrid_video_plan_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  start_time_seconds double precision not null check (start_time_seconds >= 0),
  end_time_seconds double precision not null check (end_time_seconds > start_time_seconds),
  words jsonb not null default '[]'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','processing','completed','failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  scenes jsonb not null default '[]'::jsonb,
  error jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, chunk_index),
  unique (id, job_id, user_id)
);

create index if not exists hybrid_video_plan_chunks_next_idx
  on public.hybrid_video_plan_chunks(job_id, status, chunk_index);
create index if not exists hybrid_video_plan_chunks_user_idx
  on public.hybrid_video_plan_chunks(user_id, job_id);

alter table public.hybrid_video_plan_jobs enable row level security;
alter table public.hybrid_video_plan_chunks enable row level security;

drop policy if exists hybrid_video_plan_jobs_select_own on public.hybrid_video_plan_jobs;
create policy hybrid_video_plan_jobs_select_own on public.hybrid_video_plan_jobs
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists hybrid_video_plan_jobs_insert_own on public.hybrid_video_plan_jobs;
create policy hybrid_video_plan_jobs_insert_own on public.hybrid_video_plan_jobs
  for insert to authenticated with check (
    auth.uid() = user_id and exists (
      select 1 from public.hybrid_video_projects p
      where p.id = project_id and p.user_id = auth.uid()
    )
  );
drop policy if exists hybrid_video_plan_jobs_update_own on public.hybrid_video_plan_jobs;
create policy hybrid_video_plan_jobs_update_own on public.hybrid_video_plan_jobs
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists hybrid_video_plan_jobs_delete_own on public.hybrid_video_plan_jobs;
create policy hybrid_video_plan_jobs_delete_own on public.hybrid_video_plan_jobs
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists hybrid_video_plan_chunks_select_own on public.hybrid_video_plan_chunks;
create policy hybrid_video_plan_chunks_select_own on public.hybrid_video_plan_chunks
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists hybrid_video_plan_chunks_insert_own on public.hybrid_video_plan_chunks;
create policy hybrid_video_plan_chunks_insert_own on public.hybrid_video_plan_chunks
  for insert to authenticated with check (
    auth.uid() = user_id and exists (
      select 1 from public.hybrid_video_plan_jobs j
      where j.id = job_id and j.user_id = auth.uid()
    )
  );
drop policy if exists hybrid_video_plan_chunks_update_own on public.hybrid_video_plan_chunks;
create policy hybrid_video_plan_chunks_update_own on public.hybrid_video_plan_chunks
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists hybrid_video_plan_chunks_delete_own on public.hybrid_video_plan_chunks;
create policy hybrid_video_plan_chunks_delete_own on public.hybrid_video_plan_chunks
  for delete to authenticated using (auth.uid() = user_id);

create or replace function public.set_hybrid_video_plan_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists hybrid_video_plan_jobs_updated_at on public.hybrid_video_plan_jobs;
create trigger hybrid_video_plan_jobs_updated_at before update on public.hybrid_video_plan_jobs
for each row execute function public.set_hybrid_video_plan_updated_at();

drop trigger if exists hybrid_video_plan_chunks_updated_at on public.hybrid_video_plan_chunks;
create trigger hybrid_video_plan_chunks_updated_at before update on public.hybrid_video_plan_chunks
for each row execute function public.set_hybrid_video_plan_updated_at();

-- Atomic claim prevents two tabs/workers from processing the same chunk.
create or replace function public.claim_hybrid_video_plan_chunk(p_job_id uuid)
returns setof public.hybrid_video_plan_chunks
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_chunk_id uuid;
begin
  if v_user_id is null then
    raise exception 'authentication_required';
  end if;

  perform 1 from public.hybrid_video_plan_jobs
    where id = p_job_id and user_id = v_user_id
      and status in ('queued','processing')
    for update;
  if not found then
    return;
  end if;

  select id into v_chunk_id
    from public.hybrid_video_plan_chunks
    where job_id = p_job_id and user_id = v_user_id and status in ('pending','failed')
      and attempt_count < 3
    order by chunk_index
    for update skip locked
    limit 1;

  if v_chunk_id is null then
    return;
  end if;

  update public.hybrid_video_plan_chunks
    set status = 'processing', attempt_count = attempt_count + 1,
        started_at = now(), error = null
    where id = v_chunk_id;

  update public.hybrid_video_plan_jobs
    set status = 'processing', started_at = coalesce(started_at, now()), last_error = null
    where id = p_job_id and user_id = v_user_id;

  return query select * from public.hybrid_video_plan_chunks where id = v_chunk_id;
end;
$$;

grant execute on function public.claim_hybrid_video_plan_chunk(uuid) to authenticated;
