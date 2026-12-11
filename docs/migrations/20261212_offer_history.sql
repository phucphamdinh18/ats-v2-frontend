-- ATS V2 · 2026-12-12 · "Từng được offer" (Peter 11/12): candidates whose APPROVED offer ended without a hire
-- (withdrawn, declined, expired) are marked as potential candidates, in any Job they appear in later.
-- Read-only. NO salary, level or notes (Peter: Hiring Managers must not see them). Same access as the pipeline.
-- Safe to run more than once. Rollback: drop function public.ats_offer_history(uuid);

create or replace function public.ats_offer_history(p_job_id uuid)
returns table(application_id uuid, job_id uuid, job_title text, offer_status text, approved_at timestamptz, ended_at timestamptz)
language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null or not ats_private.can_view_application_job(auth.uid(), p_job_id) then raise exception 'ACCESS_DENIED'; end if;
  return query
  select a.id, oa.job_id, j.title, o.status, o.decided_at, coalesce(o.withdrawn_at, o.responded_at, o.expires_at, o.updated_at)
  from public.applications a
  join public.applications oa on oa.candidate_id = a.candidate_id
  join public.offer_proposals o on o.application_id = oa.id
  join public.jobs j on j.id = oa.job_id
  where a.job_id = p_job_id
    and o.decided_at is not null                       -- it was approved …
    and o.status in ('WITHDRAWN', 'DECLINED', 'EXPIRED') -- … and ended without a hire
    and not exists (select 1 from public.offer_proposals x where x.application_id = oa.id and x.status = 'ACCEPTED')
  order by a.id, o.decided_at desc;
end $function$;

revoke all on function public.ats_offer_history(uuid) from public, anon;
grant execute on function public.ats_offer_history(uuid) to authenticated;
