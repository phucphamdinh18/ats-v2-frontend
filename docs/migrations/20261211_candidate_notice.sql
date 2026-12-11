-- ATS V2 · 2026-12-11 · "Position filled" notice to candidates (Peter).
-- Status stays as today (closed with reason POSITION_FILLED). TA sends a polite "position filled, keep in touch" email
-- (different from a rejection email) and marks it sent; Home reminds the TA when it is still not sent after 7 days.
-- Safe to run more than once. Rollback: rollback_candidate_notice_20261211.sql

alter table public.applications
  add column if not exists candidate_notice_sent_at timestamptz,
  add column if not exists candidate_notice_sent_by uuid references public.app_users(id) on delete set null;

-- Candidates closed as "Position filled" in the last 60 days, on Jobs the user can manage.
-- p_job_id = null: all such Jobs (Home); p_pending_only = true: only those not notified yet.
create or replace function public.ats_candidate_notices(p_job_id uuid default null, p_pending_only boolean default true)
returns table(application_id uuid, job_id uuid, job_title text, candidate_name text, candidate_email text,
              closed_at timestamptz, sent_at timestamptz, sent_by_name text)
language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'ACCESS_DENIED'; end if;
  return query
  select a.id, a.job_id, j.title, c.full_name, c.email, a.rejected_at, a.candidate_notice_sent_at, u.display_name
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.candidates c on c.id = a.candidate_id
  left join public.app_users u on u.id = a.candidate_notice_sent_by
  where a.status = 'REJECTED' and a.outcome_reason = 'POSITION_FILLED'
    and a.rejected_at >= now() - interval '60 days'
    and (p_job_id is null or a.job_id = p_job_id)
    and (not p_pending_only or a.candidate_notice_sent_at is null)
    and ats_private.can_manage_application_job(auth.uid(), a.job_id)
  order by a.rejected_at, c.full_name
  limit 500;
end $function$;

-- Mark (or unmark) that the TA sent the "position filled" email. Only for applications closed as POSITION_FILLED.
create or replace function public.ats_mark_candidate_notice(p_application_id uuid, p_sent boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_job uuid; v_reason text; v_status text;
begin
  select a.job_id, a.outcome_reason, a.status into v_job, v_reason, v_status from public.applications a where a.id = p_application_id;
  if v_job is null then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_manage_application_job(auth.uid(), v_job) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if v_status <> 'REJECTED' or v_reason <> 'POSITION_FILLED' then raise exception 'NOT_POSITION_FILLED'; end if;
  update public.applications
     set candidate_notice_sent_at = case when p_sent then now() else null end,
         candidate_notice_sent_by = case when p_sent then auth.uid() else null end
   where id = p_application_id;
  return jsonb_build_object('application_id', p_application_id, 'sent', p_sent);
end $function$;

revoke all on function public.ats_candidate_notices(uuid, boolean) from public, anon;
revoke all on function public.ats_mark_candidate_notice(uuid, boolean) from public, anon;
grant execute on function public.ats_candidate_notices(uuid, boolean) to authenticated;
grant execute on function public.ats_mark_candidate_notice(uuid, boolean) to authenticated;
