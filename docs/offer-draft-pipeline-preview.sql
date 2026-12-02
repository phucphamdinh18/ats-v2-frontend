-- Stage Offer is a view of the existing versioned proposal lifecycle.
-- Existing SECURITY DEFINER functions retain their grants and permissions.

CREATE OR REPLACE FUNCTION public.list_application_offer_lane(p_actor uuid, p_job_id uuid)
 RETURNS TABLE(application_id uuid, offer_status text, application jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_actor is null
    or p_job_id is null
    or not exists (
      select 1 from public.app_users u
      where u.id = p_actor and u.is_active
    )
    or not (
      exists (
        select 1 from public.effective_user_roles ur
        where ur.user_id = p_actor and ur.role = 'ADMIN'
      )
      or (
        exists (
          select 1 from public.effective_user_roles ur
          where ur.user_id = p_actor and ur.role = 'TA_RECRUITER'
        )
        and exists (
          select 1 from public.job_memberships jm
          where jm.user_id = p_actor
            and jm.job_id = p_job_id
            and jm.role = 'TA_RECRUITER'
        )
      )
    )
  then
    raise exception using message = 'OFFER_BOARD_ACCESS_REQUIRED';
  end if;

  return query
  with ranked as (
    select
      o.application_id,
      o.status,
      row_number() over (
        partition by o.application_id
        order by o.created_at desc, o.id desc
      ) as offer_rank
    from public.offer_proposals o
    join public.applications a on a.id = o.application_id
    where a.job_id = p_job_id
      and ((a.status = 'ACTIVE' and a.stage = 'INTERVIEW' and o.workflow_version = 2 and o.status in ('DRAFT', 'PENDING', 'APPROVED', 'SENT', 'ACCEPTED'))
        or (o.workflow_version = 1 and o.status in ('PENDING', 'APPROVED')))
  )
  select
    a.id,
    ranked.status,
    jsonb_build_object(
      'application_id', a.id,
      'candidate_id', a.candidate_id,
      'candidate_name', c.full_name,
      'stage', a.stage,
      'status', a.status,
      'source', a.source,
      'created_at', a.created_at
    )
  from ranked
  join public.applications a on a.id = ranked.application_id
  join public.candidates c on c.id = a.candidate_id
  where ranked.offer_rank = 1
  order by a.created_at desc;
end;
$function$
;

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
 if a.status<>'ACTIVE' or a.stage<>'INTERVIEW' then raise exception 'APPLICATION_NOT_READY';end if;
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
  if exists(select 1 from public.offer_proposals where application_id=a.id and status in ('DRAFT','PENDING','APPROVED','SENT')) then raise exception 'OFFER_ALREADY_OPEN';end if;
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

CREATE OR REPLACE FUNCTION public.submit_offer_workflow(p_actor uuid, p_offer_id uuid, p_request_id uuid, p_expected_revision integer, p_approver_id uuid, p_template_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.offer_proposals%rowtype;a public.applications%rowtype;c public.candidates%rowtype;j public.jobs%rowtype;v_email text;v_input jsonb;v_result jsonb;prior public.offer_workflow_requests%rowtype;
begin
 if p_request_id is null then raise exception 'INVALID_INPUT';end if;
 select * into o from public.offer_proposals where id=p_offer_id;
 if not found or o.workflow_version<>2 then raise exception 'OFFER_NOT_FOUND';end if;
 select * into a from public.applications where id=o.application_id for update;
 select * into o from public.offer_proposals where id=p_offer_id for update;
 if not found or o.workflow_version<>2 or o.application_id is distinct from a.id then raise exception 'OFFER_NOT_FOUND';end if;
 if not ats_private.offer_manager(p_actor,a.job_id) then raise exception 'OFFER_ACCESS_REQUIRED';end if;
 v_input:=jsonb_build_object('offer',o.id,'revision',p_expected_revision,'approver',p_approver_id,'template',p_template_id);
 perform pg_advisory_xact_lock(hashtextextended('offer-workflow:'||p_request_id::text,0));
 select * into prior from public.offer_workflow_requests where request_id=p_request_id;
 if found then if prior.actor_id<>p_actor or prior.action<>'submit' or prior.input<>v_input then raise exception 'INVALID_REQUEST_REUSE';end if;return prior.result;end if;
 if o.status<>'DRAFT' then raise exception 'OFFER_IMMUTABLE';end if;
 if p_expected_revision is distinct from o.revision then raise exception 'STALE_OFFER';end if;
 if not (a.status = 'ACTIVE' and a.stage = 'INTERVIEW' and o.workflow_version = 2 and o.status in ('DRAFT', 'PENDING', 'APPROVED', 'SENT', 'ACCEPTED')) or o.proposal_fields->>'team_decision' is distinct from 'PROCEED' then raise exception 'APPLICATION_NOT_READY';end if;
 if not ats_private.offer_approver(p_approver_id,a.job_id) or p_approver_id in (p_actor,o.created_by) then raise exception 'OFFER_APPROVAL_REQUIRED';end if;
 if not exists(select 1 from public.offer_letter_templates where id=p_template_id) then raise exception 'TEMPLATE_REQUIRED';end if;
 select email into v_email from auth.users where id=p_approver_id;
 select * into c from public.candidates where id=a.candidate_id;
 select * into j from public.jobs where id=a.job_id;
 if coalesce(c.email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'CANDIDATE_EMAIL_REQUIRED';end if;
 update public.offer_proposals set status='PENDING',approver_id=p_approver_id,letter_template_id=p_template_id,submitted_at=now(),updated_at=now(),
 proposal_snapshot=proposal_fields||jsonb_build_object('candidate_name',c.full_name,'candidate_email',c.email,'job_id',j.id,'job_code',j.job_code,'job_title',j.title,'offer_id',o.id,'version',o.proposal_version)
 where id=o.id;
 insert into public.offer_mail_outbox(offer_id,kind,recipient) values(o.id,'APPROVAL_REQUEST',v_email);
 insert into public.offer_events(offer_id,actor_id,event_type) values(o.id,p_actor,'SUBMITTED');
 v_result:=jsonb_build_object('offer_id',o.id,'status','PENDING');
 insert into public.offer_workflow_requests values(p_request_id,p_actor,'submit',v_input,v_result,now());return v_result;
end $function$
;
