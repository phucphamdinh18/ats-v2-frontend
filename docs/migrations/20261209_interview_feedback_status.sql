-- 2026-12-09: "Chờ feedback" must respect submitted interview feedback, not only HM decisions.
-- Bug: ats_job_activity and ats_application_states only looked at interview_decisions. An interview with
-- feedback (interview_feedback) but no formal decision was shown as "Chờ feedback" in the weekly report,
-- Pipeline "Theo tuần", candidate status chips and the recruitment report (late feedback / risk).
-- Rule now (same as get_job_interview_feedback_report and the candidate panel):
--   1. Formal decision exists (interview_decisions)  -> outcome = latest decision (PROCEED / HOLD / DECLINE).
--   2. Else feedback exists (interview_feedback, not deleted):
--        only YES/STRONG_YES -> PROCEED, only NO/STRONG_NO -> DECLINE, both -> MIXED; detail = 'FEEDBACK'.
--   3. Else interview ended -> PENDING ("Chờ feedback"); not ended -> UPCOMING.
-- Rollback: rollback/rollback_interview_feedback_status_20261209.sql

create or replace function public.ats_job_activity(p_job_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 returns table(at timestamp with time zone, application_id uuid, candidate_name text, kind text, round integer, outcome text, detail text)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not ats_private.can_view_application_job(auth.uid(), p_job_id) then raise exception 'ACCESS_DENIED'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'INVALID_INPUT'; end if;
  return query
  with apps as (select a.*, c.full_name from public.applications a join public.candidates c on c.id = a.candidate_id where a.job_id = p_job_id),
  iv as (select i.*, row_number() over (partition by i.application_id order by i.starts_at)::int as rn
         from public.interviews i join apps on apps.id = i.application_id where i.status <> 'CANCELLED'),
  ivr as (
    select i.*,
      (select d.decision from public.interview_decisions d where d.interview_id = i.id order by d.decided_at desc limit 1) as decision,
      coalesce((select bool_or(f.recommendation in ('STRONG_YES','YES')) from public.interview_feedback f where f.interview_id = i.id and f.deleted_at is null), false) as fb_pos,
      coalesce((select bool_or(f.recommendation in ('NO','STRONG_NO')) from public.interview_feedback f where f.interview_id = i.id and f.deleted_at is null), false) as fb_neg
    from iv i)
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
      case
        when i.decision is not null then i.decision
        when i.fb_pos and i.fb_neg then 'MIXED'
        when i.fb_pos then 'PROCEED'
        when i.fb_neg then 'DECLINE'
        when coalesce(i.completed_at, i.ends_at) <= now() then 'PENDING'
        else 'UPCOMING' end,
      case when i.decision is null and (i.fb_pos or i.fb_neg) then 'FEEDBACK' when i.decision is not null then 'DECISION' end
    from ivr i join apps a on a.id = i.application_id where i.starts_at <= now()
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
end $function$;

create or replace function public.ats_application_states(p_job_id uuid)
 returns table(application_id uuid, status text, stage text, outcome_reason text, outcome_note text, closed_from_stage text, closed_round integer, closed_at timestamp with time zone, interview_round integer, next_interview_at timestamp with time zone, awaiting_feedback boolean, last_interview_at timestamp with time zone, offer_status text, offer_expires_at timestamp with time zone)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not ats_private.can_view_application_job(auth.uid(), p_job_id) then raise exception 'ACCESS_DENIED'; end if;
  return query
  select a.id, a.status, a.stage, a.outcome_reason, a.outcome_note, a.closed_from_stage, a.closed_round,
    coalesce(a.rejected_at, a.withdrawn_at),
    ats_private.application_round(a.id),
    (select min(i.starts_at) from public.interviews i where i.application_id = a.id and i.status = 'SCHEDULED' and i.starts_at >= now()),
    -- Only an ACTIVE candidate can be waiting; feedback OR a decision on the latest interview ends the wait.
    a.status = 'ACTIVE' and exists(select 1 from public.interviews i where i.application_id = a.id and i.status <> 'CANCELLED'
           and coalesce(i.completed_at, i.ends_at) <= now()
           and not exists(select 1 from public.interview_decisions d where d.interview_id = i.id)
           and not exists(select 1 from public.interview_feedback f where f.interview_id = i.id and f.deleted_at is null)
           and i.starts_at = (select max(j.starts_at) from public.interviews j where j.application_id = a.id and j.status <> 'CANCELLED')),
    (select max(coalesce(i.completed_at, i.ends_at)) from public.interviews i where i.application_id = a.id and i.status <> 'CANCELLED' and i.starts_at <= now()),
    (select o.status from public.offer_proposals o where o.application_id = a.id order by o.created_at desc limit 1),
    (select o.expires_at from public.offer_proposals o where o.application_id = a.id order by o.created_at desc limit 1)
  from public.applications a where a.job_id = p_job_id;
end $function$;
