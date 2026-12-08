-- TEST only (gizkwboagulytbmbkire). 2026-12-08.
-- Cho phép xác nhận onboard với ngày trong tương lai (tối đa 365 ngày tới),
-- để TA chốt ngày onboard ngay khi ứng viên nhận offer và chuyển Hired.
-- Rollback: rollback/rollback_confirm_onboarding_future_date_20261208.sql
begin;
CREATE OR REPLACE FUNCTION public.confirm_offer_onboarding(p_actor uuid, p_offer_id uuid, p_request_id uuid, p_actual_onboarding_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.applications%rowtype;
  o public.offer_proposals%rowtype;
begin
  if p_actor is null or p_offer_id is null or p_request_id is null
    or p_actual_onboarding_date is null
    or p_actual_onboarding_date > (clock_timestamp() at time zone 'Asia/Bangkok')::date + 365
  then raise exception 'INVALID_ONBOARDING_DATE'; end if;

  perform pg_advisory_xact_lock(hashtextextended('application-onboarding:' || p_request_id::text,0));
  select * into o from public.offer_proposals where id=p_offer_id;
  if not found or o.workflow_version<>2 then raise exception 'OFFER_NOT_FOUND'; end if;
  select * into a from public.applications where id=o.application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;
  select * into o from public.offer_proposals where id=p_offer_id for update;
  if not found or o.application_id is distinct from a.id then raise exception 'OFFER_NOT_FOUND'; end if;
  if not ats_private.offer_manager(p_actor,a.job_id) then raise exception 'OFFER_ACCESS_REQUIRED'; end if;
  if o.status<>'ACCEPTED' then raise exception 'OFFER_NOT_ACCEPTED'; end if;
  if a.onboarding_request_id=p_request_id then
    if a.onboarding_confirmed_by is distinct from p_actor or a.actual_onboarding_date is distinct from p_actual_onboarding_date
      then raise exception 'INVALID_REQUEST_REUSE'; end if;
    return jsonb_build_object('offer_id',o.id,'changed',false);
  end if;
  if a.onboarding_request_id is not null then raise exception 'APPLICATION_ONBOARDING_ALREADY_RECORDED'; end if;
  if exists(select 1 from public.applications where onboarding_request_id=p_request_id)
    then raise exception 'INVALID_REQUEST_REUSE'; end if;
  if not ((a.status='ACTIVE' and a.stage='INTERVIEW' and a.offer_ready_at is not null)
    or (a.status='HIRED' and a.stage='HIRED'))
    then raise exception 'APPLICATION_NOT_READY'; end if;

  update public.applications set stage='HIRED',status='HIRED',onboarding_request_id=p_request_id,
    actual_onboarding_date=p_actual_onboarding_date,onboarding_confirmed_by=p_actor,
    onboarding_confirmed_at=clock_timestamp(),updated_at=clock_timestamp() where id=a.id;
  if a.stage<>'HIRED' then
    insert into public.application_events(application_id,actor_id,event_type,from_stage,to_stage,request_id)
    values(a.id,p_actor,'MOVED','INTERVIEW','HIRED',gen_random_uuid());
  end if;
  insert into public.application_events(application_id,actor_id,event_type,from_stage,to_stage,request_id)
  values(a.id,p_actor,'ONBOARDING_RECORDED','HIRED','HIRED',p_request_id);
  return jsonb_build_object('offer_id',o.id,'changed',true);
end
$function$;
commit;
