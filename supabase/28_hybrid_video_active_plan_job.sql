-- Link the active durable visual-plan job to its project for refresh/resume.
alter table public.hybrid_video_projects
  add column if not exists active_plan_job_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'hybrid_video_projects_active_plan_job_fk'
  ) then
    alter table public.hybrid_video_projects
      add constraint hybrid_video_projects_active_plan_job_fk
      foreign key (active_plan_job_id)
      references public.hybrid_video_plan_jobs(id)
      on delete set null;
  end if;
end $$;

create index if not exists hybrid_video_projects_active_plan_job_idx
  on public.hybrid_video_projects(active_plan_job_id)
  where active_plan_job_id is not null;
