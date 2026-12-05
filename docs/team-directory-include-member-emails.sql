-- Preview Supabase migration: team_directory_include_member_emails
-- The existing roster authorization checks are preserved. Only the returned
-- fields change so assigned job members can identify colleagues by email.

drop function public.list_job_recruiting_team(uuid, uuid);

create function public.list_job_recruiting_team(p_actor uuid, p_job_id uuid)
returns table(user_id uuid, email text, display_name text, role text, ta_assignment text)
language plpgsql
stable
set search_path to ''
as $function$
begin
  if not public.job_recruiting_read_allowed(p_actor, p_job_id) and not exists (
    select 1
    from public.offer_approver_grants g
    join public.app_users u on u.id = g.user_id and u.is_active
    where g.job_id = p_job_id and g.user_id = p_actor
  ) then
    raise exception 'ACCESS_DENIED';
  end if;

  return query
    select roster.member_id, roster.member_email, roster.name, roster.member_role, roster.ta_type
    from (
      select
        m.user_id as member_id,
        a.email::text as member_email,
        nullif(btrim(u.display_name), '') as name,
        m.role as member_role,
        m.ta_assignment as ta_type
      from public.job_memberships m
      join public.app_users u on u.id = m.user_id and u.is_active
      join auth.users a on a.id = m.user_id
      where m.job_id = p_job_id and m.role in ('TA_RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER')

      union all

      select
        g.user_id,
        a.email::text,
        nullif(btrim(u.display_name), ''),
        'OFFER_APPROVER'::text,
        null::text
      from public.offer_approver_grants g
      join public.app_users u on u.id = g.user_id and u.is_active
      join auth.users a on a.id = g.user_id
      where g.job_id = p_job_id
    ) roster
    order by roster.name nulls last, roster.member_role, roster.member_id;
end;
$function$;

revoke all on function public.list_job_recruiting_team(uuid, uuid) from public, anon, authenticated;
grant execute on function public.list_job_recruiting_team(uuid, uuid) to service_role;
