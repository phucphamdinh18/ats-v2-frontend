-- ATS TEST (gizkwboagulytbmbkire) — 2026-12-09
-- AI match: detailed result for Hiring Managers (criteria scores, JD requirement checklist with CV evidence,
-- interview questions, points to verify). Stored as jsonb next to the existing result. CV text is still never stored.
-- Rollback: rollback/rollback_ai_match_details_20261209.sql
begin;

alter table public.application_ai_matches add column if not exists details jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'application_ai_matches_details_size') then
    alter table public.application_ai_matches add constraint application_ai_matches_details_size
      check (details is null or (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 32000));
  end if;
end $$;

drop function if exists public.save_application_ai_match(uuid, uuid, smallint, text, text, text[], text[], text, text, text, text);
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
        'cv_hash', m.cv_hash, 'jd_hash', m.jd_hash, 'created_at', m.created_at, 'details', m.details,
        'created_by', coalesce(nullif(btrim(u.display_name), ''), 'Người dùng'))
      from public.application_ai_matches m join public.app_users u on u.id = m.created_by
      where m.application_id = p_application_id))
  into v from public.jobs j where j.id = v_job;
  return v;
end $$;

create or replace function public.save_application_ai_match(
  p_actor uuid, p_application_id uuid, p_score smallint, p_verdict text, p_summary text,
  p_strengths text[], p_gaps text[], p_provider text, p_model text, p_cv_hash text, p_jd_hash text, p_details jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare v_job uuid;
begin
  select a.job_id into v_job from public.applications a where a.id = p_application_id;
  if v_job is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_manage_application_job(p_actor, v_job) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  insert into public.application_ai_matches(application_id, job_id, score, verdict, summary, strengths, gaps, provider, model, cv_hash, jd_hash, details, created_by)
  values (p_application_id, v_job, p_score, p_verdict, p_summary, coalesce(p_strengths, '{}'), coalesce(p_gaps, '{}'), p_provider, p_model, p_cv_hash, p_jd_hash, p_details, p_actor)
  on conflict (application_id) do update set job_id = excluded.job_id, score = excluded.score, verdict = excluded.verdict,
    summary = excluded.summary, strengths = excluded.strengths, gaps = excluded.gaps, provider = excluded.provider,
    model = excluded.model, cv_hash = excluded.cv_hash, jd_hash = excluded.jd_hash, details = excluded.details, created_by = excluded.created_by, created_at = now();
end $$;


revoke all on function public.ai_match_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.save_application_ai_match(uuid, uuid, smallint, text, text, text[], text[], text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ai_match_context(uuid, uuid) to service_role;
grant execute on function public.save_application_ai_match(uuid, uuid, smallint, text, text, text[], text[], text, text, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;

-- Check (should return: details | jsonb):
select column_name, data_type from information_schema.columns where table_name = 'application_ai_matches' and column_name = 'details';
