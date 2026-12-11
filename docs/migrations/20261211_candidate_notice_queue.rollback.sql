-- Rollback for candidate_notice_queue_20261211.sql: back to the 20261211_candidate_notice.sql version (mailto era).
drop function if exists public.ats_queue_position_filled_mail(uuid, uuid[], text, text, text, timestamptz);
drop function if exists public.ats_candidate_notices(uuid, boolean);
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
revoke all on function public.ats_candidate_notices(uuid, boolean) from public, anon;
grant execute on function public.ats_candidate_notices(uuid, boolean) to authenticated;
