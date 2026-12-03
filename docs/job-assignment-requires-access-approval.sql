-- Preview: block new Job grants while ATS sign-in approval is outstanding.
begin;

create function ats_private.require_job_assignment_access_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.ats_access_requests as request
    where request.user_id = new.user_id and request.status = 'PENDING'
  ) then
    if tg_table_name = 'offer_approver_grants' then
      raise exception 'APPROVER_ACCOUNT_REQUIRED';
    end if;
    raise exception 'USER_INACTIVE';
  end if;
  return new;
end;
$$;

revoke execute on function ats_private.require_job_assignment_access_approval() from public;

create trigger require_job_member_access_approval
before insert or update of user_id, job_id, role on public.job_memberships
for each row execute function ats_private.require_job_assignment_access_approval();

create trigger require_offer_approver_access_approval
before insert or update of user_id, job_id on public.offer_approver_grants
for each row execute function ats_private.require_job_assignment_access_approval();

CREATE OR REPLACE FUNCTION public.admin_assign_job_member(p_actor uuid, p_job_id uuid, p_email text, p_role text)
 RETURNS TABLE(target_user_id uuid, target_email text, assigned_role text, added boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_email text := lower(btrim(p_email));
  v_active boolean;
  v_inserted integer;
begin
  if not exists (
    select 1 from public.app_users u join public.effective_user_roles r on r.user_id = u.id
    where u.id = p_actor and u.is_active and r.role = 'ADMIN'
  ) then raise exception 'ADMIN_REQUIRED'; end if;
  if p_role is null or p_role not in ('TA_RECRUITER','HIRING_MANAGER','INTERVIEWER') or
     v_email is null or length(v_email) > 254 or
     v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'INVALID_INPUT'; end if;
  if not exists (select 1 from public.jobs j where j.id = p_job_id and j.status in ('DRAFT','OPEN','ON_HOLD'))
  then raise exception 'JOB_NOT_ASSIGNABLE'; end if;
  select u.id into v_user_id from auth.users u where lower(u.email) = v_email;
  if v_user_id is null then raise exception 'USER_NOT_REGISTERED'; end if;
  select u.is_active into v_active from public.app_users u where u.id = v_user_id;
  if v_active is distinct from true then raise exception 'USER_INACTIVE'; end if;
  insert into public.job_memberships(job_id, user_id, role, assigned_by)
    values (p_job_id, v_user_id, p_role, p_actor) on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 1 then
    insert into public.admin_activity_logs(actor_id, action, job_id, target_user_id, target_role)
      values (p_actor, 'ASSIGN_JOB_MEMBER', p_job_id, v_user_id, p_role);
  end if;
  return query select v_user_id, v_email, p_role, (v_inserted = 1);
end;
$function$;

commit;

-- Rollback: restore the previous admin_assign_job_member definition and
-- drop both triggers before dropping the trigger function, in one transaction.
