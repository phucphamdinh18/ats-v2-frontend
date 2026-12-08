-- ATS TEST (gizkwboagulytbmbkire) only. 2026-12-08.
-- Candidate outcomes (structured reject / withdraw / reopen) + weekly activity feed for Pipeline "Theo tuần".
-- Rollback: rollback/rollback_application_outcomes_and_weekly_20261208.sql
begin;

-- 1. Columns on applications
alter table public.applications
  add column if not exists outcome_reason text,
  add column if not exists outcome_note text,
  add column if not exists closed_from_stage text,
  add column if not exists closed_round int,
  add column if not exists withdrawn_at timestamptz,
  add column if not exists withdrawn_by uuid references public.app_users(id) on delete restrict;

alter table public.applications drop constraint if exists applications_outcome_reason_check;
alter table public.applications add constraint applications_outcome_reason_check check (
  outcome_reason is null or outcome_reason in (
    'FAILED_CV','FAILED_PHONE_SCREEN','FAILED_INTERVIEW','SALARY_MISMATCH','POSITION_FILLED','OTHER_REJECT',
    'ACCEPTED_OTHER_OFFER','COMPENSATION','NO_RESPONSE','PERSONAL','OTHER_WITHDRAW'));
alter table public.applications drop constraint if exists applications_outcome_note_check;
alter table public.applications add constraint applications_outcome_note_check check (outcome_note is null or length(outcome_note) <= 1000);
alter table public.applications drop constraint if exists applications_withdrawn_shape_check;
alter table public.applications add constraint applications_withdrawn_shape_check check (
  (status = 'WITHDRAWN') = (withdrawn_at is not null and withdrawn_by is not null));

-- Backfill old rejections: stage they were rejected from
update public.applications a set closed_from_stage = e.from_stage
from (select distinct on (application_id) application_id, from_stage from public.application_events
      where event_type = 'REJECTED' order by application_id, created_at desc) e
where e.application_id = a.id and a.status = 'REJECTED' and a.closed_from_stage is null;

-- 2. Event shapes: add WITHDRAWN and REOPENED
alter table public.application_events drop constraint application_events_shape_check;
alter table public.application_events add constraint application_events_shape_check check (
  ((event_type = 'CREATED') and from_stage is null and to_stage = 'NEW' and request_id is null)
  or ((event_type = 'MOVED') and from_stage = 'NEW' and to_stage = 'SCREEN' and request_id is not null)
  or ((event_type = 'MOVED') and from_stage = 'SCREEN' and to_stage = 'INTERVIEW' and request_id is not null)
  or ((event_type = 'MOVED') and from_stage = 'INTERVIEW' and to_stage = 'HIRED' and request_id is not null)
  or ((event_type = 'MOVED') and from_stage = 'SCREEN' and to_stage = 'NEW' and request_id is not null)
  or ((event_type = 'MOVED') and from_stage = 'INTERVIEW' and to_stage = 'SCREEN' and request_id is not null)
  or ((event_type = 'REJECTED') and from_stage in ('NEW','SCREEN','INTERVIEW') and to_stage = 'REJECTED' and request_id is not null)
  or ((event_type = 'WITHDRAWN') and from_stage in ('NEW','SCREEN','INTERVIEW') and to_stage = 'REJECTED' and request_id is not null)
  or ((event_type = 'REOPENED') and from_stage = 'REJECTED' and to_stage in ('NEW','SCREEN','INTERVIEW') and request_id is not null)
  or ((event_type = 'ONBOARDING_RECORDED') and from_stage = 'HIRED' and to_stage = 'HIRED' and request_id is not null)
  or ((event_type = 'MOVED') and from_stage = 'INTERVIEW' and to_stage = 'OFFER' and request_id is not null));

-- 3. Helpers
create or replace function ats_private.can_manage_application_job(p_user uuid, p_job uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.app_users u join public.effective_user_roles r on r.user_id = u.id
                where u.id = p_user and u.is_active and r.role = 'ADMIN')
      or exists(select 1 from public.app_users u join public.effective_user_roles r on r.user_id = u.id
                join public.job_memberships m on m.user_id = u.id and m.job_id = p_job and m.role = 'TA_RECRUITER'
                where u.id = p_user and u.is_active and r.role = 'TA_RECRUITER');
$$;
create or replace function ats_private.can_view_application_job(p_user uuid, p_job uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select ats_private.can_manage_application_job(p_user, p_job)
      or exists(select 1 from public.app_users u join public.job_memberships m on m.user_id = u.id
                where u.id = p_user and u.is_active and m.job_id = p_job and m.role in ('TA_RECRUITER','HIRING_MANAGER'));
$$;
create or replace function ats_private.application_round(p_application uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.interviews i where i.application_id = p_application and i.status <> 'CANCELLED';
$$;

-- 4. Reject or withdraw
create or replace function public.ats_close_application(p_application_id uuid, p_kind text, p_reason text, p_note text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); a public.applications%rowtype; v_note text := nullif(btrim(coalesce(p_note,'')), '');
begin
  if p_application_id is null or p_request_id is null or p_kind not in ('REJECT','WITHDRAW') then raise exception 'INVALID_INPUT'; end if;
  if (p_kind = 'REJECT' and p_reason not in ('FAILED_CV','FAILED_PHONE_SCREEN','FAILED_INTERVIEW','SALARY_MISMATCH','POSITION_FILLED','OTHER_REJECT'))
     or (p_kind = 'WITHDRAW' and p_reason not in ('ACCEPTED_OTHER_OFFER','COMPENSATION','NO_RESPONSE','PERSONAL','OTHER_WITHDRAW')) then
    raise exception 'INVALID_REASON';
  end if;
  if p_reason in ('OTHER_REJECT','OTHER_WITHDRAW') and v_note is null then raise exception 'NOTE_REQUIRED'; end if;
  if v_note is not null and length(v_note) > 1000 then raise exception 'INVALID_INPUT'; end if;
  select * into a from public.applications where id = p_application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_manage_application_job(v_actor, a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if a.status in ('REJECTED','WITHDRAWN') and (a.rejection_request_id = p_request_id or a.status = 'WITHDRAWN' and exists(
       select 1 from public.application_events e where e.application_id = a.id and e.request_id = p_request_id)) then
    return jsonb_build_object('application_id', a.id, 'changed', false);
  end if;
  if a.status <> 'ACTIVE' or a.stage not in ('NEW','SCREEN','INTERVIEW') then raise exception 'APPLICATION_NOT_CLOSABLE'; end if;
  if exists(select 1 from public.interviews i where i.application_id = a.id and i.status = 'SCHEDULED') then
    raise exception 'APPLICATION_HAS_SCHEDULED_INTERVIEW';
  end if;
  if exists(select 1 from public.offer_proposals o where o.application_id = a.id and o.status in ('PENDING','APPROVED','SENT','ACCEPTED')) then
    raise exception 'APPLICATION_HAS_OPEN_OFFER';
  end if;
  if p_kind = 'REJECT' then
    update public.applications set stage = 'REJECTED', status = 'REJECTED', rejection_request_id = p_request_id,
      rejected_at = now(), rejected_by = v_actor, rejection_reason = coalesce(v_note, p_reason),
      outcome_reason = p_reason, outcome_note = v_note, closed_from_stage = a.stage,
      closed_round = case when a.stage = 'INTERVIEW' then ats_private.application_round(a.id) end, updated_at = now()
    where id = a.id;
  else
    update public.applications set stage = 'REJECTED', status = 'WITHDRAWN', withdrawn_at = now(), withdrawn_by = v_actor,
      outcome_reason = p_reason, outcome_note = v_note, closed_from_stage = a.stage,
      closed_round = case when a.stage = 'INTERVIEW' then ats_private.application_round(a.id) end, updated_at = now()
    where id = a.id;
  end if;
  insert into public.application_events(application_id, actor_id, event_type, from_stage, to_stage, request_id)
  values (a.id, v_actor, case when p_kind = 'REJECT' then 'REJECTED' else 'WITHDRAWN' end, a.stage, 'REJECTED', p_request_id);
  return jsonb_build_object('application_id', a.id, 'changed', true);
end $$;

-- 5. Reopen
create or replace function public.ats_reopen_application(p_application_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); a public.applications%rowtype; v_to text;
begin
  if p_application_id is null or p_request_id is null then raise exception 'INVALID_INPUT'; end if;
  select * into a from public.applications where id = p_application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;
  if not ats_private.can_manage_application_job(v_actor, a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if exists(select 1 from public.application_events e where e.application_id = a.id and e.request_id = p_request_id and e.event_type = 'REOPENED') then
    return jsonb_build_object('application_id', a.id, 'changed', false);
  end if;
  if a.status not in ('REJECTED','WITHDRAWN') then raise exception 'APPLICATION_NOT_CLOSED'; end if;
  v_to := coalesce(a.closed_from_stage, 'NEW');
  if v_to not in ('NEW','SCREEN','INTERVIEW') then v_to := 'NEW'; end if;
  update public.applications set stage = v_to, status = 'ACTIVE', rejection_request_id = null, rejected_at = null, rejected_by = null,
    rejection_reason = null, withdrawn_at = null, withdrawn_by = null, outcome_reason = null, outcome_note = null,
    closed_from_stage = null, closed_round = null, updated_at = now()
  where id = a.id;
  insert into public.application_events(application_id, actor_id, event_type, from_stage, to_stage, request_id)
  values (a.id, v_actor, 'REOPENED', 'REJECTED', v_to, p_request_id);
  return jsonb_build_object('application_id', a.id, 'changed', true, 'stage', v_to);
end $$;

-- 6. Per-application status for the Pipeline table
create or replace function public.ats_application_states(p_job_id uuid)
returns table(application_id uuid, status text, stage text, outcome_reason text, outcome_note text, closed_from_stage text,
  closed_round int, closed_at timestamptz, interview_round int, next_interview_at timestamptz, awaiting_feedback boolean,
  last_interview_at timestamptz, offer_status text, offer_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ats_private.can_view_application_job(auth.uid(), p_job_id) then raise exception 'ACCESS_DENIED'; end if;
  return query
  select a.id, a.status, a.stage, a.outcome_reason, a.outcome_note, a.closed_from_stage, a.closed_round,
    coalesce(a.rejected_at, a.withdrawn_at),
    ats_private.application_round(a.id),
    (select min(i.starts_at) from public.interviews i where i.application_id = a.id and i.status = 'SCHEDULED' and i.starts_at >= now()),
    exists(select 1 from public.interviews i where i.application_id = a.id and i.status <> 'CANCELLED'
           and coalesce(i.completed_at, i.ends_at) <= now()
           and not exists(select 1 from public.interview_decisions d where d.interview_id = i.id)
           and i.starts_at = (select max(j.starts_at) from public.interviews j where j.application_id = a.id and j.status <> 'CANCELLED')),
    (select max(coalesce(i.completed_at, i.ends_at)) from public.interviews i where i.application_id = a.id and i.status <> 'CANCELLED' and i.starts_at <= now()),
    (select o.status from public.offer_proposals o where o.application_id = a.id order by o.created_at desc limit 1),
    (select o.expires_at from public.offer_proposals o where o.application_id = a.id order by o.created_at desc limit 1)
  from public.applications a where a.job_id = p_job_id;
end $$;

-- 7. Weekly activity feed (one row per event; the UI groups by week, GMT+7)
create or replace function public.ats_job_activity(p_job_id uuid, p_from timestamptz, p_to timestamptz)
returns table(at timestamptz, application_id uuid, candidate_name text, kind text, round int, outcome text, detail text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ats_private.can_view_application_job(auth.uid(), p_job_id) then raise exception 'ACCESS_DENIED'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'INVALID_INPUT'; end if;
  return query
  with apps as (select a.*, c.full_name from public.applications a join public.candidates c on c.id = a.candidate_id where a.job_id = p_job_id),
  iv as (select i.*, row_number() over (partition by i.application_id order by i.starts_at)::int as rn
         from public.interviews i join apps on apps.id = i.application_id where i.status <> 'CANCELLED')
  select x.at, x.application_id, x.full_name, x.kind, x.round, x.outcome, x.detail from (
    select a.created_at as at, a.id as application_id, a.full_name, 'NEW'::text as kind, null::int as round, null::text as outcome, a.source as detail from apps a
    union all
    select e.created_at, a.id, a.full_name, case when e.to_stage = 'HIRED' then 'HIRED' when e.to_stage = 'OFFER' then 'OFFER_READY' else 'MOVED_' || e.to_stage end,
      null, null, e.from_stage
    from public.application_events e join apps a on a.id = e.application_id
    where e.event_type = 'MOVED' and ((e.from_stage = 'NEW' and e.to_stage = 'SCREEN') or (e.from_stage = 'SCREEN' and e.to_stage = 'INTERVIEW')
      or e.to_stage in ('HIRED','OFFER'))
    union all
    select i.created_at, a.id, a.full_name, 'INTERVIEW_SCHEDULED', i.rn, null, null from iv i join apps a on a.id = i.application_id
    union all
    select i.starts_at, a.id, a.full_name, 'INTERVIEW_HELD', i.rn,
      coalesce((select d.decision from public.interview_decisions d where d.interview_id = i.id order by d.decided_at desc limit 1),
               case when coalesce(i.completed_at, i.ends_at) <= now() then 'PENDING' else 'UPCOMING' end), null
    from iv i join apps a on a.id = i.application_id where i.starts_at <= now()
    union all
    select coalesce(o.submitted_at, o.created_at), a.id, a.full_name, 'OFFER', null, o.status, null
    from public.offer_proposals o join apps a on a.id = o.application_id where o.status <> 'DRAFT'
    union all
    select o.responded_at, a.id, a.full_name, 'OFFER_DECLINED', null, null, o.response_note
    from public.offer_proposals o join apps a on a.id = o.application_id where o.status = 'DECLINED' and o.responded_at is not null
    union all
    select a.rejected_at, a.id, a.full_name, 'REJECTED', a.closed_round, a.outcome_reason, coalesce(a.closed_from_stage, '')
    from apps a where a.status = 'REJECTED'
    union all
    select a.withdrawn_at, a.id, a.full_name, 'WITHDRAWN', a.closed_round, a.outcome_reason, coalesce(a.closed_from_stage, '')
    from apps a where a.status = 'WITHDRAWN'
  ) x where x.at >= p_from and x.at < p_to order by x.at desc;
end $$;

revoke all on function public.ats_close_application(uuid,text,text,text,uuid), public.ats_reopen_application(uuid,uuid),
  public.ats_application_states(uuid), public.ats_job_activity(uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.ats_close_application(uuid,text,text,text,uuid), public.ats_reopen_application(uuid,uuid),
  public.ats_application_states(uuid), public.ats_job_activity(uuid,timestamptz,timestamptz) to authenticated;
revoke all on function ats_private.can_manage_application_job(uuid,uuid), ats_private.can_view_application_job(uuid,uuid),
  ats_private.application_round(uuid) from public, anon, authenticated;

commit;
