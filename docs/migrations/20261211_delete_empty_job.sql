-- TEST only. Delete an unused Job; never delete recruiting history.
create or replace function public.ats_delete_empty_job(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  j public.jobs%rowtype;
  admin boolean;
  team jsonb;
begin
  if actor is null or p_job_id is null then raise exception 'ACCESS_DENIED'; end if;
  select u.is_admin into admin from public.app_users u where u.id=actor and u.is_active for share;
  if not found then raise exception 'ACCESS_DENIED'; end if;
  if not coalesce(admin,false) then
    perform 1 from public.job_memberships m where m.job_id=p_job_id and m.user_id=actor and m.role='TA_RECRUITER' for share;
    if not found then raise exception 'ACCESS_DENIED'; end if;
  end if;
  select * into j from public.jobs where id=p_job_id for update;
  if not found then raise exception 'JOB_NOT_FOUND'; end if;
  if exists(select 1 from public.applications where job_id=p_job_id) then raise exception 'JOB_HAS_APPLICATIONS'; end if;
  -- Preserve approval, invitation and AI history even where the FK cascades.
  if exists(select 1 from public.job_approval_requests where job_id=p_job_id)
     or exists(select 1 from public.interview_invitation_email_events where job_id=p_job_id)
     or exists(select 1 from public.application_ai_matches where job_id=p_job_id)
  then raise exception 'JOB_HAS_HISTORY'; end if;
  select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) into team from public.job_memberships m where m.job_id=p_job_id;
  -- Existing internal request ledger records the deleted job and team for audit/recovery.
  insert into public.job_opening_requests(request_id,actor_id,payload,result)
    values(gen_random_uuid(),actor,jsonb_build_object('operation','DELETE_EMPTY_JOB','job',to_jsonb(j),'memberships',team),jsonb_build_object('job_id',p_job_id,'deleted',true));
  delete from public.jobs where id=p_job_id;
  return jsonb_build_object('job_id',p_job_id,'deleted',true);
exception when foreign_key_violation then raise exception 'JOB_HAS_HISTORY';
end;
$$;
revoke all on function public.ats_delete_empty_job(uuid) from public, anon, authenticated;
grant execute on function public.ats_delete_empty_job(uuid) to authenticated;
