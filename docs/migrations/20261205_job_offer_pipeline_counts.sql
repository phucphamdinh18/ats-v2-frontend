-- Adds a compact, role-scoped Offer count to the Job overview metrics.
-- This does not change Application stages or move any candidate.
create or replace function public.list_job_offer_counts(p_actor uuid)
returns table(job_id uuid, offer_count bigint)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if p_actor is null
    or not exists (
      select 1 from public.app_users u
      where u.id = p_actor and u.is_active
    )
  then
    raise exception using message = 'APPLICATION_ACCESS_REQUIRED';
  end if;

  return query
  select j.id, count(a.id)
  from public.jobs j
  left join public.applications a
    on a.job_id = j.id
    and a.stage = 'INTERVIEW'
    and a.status = 'ACTIVE'
    and a.offer_ready_at is not null
  where exists (
    select 1 from public.effective_user_roles ur
    where ur.user_id = p_actor and ur.role = 'ADMIN'
  ) or (
    exists (
      select 1 from public.effective_user_roles ur
      where ur.user_id = p_actor and ur.role = 'TA_RECRUITER'
    ) and exists (
      select 1 from public.job_memberships jm
      where jm.user_id = p_actor
        and jm.job_id = j.id
        and jm.role = 'TA_RECRUITER'
    )
  )
  group by j.id;
end;
$function$;

revoke all on function public.list_job_offer_counts(uuid) from public, anon, authenticated;
grant execute on function public.list_job_offer_counts(uuid) to service_role;
