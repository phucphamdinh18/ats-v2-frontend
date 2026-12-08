-- ATS TEST (gizkwboagulytbmbkire) only. 2026-12-08. Run AFTER application_outcomes_and_weekly_20261208.sql.
-- 7 logic guards Peter approved (2026-12-08):
--  1 Offer only after an interview (last round not "Không đạt")
--  2 Offers limited by remaining headcount
--  3 Only OPEN Jobs allow stage moves, interviews and offers (reject/withdraw/hire/edit still allowed)
--  4 One-click close of remaining candidates when a Job is filled
--  5 DRAFT -> OPEN only after an approved Job approval request (approval now opens the Job)
--  6 Accepted offer = place taken ("Chờ onboard"); a no-show can be marked withdrawn
--  7 Raising headcount on a Job that closed because it was full reopens it
-- Rollback: rollback/rollback_ats_logic_guards_20261208.sql
begin;

-- Shared counts
create or replace function ats_private.job_filled(p_job uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.applications a
  where a.job_id = p_job and (a.stage = 'HIRED' or (a.status = 'ACTIVE' and exists(
    select 1 from public.offer_proposals o where o.application_id = a.id and o.status = 'ACCEPTED')));
$$;
create or replace function ats_private.job_offers_in_flight(p_job uuid, p_except_application uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(distinct a.id)::int from public.applications a join public.offer_proposals o on o.application_id = a.id
  where a.job_id = p_job and a.status = 'ACTIVE' and a.id is distinct from p_except_application
    and o.status in ('PENDING','APPROVED','SENT');
$$;

-- 1 + 2 + 3 on applications
create or replace function ats_private.applications_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_job public.jobs%rowtype; v_last record;
begin
  -- Closing, withdrawing, hiring and onboarding are always allowed.
  if new.status in ('REJECTED','WITHDRAWN','HIRED') or new.stage in ('REJECTED','HIRED') then return new; end if;
  if new.stage is not distinct from old.stage and new.status is not distinct from old.status
     and (new.offer_ready_at is null or old.offer_ready_at is not null) then return new; end if;
  select * into v_job from public.jobs where id = new.job_id;
  if v_job.status <> 'OPEN' then raise exception 'JOB_NOT_OPEN'; end if;
  if old.offer_ready_at is null and new.offer_ready_at is not null then
    select i.id, i.status, coalesce(i.completed_at, i.ends_at) as done_at,
      (select d.decision from public.interview_decisions d where d.interview_id = i.id order by d.decided_at desc limit 1) as decision
    into v_last
    from public.interviews i where i.application_id = new.id and i.status <> 'CANCELLED'
    order by i.starts_at desc limit 1;
    if v_last.id is null or v_last.done_at > now() then raise exception 'INTERVIEW_REQUIRED_BEFORE_OFFER'; end if;
    if v_last.decision = 'DECLINE' then raise exception 'INTERVIEW_NOT_PASSED'; end if;
    if ats_private.job_filled(new.job_id) >= greatest(coalesce(v_job.headcount, 1), 1) then raise exception 'HEADCOUNT_FULL'; end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_guard on public.applications;
create trigger applications_guard before update of stage, status, offer_ready_at on public.applications
  for each row execute function ats_private.applications_guard();

create or replace function ats_private.interviews_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.applications a join public.jobs j on j.id = a.job_id
            where a.id = new.application_id and j.status <> 'OPEN') then raise exception 'JOB_NOT_OPEN'; end if;
  return new;
end $$;
drop trigger if exists interviews_guard on public.interviews;
create trigger interviews_guard before insert on public.interviews for each row execute function ats_private.interviews_guard();

-- 2 + 3 on offers: submitting for approval or sending needs an OPEN Job and a free place
create or replace function ats_private.offer_proposals_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_job public.jobs%rowtype; v_app uuid;
begin
  if new.status not in ('PENDING','SENT') or (tg_op = 'UPDATE' and new.status is not distinct from old.status) then return new; end if;
  select j.* into v_job from public.jobs j join public.applications a on a.job_id = j.id where a.id = new.application_id;
  if v_job.status <> 'OPEN' then raise exception 'JOB_NOT_OPEN'; end if;
  if ats_private.job_filled(v_job.id) + ats_private.job_offers_in_flight(v_job.id, new.application_id) + 1
     > greatest(coalesce(v_job.headcount, 1), 1) then raise exception 'HEADCOUNT_FULL'; end if;
  return new;
end $$;
drop trigger if exists offer_proposals_guard on public.offer_proposals;
create trigger offer_proposals_guard before insert or update of status on public.offer_proposals
  for each row execute function ats_private.offer_proposals_guard();

-- 5 DRAFT -> OPEN needs an approved request
create or replace function ats_private.jobs_open_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'OPEN' and (tg_op = 'INSERT' or old.status = 'DRAFT')
     and not exists(select 1 from public.job_approval_requests r where r.job_id = new.id and r.status = 'APPROVED') then
    raise exception 'JOB_APPROVAL_REQUIRED';
  end if;
  return new;
end $$;
drop trigger if exists jobs_aa_open_guard on public.jobs;
create trigger jobs_aa_open_guard before insert or update of status on public.jobs
  for each row execute function ats_private.jobs_open_guard();

-- Approval opens the Job
create or replace function public.ats_decide_job_approval(p_request_id uuid, p_decision text, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); q public.job_approval_requests%rowtype;
begin
  select * into q from public.job_approval_requests where id = p_request_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_decision = 'CANCELLED' then
    if q.requested_by <> v_actor and not exists (select 1 from public.effective_user_roles r where r.user_id = v_actor and r.role = 'ADMIN')
    then raise exception 'ACCESS_DENIED'; end if;
  elsif q.approver_id <> v_actor or not ats_private.is_job_approver(v_actor) then raise exception 'ACCESS_DENIED';
  end if;
  if q.status <> 'PENDING' then raise exception 'ALREADY_DECIDED'; end if;
  if p_decision not in ('APPROVED','REJECTED','CANCELLED') then raise exception 'INVALID_INPUT'; end if;
  if p_decision = 'REJECTED' and nullif(btrim(p_note),'') is null then raise exception 'NOTE_REQUIRED'; end if;
  update public.job_approval_requests set status = p_decision, decision_note = nullif(btrim(p_note),''), decided_at = now() where id = q.id;
  if p_decision = 'APPROVED' then
    update public.jobs set approved_date = ats_private.vn_today() where id = q.job_id;
    update public.jobs set status = 'OPEN', opened_at = coalesce(opened_at, now()),
      job_code = coalesce(job_code, 'ATS-' || upper(replace(id::text, '-', ''))), updated_at = now()
    where id = q.job_id and status = 'DRAFT';
  end if;
  return p_decision;
end $$;

-- 7 Raising headcount reopens a Job that closed because it was full
create or replace function ats_private.jobs_headcount_reopen()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_hired int;
begin
  if old.status = 'CLOSED' and new.status = 'CLOSED' and coalesce(new.headcount, 1) > coalesce(old.headcount, 1) then
    select count(*) into v_hired from public.applications a where a.job_id = new.id and a.stage = 'HIRED';
    if v_hired >= greatest(coalesce(old.headcount, 1), 1) and v_hired < new.headcount then
      new.status := 'OPEN'; new.closed_date := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists jobs_headcount_reopen on public.jobs;
create trigger jobs_headcount_reopen before update of headcount on public.jobs
  for each row execute function ats_private.jobs_headcount_reopen();

-- 6 A no-show after accepting can be marked withdrawn (accepted offer no longer blocks WITHDRAW)
do $$
declare v_def text := pg_get_functiondef('public.ats_close_application(uuid,text,text,text,uuid)'::regprocedure);
  v_old text := 'o.status in (''PENDING'',''APPROVED'',''SENT'',''ACCEPTED'')) then';
  v_new text := '(o.status in (''PENDING'',''APPROVED'',''SENT'') or (o.status = ''ACCEPTED'' and p_kind = ''REJECT''))) then';
begin
  if position(v_old in v_def) = 0 then raise exception 'ats_close_application pattern not found (run application_outcomes_and_weekly_20261208.sql first)'; end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- 4 Close the remaining candidates of a filled / closed Job
create or replace function public.ats_close_remaining_applications(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); r record; v_closed int := 0; v_skipped int := 0;
begin
  if not ats_private.can_manage_application_job(v_actor, p_job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if (select status from public.jobs where id = p_job_id) = 'OPEN'
     and ats_private.job_filled(p_job_id) < (select greatest(coalesce(headcount, 1), 1) from public.jobs where id = p_job_id) then
    raise exception 'JOB_NOT_FILLED';
  end if;
  for r in select a.id from public.applications a where a.job_id = p_job_id and a.status = 'ACTIVE' and a.stage in ('NEW','SCREEN','INTERVIEW')
           and not exists(select 1 from public.offer_proposals o where o.application_id = a.id and o.status = 'ACCEPTED') loop
    begin
      perform public.ats_close_application(r.id, 'REJECT', 'POSITION_FILLED', null, gen_random_uuid());
      v_closed := v_closed + 1;
    exception when others then v_skipped := v_skipped + 1;
    end;
  end loop;
  return jsonb_build_object('closed', v_closed, 'skipped', v_skipped);
end $$;

-- Funnel gets "accepted, waiting for onboarding"
drop function if exists public.ats_job_funnel();
create function public.ats_job_funnel()
returns table(job_id uuid, applications bigint, ever_screen bigint, ever_interview bigint, ever_offer bigint, hired bigint, accepted bigint, active bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if not exists (select 1 from public.app_users u where u.id = v_actor and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  return query
  with reach as (
    select a.id, a.job_id, a.stage, a.status, a.offer_ready_at,
      array(select e.to_stage from public.application_events e where e.application_id = a.id and e.to_stage is not null) as seen
    from public.applications a
    where exists (select 1 from public.effective_user_roles r where r.user_id = v_actor and r.role = 'ADMIN')
       or exists (select 1 from public.job_memberships m where m.job_id = a.job_id and m.user_id = v_actor
                  and m.role in ('TA_RECRUITER','HIRING_MANAGER'))
  )
  select r.job_id, count(*),
    count(*) filter (where r.stage in ('SCREEN','INTERVIEW','HIRED') or r.seen && array['SCREEN','INTERVIEW','HIRED']),
    count(*) filter (where r.stage in ('INTERVIEW','HIRED') or r.seen && array['INTERVIEW','HIRED']),
    count(*) filter (where r.offer_ready_at is not null or r.stage = 'HIRED'
      or exists (select 1 from public.offer_proposals o where o.application_id = r.id and o.status not in ('DRAFT','WITHDRAWN'))),
    count(*) filter (where r.stage = 'HIRED'),
    count(*) filter (where r.status = 'ACTIVE' and exists (select 1 from public.offer_proposals o where o.application_id = r.id and o.status = 'ACCEPTED')),
    count(*) filter (where r.status = 'ACTIVE' and r.stage in ('NEW','SCREEN','INTERVIEW'))
  from reach r group by r.job_id;
end $$;

revoke all on function public.ats_close_remaining_applications(uuid), public.ats_job_funnel() from public, anon;
grant execute on function public.ats_close_remaining_applications(uuid), public.ats_job_funnel(), public.ats_decide_job_approval(uuid,text,text) to authenticated;
revoke all on function ats_private.job_filled(uuid), ats_private.job_offers_in_flight(uuid,uuid) from public, anon, authenticated;

commit;
