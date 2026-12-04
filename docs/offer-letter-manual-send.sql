-- Preview: TA sends the candidate letter after DH/CEO approval.

begin;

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
 if not (a.status = 'ACTIVE' and a.stage = 'INTERVIEW' and a.offer_ready_at is not null and o.workflow_version = 2 and o.status in ('DRAFT', 'PENDING', 'APPROVED', 'SENT', 'ACCEPTED')) or o.proposal_fields->>'team_decision' is distinct from 'PROCEED' then raise exception 'APPLICATION_NOT_READY';end if;
 if not ats_private.offer_approver(p_approver_id,a.job_id) or p_approver_id in (p_actor,o.created_by) then raise exception 'OFFER_APPROVAL_REQUIRED';end if;
 select email into v_email from auth.users where id=p_approver_id;
 select * into c from public.candidates where id=a.candidate_id;
 select * into j from public.jobs where id=a.job_id;
 if coalesce(c.email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'CANDIDATE_EMAIL_REQUIRED';end if;
 update public.offer_proposals set status='PENDING',approver_id=p_approver_id,letter_template_id=null,submitted_at=now(),updated_at=now(),
 proposal_snapshot=proposal_fields||jsonb_build_object('candidate_name',c.full_name,'candidate_email',c.email,'job_id',j.id,'job_code',j.job_code,'job_title',j.title,'offer_id',o.id,'version',o.proposal_version)
 where id=o.id;
 insert into public.offer_mail_outbox(offer_id,kind,recipient) values(o.id,'APPROVAL_REQUEST',v_email);
 insert into public.offer_events(offer_id,actor_id,event_type) values(o.id,p_actor,'SUBMITTED');
 v_result:=jsonb_build_object('offer_id',o.id,'status','PENDING');
 insert into public.offer_workflow_requests values(p_request_id,p_actor,'submit',v_input,v_result,now());return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.decide_offer_workflow(p_actor uuid, p_offer_id uuid, p_request_id uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.offer_proposals%rowtype;a public.applications%rowtype;v_input jsonb;v_result jsonb;prior public.offer_workflow_requests%rowtype;
begin
 if p_request_id is null or p_approve is null or length(coalesce(p_note,''))>4000 or (not p_approve and nullif(btrim(p_note),'') is null) then raise exception 'INVALID_INPUT';end if;
 select * into o from public.offer_proposals where id=p_offer_id for update;
 if not found or o.workflow_version<>2 then raise exception 'OFFER_NOT_FOUND';end if;
 select * into a from public.applications where id=o.application_id;
 if o.approver_id is distinct from p_actor or not ats_private.offer_approver(p_actor,a.job_id) then raise exception 'OFFER_APPROVAL_REQUIRED';end if;
 v_input:=jsonb_build_object('offer',o.id,'approve',p_approve,'note',nullif(btrim(p_note),''));
 perform pg_advisory_xact_lock(hashtextextended('offer-workflow:'||p_request_id::text,0));
 select * into prior from public.offer_workflow_requests where request_id=p_request_id;
 if found then if prior.actor_id<>p_actor or prior.action<>'decide' or prior.input<>v_input then raise exception 'INVALID_REQUEST_REUSE';end if;return prior.result;end if;
 if o.status<>'PENDING' then raise exception 'OFFER_ALREADY_DECIDED';end if;
 if a.status<>'ACTIVE' or a.stage<>'INTERVIEW' then raise exception 'APPLICATION_NOT_READY';end if;
 update public.offer_proposals set status=case when p_approve then 'APPROVED' else 'REJECTED' end,decision_request_id=p_request_id,decided_by=p_actor,decided_at=now(),decision_note=nullif(btrim(p_note),''),updated_at=now() where id=o.id;
 insert into public.offer_events(offer_id,actor_id,event_type) values(o.id,p_actor,case when p_approve then 'APPROVED' else 'REJECTED' end);
 v_result:=jsonb_build_object('offer_id',o.id,'status',case when p_approve then 'APPROVED' else 'REJECTED' end);
 insert into public.offer_workflow_requests values(p_request_id,p_actor,'decide',v_input,v_result,now());return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.queue_offer_letter(p_actor uuid, p_offer_id uuid, p_request_id uuid, p_template_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.offer_proposals%rowtype;
  a public.applications%rowtype;
  prior public.offer_workflow_requests%rowtype;
  v_input jsonb;
  v_result jsonb;
  v_delivery_id uuid;
  v_email text;
begin
  if p_request_id is null then raise exception 'INVALID_INPUT'; end if;

  select * into o from public.offer_proposals where id=p_offer_id;
  if not found or o.workflow_version<>2 then raise exception 'OFFER_NOT_FOUND'; end if;
  select * into a from public.applications where id=o.application_id for update;
  select * into o from public.offer_proposals where id=p_offer_id for update;
  if not found or o.workflow_version<>2 or o.application_id is distinct from a.id then
    raise exception 'OFFER_NOT_FOUND';
  end if;
  if not ats_private.offer_manager(p_actor,a.job_id) then raise exception 'OFFER_ACCESS_REQUIRED'; end if;

  v_input:=jsonb_build_object('offer',o.id,'template',p_template_id);
  perform pg_advisory_xact_lock(hashtextextended('offer-workflow:'||p_request_id::text,0));
  select * into prior from public.offer_workflow_requests where request_id=p_request_id;
  if found then
    if prior.actor_id<>p_actor or prior.action<>'send_letter' or prior.input<>v_input then
      raise exception 'INVALID_REQUEST_REUSE';
    end if;
    return prior.result;
  end if;

  if o.status<>'APPROVED' then raise exception 'OFFER_APPROVED_REQUIRED'; end if;
  if a.status<>'ACTIVE' or a.stage<>'INTERVIEW' or a.offer_ready_at is null then
    raise exception 'APPLICATION_NOT_READY';
  end if;
  if exists(select 1 from public.offer_mail_outbox where offer_id=o.id and kind='OFFER_LETTER') then
    raise exception 'DELIVERY_CONFLICT';
  end if;
  if not exists(select 1 from public.offer_letter_templates where id=p_template_id) then
    raise exception 'TEMPLATE_REQUIRED';
  end if;
  v_email:=o.proposal_snapshot->>'candidate_email';
  if coalesce(v_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(v_email)>254 then
    raise exception 'CANDIDATE_EMAIL_REQUIRED';
  end if;

  update public.offer_proposals set letter_template_id=p_template_id, updated_at=now() where id=o.id;
  insert into public.offer_mail_outbox(offer_id,kind,recipient)
  values(o.id,'OFFER_LETTER',v_email) returning id into v_delivery_id;
  v_result:=jsonb_build_object('offer_id',o.id,'delivery_id',v_delivery_id,'status','APPROVED');
  insert into public.offer_workflow_requests values(p_request_id,p_actor,'send_letter',v_input,v_result,now());
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.finish_offer_mail(p_delivery_id uuid, p_attempt_id uuid, p_outcome text, p_reference text DEFAULT NULL::text, p_document_id text DEFAULT NULL::text, p_pdf_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.offer_mail_outbox%rowtype;o public.offer_proposals%rowtype;v_sender uuid;
begin
 if p_delivery_id is null or p_attempt_id is null or p_outcome is null or p_outcome not in ('SENT','FAILED','UNCERTAIN') or length(coalesce(p_reference,''))>200 or length(coalesce(p_document_id,''))>200 or length(coalesce(p_pdf_id,''))>200 then raise exception 'INVALID_INPUT';end if;
 select * into m from public.offer_mail_outbox where id=p_delivery_id;
 if not found then raise exception 'DELIVERY_CONFLICT';end if;
 select * into o from public.offer_proposals where id=m.offer_id for update;
 select * into m from public.offer_mail_outbox where id=p_delivery_id for update;
 if not found or m.attempt_id is distinct from p_attempt_id then raise exception 'DELIVERY_CONFLICT';end if;
 if m.state not in ('PROCESSING','UNCERTAIN') then
 if m.state=p_outcome and m.delivery_reference is not distinct from p_reference and m.drive_document_id is not distinct from p_document_id and m.drive_pdf_id is not distinct from p_pdf_id then return jsonb_build_object('state',m.state);end if;raise exception 'DELIVERY_CONFLICT';end if;
 if p_outcome='SENT' and (nullif(p_reference,'') is null or (m.kind='OFFER_LETTER' and (nullif(p_document_id,'') is null or nullif(p_pdf_id,'') is null))) then raise exception 'INVALID_INPUT';end if;
 select * into o from public.offer_proposals where id=m.offer_id for update;
 if p_outcome='SENT' and m.kind='OFFER_LETTER' then
 if o.status<>'APPROVED' then raise exception 'DELIVERY_CONFLICT';end if;
 select r.actor_id into v_sender from public.offer_workflow_requests r
 where r.action='send_letter' and r.input->>'offer'=o.id::text
   and r.result->>'delivery_id'=m.id::text;
 v_sender:=coalesce(v_sender,o.created_by);
 update public.offer_proposals set status='SENT',send_request_id=m.id,sent_by=v_sender,sent_at=clock_timestamp(),expires_at=clock_timestamp()+interval '7 days',updated_at=clock_timestamp() where id=o.id;
 insert into public.offer_events(offer_id,actor_id,event_type) values(o.id,v_sender,'SENT');end if;
 update public.offer_mail_outbox set state=p_outcome,completed_at=clock_timestamp(),delivery_reference=p_reference,drive_document_id=p_document_id,drive_pdf_id=p_pdf_id,error_code=case when p_outcome='SENT' then null else 'WORKER_'||p_outcome end where id=m.id;
 return jsonb_build_object('state',p_outcome);
end $function$;

revoke execute on function public.queue_offer_letter(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.queue_offer_letter(uuid,uuid,uuid,uuid) to service_role;

commit;
