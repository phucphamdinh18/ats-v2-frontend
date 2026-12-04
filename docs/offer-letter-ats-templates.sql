-- Keep legacy Drive templates and store inline templates under the Job.
alter table public.offer_letter_templates
  alter column drive_file_id drop not null,
  add column job_id uuid references public.jobs(id),
  add column subject text,
  add column body_text text,
  add constraint offer_letter_template_format check (
    (job_id is null and drive_file_id is not null and subject is null and body_text is null)
    or (job_id is not null and drive_file_id is null and subject is not null and body_text is not null
      and length(subject) between 1 and 240 and length(body_text) between 1 and 12000)
  );
alter table public.offer_mail_outbox add column letter_content jsonb;

create function ats_private.render_offer_letter_text(p_text text, p_values jsonb)
returns text language plpgsql immutable set search_path to '' as $$
declare part text[]; value text; rendered text := '';
begin
  for part in select regexp_matches(p_text, '({{[[:space:]]*([a-z_]+)[[:space:]]*}}|[^{}]+|[{}])', 'g') loop
    if part[2] is null then
      if part[1] in ('{','}') then raise exception 'OFFER_TEMPLATE_VARIABLE'; end if;
      rendered := rendered || part[1];
    else
      value := p_values->>part[2];
      if value is null then raise exception 'OFFER_TEMPLATE_VARIABLE'; end if;
      if btrim(value) = '' then raise exception 'OFFER_TEMPLATE_VALUE_MISSING'; end if;
      rendered := rendered || value;
    end if;
  end loop;
  return rendered;
end
$$;

create function public.create_offer_letter_template(
  p_actor uuid, p_job_id uuid, p_request_id uuid, p_name text, p_subject text, p_body_text text
) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  t public.offer_letter_templates%rowtype;
  sample jsonb := '{"candidate_name":"x","job_title":"x","level":"x","department":"x","function":"x","salary":"x","currency":"x","salary_period":"x","start_date":"x"}';
begin
  if not ats_private.offer_manager(p_actor,p_job_id) then raise exception 'OFFER_ACCESS_REQUIRED'; end if;
  p_name := btrim(p_name);
  p_subject := btrim(p_subject);
  p_body_text := btrim(p_body_text);
  if p_request_id is null or p_name is null or length(p_name) not between 1 and 120
    or p_subject is null or length(p_subject) not between 1 and 240 or p_subject ~ '[\r\n]'
    or p_body_text is null or length(p_body_text) not between 1 and 12000 then
    raise exception 'INVALID_INPUT';
  end if;
  perform ats_private.render_offer_letter_text(p_subject,sample);
  perform ats_private.render_offer_letter_text(p_body_text,sample);
  perform pg_advisory_xact_lock(hashtextextended('ats-offer-template:'||p_request_id::text,0));
  select * into t from public.offer_letter_templates where id=p_request_id;
  if found then
    if (t.created_by,t.job_id,t.name,t.subject,t.body_text) is distinct from
       (p_actor,p_job_id,p_name,p_subject,p_body_text) then raise exception 'INVALID_REQUEST_REUSE'; end if;
  else
    perform pg_advisory_xact_lock(hashtextextended('ats-offer-template-name:'||p_name,0));
    loop
      insert into public.offer_letter_templates(id,job_id,name,version,subject,body_text,created_by)
      select p_request_id,p_job_id,p_name,coalesce(max(version),0)+1,p_subject,p_body_text,p_actor
      from public.offer_letter_templates where name=p_name
      on conflict(name,version) do nothing returning * into t;
      exit when found;
    end loop;
  end if;
  return jsonb_build_object('id',t.id,'name',t.name,'version',t.version,'format','ATS');
end
$$;

create function ats_private.render_offer_letter(p_subject text, p_body_text text, p_snapshot jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare fields jsonb; subject_line text;
begin
  fields := jsonb_build_object(
    'candidate_name', coalesce(p_snapshot->>'candidate_name',''),
    'job_title', coalesce(p_snapshot->>'job_title',''),
    'level', coalesce(p_snapshot->>'level',''),
    'department', coalesce(p_snapshot->>'department',''),
    'function', coalesce(p_snapshot->>'function',''),
    'salary', coalesce(regexp_replace(to_char((p_snapshot->>'salary')::numeric,'FM999,999,999,999,999,990.00'),'[.]00$',''),''),
    'currency', coalesce(p_snapshot->>'currency',''),
    'salary_period', case p_snapshot->>'salary_period' when 'MONTH' then 'month' when 'YEAR' then 'year' else '' end,
    'start_date', coalesce(p_snapshot->>'start_date','')
  );
  subject_line := ats_private.render_offer_letter_text(p_subject,fields);
  if subject_line ~ '[\r\n]' or length(subject_line)>240 then raise exception 'INVALID_INPUT'; end if;
  return jsonb_build_object('subject',subject_line,'body_text',ats_private.render_offer_letter_text(p_body_text,fields));
end
$$;

create function public.preview_offer_letter(p_actor uuid, p_offer_id uuid, p_template_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare o public.offer_proposals%rowtype; t public.offer_letter_templates%rowtype; job uuid;
begin
  select * into o from public.offer_proposals where id=p_offer_id and workflow_version=2;
  if not found then raise exception 'OFFER_NOT_FOUND'; end if;
  select job_id into job from public.applications where id=o.application_id;
  if not ats_private.offer_manager(p_actor,job) then raise exception 'OFFER_ACCESS_REQUIRED'; end if;
  if o.status<>'APPROVED' then raise exception 'OFFER_APPROVED_REQUIRED'; end if;
  select * into t from public.offer_letter_templates where id=p_template_id and job_id=job;
  if not found then raise exception 'TEMPLATE_REQUIRED'; end if;
  return ats_private.render_offer_letter(t.subject,t.body_text,o.proposal_snapshot);
end
$$;

create function ats_private.capture_offer_letter()
returns trigger language plpgsql security definer set search_path to '' as $$
declare o public.offer_proposals%rowtype; t public.offer_letter_templates%rowtype;
begin
  if new.kind <> 'OFFER_LETTER' then return new; end if;
  select * into o from public.offer_proposals where id=new.offer_id;
  select * into t from public.offer_letter_templates where id=o.letter_template_id;
  if t.job_id is not null then
    if t.job_id is distinct from (select job_id from public.applications where id=o.application_id)
      then raise exception 'TEMPLATE_REQUIRED'; end if;
    new.letter_content := ats_private.render_offer_letter(t.subject,t.body_text,o.proposal_snapshot);
  end if;
  return new;
end
$$;

create trigger capture_offer_letter before insert on public.offer_mail_outbox
for each row execute function ats_private.capture_offer_letter();

CREATE OR REPLACE FUNCTION public.get_offer_workflow_setup(p_actor uuid, p_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not ats_private.offer_manager(p_actor, p_job_id) then
    raise exception 'OFFER_ACCESS_REQUIRED';
  end if;

  return jsonb_build_object(
    'approvers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'display_name', coalesce(
          nullif(btrim(u.display_name), ''),
          nullif(btrim(a.raw_user_meta_data->>'full_name'), '')
        )
      ))
      from public.offer_approver_grants g
      join public.app_users u on u.id = g.user_id
      left join auth.users a on a.id = u.id
      where g.job_id = p_job_id and u.is_active
    ), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'version', t.version, 'format', case when t.job_id is null then 'DOCS' else 'ATS' end) order by t.name, t.version desc)
      from public.offer_letter_templates t where t.job_id is null or t.job_id = p_job_id
    ), '[]'::jsonb)
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION ats_private.claim_offer_mail(p_attempt_id uuid, p_ats_template boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.offer_mail_outbox%rowtype;o public.offer_proposals%rowtype;a public.applications%rowtype;t public.offer_letter_templates%rowtype;
begin
 if p_attempt_id is null then raise exception 'INVALID_INPUT';end if;
 update public.offer_mail_outbox set state='UNCERTAIN',error_code='WORKER_INTERRUPTED' where state='PROCESSING' and claimed_at<clock_timestamp()-interval '15 minutes';
 select * into m from public.offer_mail_outbox where state='PENDING' and (letter_content is not null)=p_ats_template order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 select * into o from public.offer_proposals where id=m.offer_id;
 select * into a from public.applications where id=o.application_id;
 if not ats_private.offer_manager(coalesce((select actor_id from public.offer_workflow_requests where action='send_letter' and result->>'delivery_id'=m.id::text),o.created_by),a.job_id) or a.status<>'ACTIVE' or a.stage<>'INTERVIEW' or not ats_private.offer_approver(o.approver_id,a.job_id)
 or (m.kind='APPROVAL_REQUEST' and o.status<>'PENDING') or (m.kind='OFFER_LETTER' and (o.status<>'APPROVED' or a.offer_ready_at is null)) then
 update public.offer_mail_outbox set state='CANCELLED',error_code='SCOPE_OR_STATE_CHANGED' where id=m.id;return null;end if;
 select * into t from public.offer_letter_templates where id=o.letter_template_id;
 update public.offer_mail_outbox set state='PROCESSING',attempt_id=p_attempt_id,claimed_at=clock_timestamp() where id=m.id;
 return jsonb_build_object('delivery_id',m.id,'attempt_id',p_attempt_id,'offer_id',o.id,'kind',m.kind,'recipient',m.recipient,'snapshot',o.proposal_snapshot,'template_drive_id',t.drive_file_id,'template_version',t.version,'letter_content',m.letter_content);
end $function$
;
create or replace function public.claim_offer_mail(p_attempt_id uuid)
returns jsonb language sql security definer set search_path to '' as $$
  select ats_private.claim_offer_mail(p_attempt_id,false);
$$;

create function public.claim_ats_offer_mail(p_attempt_id uuid)
returns jsonb language sql security definer set search_path to '' as $$
  select ats_private.claim_offer_mail(p_attempt_id,true);
$$;

revoke all on function public.create_offer_letter_template(uuid,uuid,uuid,text,text,text),
  public.preview_offer_letter(uuid,uuid,uuid), public.claim_ats_offer_mail(uuid) from public, anon, authenticated;
grant execute on function public.create_offer_letter_template(uuid,uuid,uuid,text,text,text),
  public.preview_offer_letter(uuid,uuid,uuid), public.claim_ats_offer_mail(uuid) to service_role;
revoke all on function ats_private.claim_offer_mail(uuid,boolean), ats_private.render_offer_letter_text(text,jsonb),
  ats_private.render_offer_letter(text,text,jsonb), ats_private.capture_offer_letter() from public, anon, authenticated;
