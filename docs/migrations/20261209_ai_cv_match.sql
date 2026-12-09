-- ATS TEST (gizkwboagulytbmbkire) — 2026-12-09
-- AI CV↔JD matching (free APIs). Privacy rules:
--   * The CV text is NEVER stored. Only the AI result and a hash of the (redacted) CV text.
--   * Name, email, phone, links and address lines are removed in the browser AND again
--     in the Edge function before anything is sent to an AI provider.
--   * JD text is stored on the Job (not personal data) so it is pasted once per Job.
-- Rollback: rollback/rollback_ai_cv_match_20261209.sql
begin;

alter table public.jobs add column if not exists jd_text text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'jobs_jd_text_length') then
    alter table public.jobs add constraint jobs_jd_text_length check (jd_text is null or length(jd_text) <= 20000);
  end if;
end $$;

create table if not exists public.application_ai_matches (
  application_id uuid primary key references public.applications(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  score smallint not null check (score between 0 and 100),
  verdict text not null check (verdict in ('STRONG','GOOD','PARTIAL','WEAK')),
  summary text not null check (length(summary) <= 1200),
  strengths text[] not null default '{}' check (cardinality(strengths) <= 8),
  gaps text[] not null default '{}' check (cardinality(gaps) <= 8),
  provider text not null check (length(provider) <= 40),
  model text not null check (length(model) <= 120),
  cv_hash text not null check (cv_hash ~ '^[0-9a-f]{64}$'),
  jd_hash text not null check (jd_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references public.app_users(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.application_ai_matches enable row level security;
revoke all on public.application_ai_matches from anon, authenticated;
-- No direct table access: everything goes through the RPCs below (service_role only).

-- Context for an evaluation: access check + JD + saved result. Viewers (Admin, TA, HM of the
-- Job) can read; only Admin / assigned TA can run a new evaluation or save the JD.
create or replace function public.ai_match_context(p_actor uuid, p_application_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_job uuid; v jsonb;
begin
  select a.job_id into v_job from public.applications a where a.id = p_application_id;
  if v_job is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_view_application_job(p_actor, v_job) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  select jsonb_build_object(
    'application_id', p_application_id, 'job_id', j.id, 'job_title', j.title,
    -- Used only inside the Edge function to remove the name from the CV text; never returned to the browser.
    'candidate_name', (select c.full_name from public.applications a join public.candidates c on c.id = a.candidate_id where a.id = p_application_id),
    'can_run', ats_private.can_manage_application_job(p_actor, j.id),
    'jd_text', j.jd_text, 'level', j.level, 'target_level', j.target_level,
    'years_of_experience', j.years_of_experience, 'domain', j.domain,
    'skill_name', j.skill_name, 'skill_classification', j.skill_classification,
    'location', j.location,
    'match', (select jsonb_build_object('score', m.score, 'verdict', m.verdict, 'summary', m.summary,
        'strengths', to_jsonb(m.strengths), 'gaps', to_jsonb(m.gaps), 'provider', m.provider, 'model', m.model,
        'cv_hash', m.cv_hash, 'jd_hash', m.jd_hash, 'created_at', m.created_at,
        'created_by', coalesce(nullif(btrim(u.display_name), ''), 'Người dùng'))
      from public.application_ai_matches m join public.app_users u on u.id = m.created_by
      where m.application_id = p_application_id))
  into v from public.jobs j where j.id = v_job;
  return v;
end $$;

create or replace function public.save_job_jd_text(p_actor uuid, p_job_id uuid, p_jd_text text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_text text := nullif(btrim(coalesce(p_jd_text, '')), '');
begin
  if not ats_private.can_manage_application_job(p_actor, p_job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if v_text is null or length(v_text) < 80 or length(v_text) > 20000 then raise exception 'INVALID_INPUT'; end if;
  update public.jobs set jd_text = v_text where id = p_job_id;
  if not found then raise exception 'JOB_NOT_FOUND'; end if;
end $$;

create or replace function public.save_application_ai_match(
  p_actor uuid, p_application_id uuid, p_score smallint, p_verdict text, p_summary text,
  p_strengths text[], p_gaps text[], p_provider text, p_model text, p_cv_hash text, p_jd_hash text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_job uuid;
begin
  select a.job_id into v_job from public.applications a where a.id = p_application_id;
  if v_job is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_manage_application_job(p_actor, v_job) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  insert into public.application_ai_matches(application_id, job_id, score, verdict, summary, strengths, gaps, provider, model, cv_hash, jd_hash, created_by)
  values (p_application_id, v_job, p_score, p_verdict, p_summary, coalesce(p_strengths, '{}'), coalesce(p_gaps, '{}'), p_provider, p_model, p_cv_hash, p_jd_hash, p_actor)
  on conflict (application_id) do update set job_id = excluded.job_id, score = excluded.score, verdict = excluded.verdict,
    summary = excluded.summary, strengths = excluded.strengths, gaps = excluded.gaps, provider = excluded.provider,
    model = excluded.model, cv_hash = excluded.cv_hash, jd_hash = excluded.jd_hash, created_by = excluded.created_by, created_at = now();
end $$;

-- Scores for the pipeline table's "Độ phù hợp" column.
create or replace function public.list_job_ai_scores(p_actor uuid, p_job_id uuid)
returns table(application_id uuid, score smallint, verdict text)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not ats_private.can_view_application_job(p_actor, p_job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  return query select m.application_id, m.score, m.verdict from public.application_ai_matches m where m.job_id = p_job_id;
end $$;

revoke all on function public.ai_match_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_job_jd_text(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.save_application_ai_match(uuid, uuid, smallint, text, text, text[], text[], text, text, text, text) from public, anon, authenticated;
revoke all on function public.list_job_ai_scores(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_match_context(uuid, uuid) to service_role;
grant execute on function public.save_job_jd_text(uuid, uuid, text) to service_role;
grant execute on function public.save_application_ai_match(uuid, uuid, smallint, text, text, text[], text[], text, text, text, text) to service_role;
grant execute on function public.list_job_ai_scores(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;

-- Check (should return 1 row: application_ai_matches | true):
select relname, relrowsecurity from pg_class where relname = 'application_ai_matches';
