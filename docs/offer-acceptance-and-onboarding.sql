-- Acceptance records the candidate response. Actual onboarding is the Hired transition.
CREATE OR REPLACE FUNCTION public.record_offer_response(p_actor uuid, p_offer_id uuid, p_request_id uuid, p_accept boolean, p_note text DEFAULT NULL::text)
 RETURNS TABLE(offer_id uuid, changed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.offer_proposals%rowtype;
  a public.applications%rowtype;
  allowed boolean;
  response_status text := case when p_accept then 'ACCEPTED' else 'DECLINED' end;
  v_response_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_actor is null or p_offer_id is null or p_request_id is null
    or p_accept is null or length(coalesce(p_note, '')) > 4000 then
    raise exception 'INVALID_INPUT';
  end if;

  select * into o from public.offer_proposals where id = p_offer_id;
  if not found then raise exception 'OFFER_NOT_FOUND'; end if;
  select * into a from public.applications where id = o.application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;

  select * into o from public.offer_proposals where id = p_offer_id for update;
  if not found or o.application_id is distinct from a.id then raise exception 'OFFER_NOT_FOUND'; end if;

  select exists (
    select 1 from public.app_users u join public.effective_user_roles r on r.user_id = u.id
    where u.id = p_actor and u.is_active and r.role = 'ADMIN'
  ) or exists (
    select 1 from public.app_users u
    join public.effective_user_roles r on r.user_id = u.id and r.role = 'TA_RECRUITER'
    join public.job_memberships m on m.user_id = u.id
      and m.job_id = a.job_id and m.role = 'TA_RECRUITER'
    where u.id = p_actor and u.is_active
  ) into allowed;
  if not allowed then raise exception 'OFFER_ACCESS_REQUIRED'; end if;

  -- Recheck current access even for retries. A request has one immutable meaning.
  if o.response_request_id = p_request_id then
    if o.status is distinct from response_status
      or o.response_note is distinct from v_response_note
      or not exists (
        select 1 from public.offer_events e where e.offer_id = o.id
          and e.event_type = response_status and e.actor_id = p_actor
      ) then raise exception 'INVALID_REQUEST_REUSE'; end if;
    return query select o.id, false;
    return;
  end if;

  -- No global expiry sweep here. The dedicated service runner persists EXPIRED.
  -- Wall clock is checked after row locks, including time spent waiting for them.
  if o.status = 'EXPIRED'
    or (o.status = 'SENT' and o.expires_at <= clock_timestamp()) then
    raise exception 'OFFER_EXPIRED';
  end if;
  if o.status <> 'SENT' then raise exception 'OFFER_NOT_SENT'; end if;
  if a.status <> 'ACTIVE' or a.stage <> 'INTERVIEW' or (o.workflow_version = 2 and a.offer_ready_at is null) then
    raise exception 'APPLICATION_NOT_READY';
  end if;

  update public.offer_proposals set status = response_status,
    response_request_id = p_request_id, responded_at = clock_timestamp(),
    response_note = v_response_note, updated_at = clock_timestamp()
  where id = o.id;
  insert into public.offer_events(offer_id, actor_id, event_type)
  values(o.id, p_actor, response_status);
  return query select o.id, true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.read_offer_workflow(p_actor uuid, p_offer_id uuid DEFAULT NULL::uuid, p_job_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 if p_actor is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then raise exception 'INVALID_INPUT';end if;
 if p_offer_id is not null and not exists(select 1 from public.offer_proposals o join public.applications a on a.id=o.application_id where o.id=p_offer_id and o.workflow_version=2 and
 (ats_private.offer_manager(p_actor,a.job_id) or (o.approver_id=p_actor and ats_private.offer_approver(p_actor,a.job_id)))) then raise exception 'OFFER_ACCESS_REQUIRED';end if;
 select coalesce(jsonb_agg(x.payload order by x.created_at desc,x.id desc),'[]'::jsonb) into v_result from (
 select o.id,o.created_at,jsonb_build_object('id',o.id,'application_id',o.application_id,'candidate_name',c.full_name,'job_title',j.title,'job_id',a.job_id,'status',o.status,'version',o.proposal_version,'revision',o.revision,
 'fields',o.proposal_fields,'snapshot',o.proposal_snapshot,'approver_id',o.approver_id,'template_id',o.letter_template_id,'decision_note',o.decision_note,'created_at',o.created_at,'sent_at',o.sent_at,
 'actual_onboarding_date',a.actual_onboarding_date,
 'can_record_response',o.status='SENT' and o.expires_at>now() and a.status='ACTIVE' and a.stage='INTERVIEW' and a.offer_ready_at is not null and ats_private.offer_manager(p_actor,a.job_id),
 'can_confirm_onboarding',o.status='ACCEPTED' and a.actual_onboarding_date is null and ((a.status='ACTIVE' and a.stage='INTERVIEW' and a.offer_ready_at is not null) or (a.stage='HIRED' and a.status='HIRED')) and ats_private.offer_manager(p_actor,a.job_id),
 'can_edit',o.status='DRAFT' and ats_private.offer_manager(p_actor,a.job_id),
 'can_approve',o.status='PENDING' and o.approver_id=p_actor and ats_private.offer_approver(p_actor,a.job_id),
 'deliveries',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind,'state',m.state,'error_code',m.error_code,'completed_at',m.completed_at,'drive_pdf_id',m.drive_pdf_id)) from public.offer_mail_outbox m where m.offer_id=o.id),'[]'::jsonb),
 'events',case when p_offer_id is not null then coalesce((select jsonb_agg(jsonb_build_object('type',e.event_type,'actor_name',u.display_name,'at',e.created_at) order by e.created_at,e.id) from public.offer_events e left join public.app_users u on u.id=e.actor_id where e.offer_id=o.id),'[]'::jsonb) else '[]'::jsonb end) as payload
 from public.offer_proposals o join public.applications a on a.id=o.application_id join public.candidates c on c.id=a.candidate_id join public.jobs j on j.id=a.job_id
 where o.workflow_version=2 and (p_offer_id is null or o.id=p_offer_id) and (p_job_id is null or a.job_id=p_job_id)
 and (ats_private.offer_manager(p_actor,a.job_id) or (o.approver_id=p_actor and ats_private.offer_approver(p_actor,a.job_id)))
 order by o.created_at desc,o.id desc limit p_limit offset p_offset) x;
 return v_result;
end $function$
;
CREATE OR REPLACE FUNCTION public.move_application_back(p_actor uuid, p_request_id uuid, p_application_id uuid, p_target_stage text)
 RETURNS TABLE(application_id uuid, changed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_application public.applications%rowtype;
  v_prior public.application_events%rowtype;
  v_expected_from text;
  v_has_scheduled_interview boolean := false;
begin
  if p_actor is null or p_request_id is null or p_application_id is null
    or p_target_stage not in ('NEW','SCREEN') then
    raise exception 'INVALID_INPUT';
  end if;

  v_expected_from := case p_target_stage
    when 'NEW' then 'SCREEN'
    when 'SCREEN' then 'INTERVIEW'
  end;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application-back:' || p_request_id::text, 0));

  select * into v_prior from public.application_events e where e.request_id = p_request_id;
  if found and (v_prior.application_id <> p_application_id
    or v_prior.event_type <> 'MOVED'
    or v_prior.from_stage <> v_expected_from
    or v_prior.to_stage <> p_target_stage) then
    raise exception 'INVALID_REQUEST_REUSE';
  end if;

  select * into v_application from public.applications a
    where a.id = p_application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;

  if not exists (
    select 1 from public.app_users u where u.id = p_actor and u.is_active
      and (exists (select 1 from public.effective_user_roles r
        where r.user_id = u.id and r.role = 'ADMIN')
        or (exists (select 1 from public.effective_user_roles r
          where r.user_id = u.id and r.role = 'TA_RECRUITER')
          and exists (select 1 from public.job_memberships m
            where m.user_id = u.id and m.job_id = v_application.job_id
              and m.role = 'TA_RECRUITER')))
  ) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;

  if v_prior.id is not null then
    return query select v_application.id, false;
    return;
  end if;

  if v_application.status <> 'ACTIVE'
    or v_application.stage <> v_expected_from then
    raise exception 'INVALID_STAGE_TRANSITION';
  end if;

  -- Avoid binding an optional relation at function compile time. Environments
  -- without interview scheduling can still move Applications backwards.
  if pg_catalog.to_regclass('public.interviews') is not null then
    execute
      'select exists (select 1 from public.interviews i'
      || ' where i.application_id = $1 and i.status = $2)'
      into v_has_scheduled_interview
      using v_application.id, 'SCHEDULED';
    if v_has_scheduled_interview then
      raise exception 'APPLICATION_HAS_SCHEDULED_INTERVIEW';
    end if;
  end if;

  if exists (
    select 1 from public.offer_proposals o
    where o.application_id = v_application.id and o.status in ('PENDING','APPROVED','SENT','ACCEPTED')
  ) then raise exception 'APPLICATION_HAS_OPEN_OFFER'; end if;

  update public.applications set stage = p_target_stage, updated_at = pg_catalog.now()
    where id = v_application.id;
  insert into public.application_events
    (application_id, actor_id, event_type, from_stage, to_stage, request_id)
    values (v_application.id, p_actor, 'MOVED', v_expected_from, p_target_stage, p_request_id);

  return query select v_application.id, true;
end;
$function$
;
create function public.confirm_offer_onboarding(
  p_actor uuid, p_offer_id uuid, p_request_id uuid, p_actual_onboarding_date date
) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  a public.applications%rowtype;
  o public.offer_proposals%rowtype;
begin
  if p_actor is null or p_offer_id is null or p_request_id is null
    or p_actual_onboarding_date is null
    or p_actual_onboarding_date > (clock_timestamp() at time zone 'Asia/Bangkok')::date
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
$$;
revoke all on function public.confirm_offer_onboarding(uuid,uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.confirm_offer_onboarding(uuid,uuid,uuid,date) to service_role;
CREATE OR REPLACE FUNCTION public.save_offer_workflow_draft(p_actor uuid, p_request_id uuid, p_application_id uuid, p_fields jsonb, p_offer_id uuid DEFAULT NULL::uuid, p_expected_revision integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.applications%rowtype;o public.offer_proposals%rowtype;prior public.offer_workflow_requests%rowtype;v_input jsonb;v_result jsonb;salary numeric;start_on date;v_fields jsonb;
begin
 if p_request_id is null or p_application_id is null or p_fields is null or jsonb_typeof(p_fields)<>'object' then raise exception 'INVALID_INPUT';end if;
 select * into a from public.applications where id=p_application_id for update;
 if not found then raise exception 'APPLICATION_NOT_FOUND';end if;
 if not ats_private.offer_manager(p_actor,a.job_id) then raise exception 'OFFER_ACCESS_REQUIRED';end if;
 v_input:=jsonb_build_object('application',p_application_id,'offer',p_offer_id,'revision',p_expected_revision,'fields',p_fields);
 perform pg_advisory_xact_lock(hashtextextended('offer-workflow:'||p_request_id::text,0));
 select * into prior from public.offer_workflow_requests where request_id=p_request_id;
 if found then if prior.actor_id<>p_actor or prior.action<>'draft' or prior.input<>v_input then raise exception 'INVALID_REQUEST_REUSE';end if;return prior.result;end if;
 if a.status<>'ACTIVE' or a.stage<>'INTERVIEW' or a.offer_ready_at is null then raise exception 'APPLICATION_NOT_READY';end if;
 if exists(select 1 from unnest(array['level','department','function','currency','salary_period','start_date']) k where jsonb_typeof(p_fields->k) is distinct from 'string')
 or exists(select 1 from unnest(array['benefits','notes']) k where p_fields ? k and jsonb_typeof(p_fields->k) is distinct from 'string')
 or exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('level','department','function','salary','currency','salary_period','start_date','benefits','notes','team_decision'))
 or (p_fields ? 'team_decision' and (jsonb_typeof(p_fields->'team_decision') is distinct from 'string'
  or p_fields->>'team_decision' not in ('PROCEED','HOLD','DECLINE')))
 or coalesce(p_fields->>'level','')='' or length(p_fields->>'level')>40
 or coalesce(p_fields->>'department','')='' or length(p_fields->>'department')>160
 or coalesce(p_fields->>'function','')='' or length(p_fields->>'function')>160
 or coalesce(p_fields->>'currency','') !~ '^[A-Z]{3}$'
 or coalesce(p_fields->>'salary_period','') not in ('MONTH','YEAR')
 or jsonb_typeof(p_fields->'salary') is distinct from 'number'
 or coalesce(p_fields->>'start_date','') !~ '^\d{4}-\d{2}-\d{2}$'
 or length(coalesce(p_fields->>'benefits',''))>4000 or length(coalesce(p_fields->>'notes',''))>4000 then raise exception 'INVALID_INPUT';end if;
 begin salary:=(p_fields->>'salary')::numeric;start_on:=(p_fields->>'start_date')::date;
 exception when others then raise exception 'INVALID_INPUT';end;
 if salary<=0 or salary>999999999999.99 or salary<>round(salary,2) then raise exception 'INVALID_INPUT';end if;
 v_fields := p_fields;
 if p_fields ? 'team_decision' then
  v_fields := v_fields || jsonb_build_object('team_decided_by', p_actor, 'team_decided_at', now());
 end if;
 if p_offer_id is null then
  if exists(select 1 from public.offer_proposals where application_id=a.id and status in ('DRAFT','PENDING','APPROVED','SENT','ACCEPTED')) then raise exception 'OFFER_ALREADY_OPEN';end if;
  insert into public.offer_proposals(application_id,currency,base_salary,proposed_start_date,notes,status,created_by,create_request_id,workflow_version,proposal_version,proposal_fields)
  values(a.id,p_fields->>'currency',salary,start_on,p_fields->>'notes','DRAFT',p_actor,p_request_id,2,
  coalesce((select max(proposal_version) from public.offer_proposals where application_id=a.id),0)+1,v_fields) returning * into o;
 else
  select * into o from public.offer_proposals where id=p_offer_id for update;
  if not found or o.application_id<>a.id or o.workflow_version<>2 then raise exception 'OFFER_NOT_FOUND';end if;
  if o.status<>'DRAFT' then raise exception 'OFFER_IMMUTABLE';end if;
  if p_expected_revision is distinct from o.revision then raise exception 'STALE_OFFER';end if;
  update public.offer_proposals set currency=p_fields->>'currency',base_salary=salary,proposed_start_date=start_on,notes=p_fields->>'notes',proposal_fields=v_fields,revision=revision+1,updated_at=now() where id=o.id returning * into o;
 end if;
 insert into public.offer_events(offer_id,actor_id,event_type) values(o.id,p_actor,'DRAFT_SAVED');
 v_result:=jsonb_build_object('offer_id',o.id,'revision',o.revision,'status',o.status,'version',o.proposal_version);
 insert into public.offer_workflow_requests values(p_request_id,p_actor,'draft',v_input,v_result,now());
 return v_result;
end $function$
;
CREATE OR REPLACE FUNCTION public.reject_application(p_actor uuid, p_application_id uuid, p_request_id uuid, p_reason text)
 RETURNS TABLE(application_id uuid, rejected boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.applications%rowtype;
  is_admin boolean;
begin
  if p_actor is null or p_application_id is null or p_request_id is null
    or length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception 'INVALID_INPUT';
  end if;

  select * into a from public.applications where id = p_application_id for update;
  if not found then raise exception 'APPLICATION_NOT_FOUND'; end if;

  select exists(
    select 1 from public.app_users u
    join public.effective_user_roles r on r.user_id = u.id
    where u.id = p_actor and u.is_active and r.role = 'ADMIN'
  ) into is_admin;
  if not is_admin and not exists(
    select 1 from public.app_users u
    join public.effective_user_roles r on r.user_id = u.id
    join public.job_memberships m on m.user_id = u.id and m.job_id = a.job_id and m.role = 'TA_RECRUITER'
    where u.id = p_actor and u.is_active and r.role = 'TA_RECRUITER'
  ) then
    raise exception 'APPLICATION_ACCESS_REQUIRED';
  end if;

  if a.status = 'REJECTED' then
    if a.rejection_request_id = p_request_id then
      return query select a.id, false;
      return;
    end if;
    raise exception 'APPLICATION_ALREADY_REJECTED';
  end if;
  if a.status <> 'ACTIVE' or a.stage not in ('NEW','SCREEN','INTERVIEW') then
    raise exception 'APPLICATION_NOT_REJECTABLE';
  end if;
  if exists(
    select 1 from public.interviews i
    where i.application_id = a.id and i.status = 'SCHEDULED'
  ) then
    raise exception 'APPLICATION_HAS_SCHEDULED_INTERVIEW';
  end if;
  if exists(
    select 1 from public.offer_proposals o
    where o.application_id = a.id and o.status in ('PENDING','APPROVED','SENT','ACCEPTED')
  ) then
    raise exception 'APPLICATION_HAS_OPEN_OFFER';
  end if;

  update public.applications
  set stage = 'REJECTED', status = 'REJECTED',
      rejection_request_id = p_request_id, rejected_at = now(), rejected_by = p_actor,
      rejection_reason = btrim(p_reason), updated_at = now()
  where id = a.id;
  insert into public.application_events(application_id, actor_id, event_type, from_stage, to_stage, request_id)
  values(a.id, p_actor, 'REJECTED', a.stage, 'REJECTED', p_request_id);

  return query select a.id, true;
end;
$function$
;
