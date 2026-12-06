-- Excel Index droplists + Guidelines rules (Peter, 2026-12-06, TEST only).
alter table public.jobs
  add column if not exists target_level text,
  add column if not exists new_joiner_channel text;
alter table public.jobs
  add constraint jobs_target_level_check check (target_level is null or target_level in ('Intern','L49','L50','L51','L52','L53','L54','SL1','SL1+','SL2','SL2+')),
  add constraint jobs_new_joiner_channel_check check (new_joiner_channel is null or new_joiner_channel in ('Job portal','Passive candidate','Internal referral','Employer branding','Executive search','Intern-conversion','Subleasing-conversion','Applied directly via email','Normal IJR','Org re-assignment','Others')),
  -- Guidelines 6: Intern Intake -> target level must be Intern.
  add constraint jobs_intern_intake_level_check check (talent_supply_model is distinct from 'INTERN_INTAKE' or target_level is null or target_level = 'Intern'),
  -- Guidelines 5: Internal mobility -> New Joiner channel is Normal IJR or Org re-assignment.
  add constraint jobs_internal_mobility_channel_check check (talent_supply_model is distinct from 'INTERNAL_MOBILITY' or new_joiner_channel is null or new_joiner_channel in ('Normal IJR','Org re-assignment'));
-- Position Type droplist: New Hire / Replacement / Internship.
alter table public.jobs drop constraint jobs_request_type_check;
alter table public.jobs add constraint jobs_request_type_check check (request_type is null or request_type in ('NEW','REPLACEMENT','INTERNSHIP'));

CREATE OR REPLACE FUNCTION public.admin_get_job_opening_editor(p_actor uuid, p_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.jobs%rowtype;
begin
 if not exists(select 1 from public.app_users u join public.effective_user_roles r on r.user_id=u.id where u.id=p_actor and u.is_active and r.role='ADMIN') then raise exception 'ADMIN_REQUIRED';end if;
 select * into j from public.jobs where id=p_job_id;
 if not found then raise exception 'JOB_NOT_ASSIGNABLE';end if;
 if j.status<>'DRAFT' then raise exception 'JOB_NOT_DRAFT';end if;
 return jsonb_build_object('id',j.id,'title',j.title,'job_code',j.job_code,'status',j.status,'business_unit',j.business_unit,'location',j.location,'updated_at',j.updated_at,'level',j.level,'function_group',j.function_group,'hiring_season',j.hiring_season,'req_date',j.req_date,'request_type',j.request_type,'priority',j.priority,'replacement_for',j.replacement_for,'headcount',j.headcount,'section',j.section,'talent_supply_model',j.talent_supply_model,'approved_date',j.approved_date,'closed_date',j.closed_date,'hiring_group',j.hiring_group,'sr_drive_url',j.sr_drive_url,'years_of_experience',j.years_of_experience,'expected_onboard_date',j.expected_onboard_date,'domain',j.domain,'skill_name',j.skill_name,'skill_classification',j.skill_classification,'talent_scarcity',j.talent_scarcity,'remarks',j.remarks,'target_level',j.target_level,'new_joiner_channel',j.new_joiner_channel);
end;$function$;

CREATE OR REPLACE FUNCTION public.admin_save_job_opening(p_actor uuid, p_request_id uuid, p_job_id uuid, p_expected_updated_at timestamp with time zone, p_fields jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.jobs%rowtype; cached public.job_opening_requests%rowtype;
 v_title text;v_unit text;v_location text;v_level smallint;v_group text;v_season text;v_req date;v_type text;v_priority text;v_replacement text;v_status text;v_hc smallint;v_section text;v_model text;v_approved date;v_closed date;v_id uuid;v_code text;v_result jsonb;v_created boolean;v_payload jsonb;
begin
 if not exists(select 1 from public.app_users u join public.effective_user_roles r on r.user_id=u.id where u.id=p_actor and u.is_active and r.role='ADMIN') then raise exception 'ADMIN_REQUIRED';end if;
 if p_request_id is null or p_fields is null or jsonb_typeof(p_fields)<>'object' or p_fields - array['title','business_unit','location','level','function_group','hiring_season','req_date','request_type','priority','replacement_for','status','headcount','section','talent_supply_model','approved_date','closed_date','hiring_group','sr_drive_url','years_of_experience','expected_onboard_date','domain','skill_name','skill_classification','talent_scarcity','remarks','target_level','new_joiner_channel'] <> '{}'::jsonb then raise exception 'INVALID_INPUT';end if;
 if exists(select 1 from jsonb_each(p_fields) e where e.key = any(array['hiring_group','sr_drive_url','years_of_experience','expected_onboard_date','domain','skill_name','skill_classification','talent_scarcity','remarks','target_level','new_joiner_channel']) and jsonb_typeof(e.value) not in ('string','null')) then raise exception 'INVALID_INPUT';end if;
 if nullif(p_fields->>'expected_onboard_date','') is not null and (p_fields->>'expected_onboard_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'INVALID_INPUT';end if;
 v_title:=btrim(p_fields->>'title');v_unit:=nullif(btrim(p_fields->>'business_unit'),'');v_location:=nullif(btrim(p_fields->>'location'),'');
 if jsonb_typeof(p_fields->'level') is distinct from 'number' or (p_fields->>'level')::numeric<>trunc((p_fields->>'level')::numeric) then raise exception 'INVALID_INPUT';end if;
 if nullif(p_fields->>'req_date','') is not null and (p_fields->>'req_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'INVALID_INPUT';end if;
 if p_fields ? 'headcount' and (jsonb_typeof(p_fields->'headcount') is distinct from 'number' or (p_fields->>'headcount')::numeric<>trunc((p_fields->>'headcount')::numeric)) then raise exception 'INVALID_INPUT';end if;
 if (nullif(p_fields->>'approved_date','') is not null and (p_fields->>'approved_date') !~ '^\d{4}-\d{2}-\d{2}$') or (nullif(p_fields->>'closed_date','') is not null and (p_fields->>'closed_date') !~ '^\d{4}-\d{2}-\d{2}$') then raise exception 'INVALID_INPUT';end if;
 v_hc:=coalesce((p_fields->>'headcount')::smallint,1);v_section:=nullif(btrim(p_fields->>'section'),'');v_model:=nullif(p_fields->>'talent_supply_model','');v_approved:=nullif(p_fields->>'approved_date','')::date;v_closed:=nullif(p_fields->>'closed_date','')::date;
 if v_hc not between 1 and 500 or length(coalesce(v_section,''))>120 then raise exception 'INVALID_INPUT';end if;
 v_level:=(p_fields->>'level')::smallint;v_group:=p_fields->>'function_group';v_season:=p_fields->>'hiring_season';v_req:=nullif(p_fields->>'req_date','')::date;v_type:=p_fields->>'request_type';v_priority:=p_fields->>'priority';v_replacement:=nullif(btrim(p_fields->>'replacement_for'),'');v_status:=p_fields->>'status';
 if v_title is null or length(v_title) not between 3 and 180 or length(coalesce(v_unit,''))>120 or length(coalesce(v_location,''))>120 or v_level not between 0 and 15 or v_group is null or v_season is null or v_type is null or v_priority is null or v_status is null or v_status not in ('DRAFT','OPEN') or (v_type='REPLACEMENT' and v_replacement is null) then raise exception 'INVALID_INPUT';end if;
 v_payload:=jsonb_build_object('job_id',p_job_id,'expected_updated_at',p_expected_updated_at,'fields',p_fields);
 perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 select * into cached from public.job_opening_requests where request_id=p_request_id;
 if found then
  if cached.actor_id<>p_actor or cached.payload<>v_payload then raise exception 'INVALID_REQUEST_REUSE';end if;
  return cached.result || jsonb_build_object('changed',false);
 end if;
 if p_job_id is null then
  select d.job_id,d.created into v_id,v_created from public.admin_create_job_draft(p_actor,p_request_id,v_title,v_unit,v_location) d;
  if not v_created then raise exception 'INVALID_REQUEST_REUSE';end if;
  select * into j from public.jobs where id=v_id for update;
 else
  select * into j from public.jobs where id=p_job_id for update;
  if not found then raise exception 'JOB_NOT_ASSIGNABLE';end if;
  if j.status<>'DRAFT' then raise exception 'JOB_NOT_DRAFT';end if;
  if p_expected_updated_at is null or j.updated_at is distinct from p_expected_updated_at then raise exception 'JOB_MISMATCH';end if;
  v_id:=j.id;
 end if;
 perform public.admin_update_job_metadata(p_actor,v_id,v_level,v_group,v_season,v_req,v_type,v_priority,v_replacement);
 v_code:=coalesce(j.job_code,'ATS-'||upper(replace(v_id::text,'-','')));
 update public.jobs set title=v_title,business_unit=v_unit,location=v_location,headcount=v_hc,section=v_section,talent_supply_model=v_model,approved_date=v_approved,closed_date=v_closed,hiring_group=nullif(btrim(p_fields->>'hiring_group'),''),sr_drive_url=nullif(btrim(p_fields->>'sr_drive_url'),''),years_of_experience=nullif(btrim(p_fields->>'years_of_experience'),''),domain=nullif(btrim(p_fields->>'domain'),''),skill_name=nullif(btrim(p_fields->>'skill_name'),''),skill_classification=nullif(btrim(p_fields->>'skill_classification'),''),talent_scarcity=nullif(btrim(p_fields->>'talent_scarcity'),''),remarks=nullif(btrim(p_fields->>'remarks'),''),target_level=nullif(btrim(p_fields->>'target_level'),''),new_joiner_channel=nullif(btrim(p_fields->>'new_joiner_channel'),''),expected_onboard_date=nullif(p_fields->>'expected_onboard_date','')::date,job_code=v_code,status=v_status,updated_at=clock_timestamp(),opened_at=case when v_status='OPEN' then coalesce(opened_at,now()) else opened_at end where id=v_id;
 if v_status='OPEN' then insert into public.admin_activity_logs(actor_id,action,job_id) values(p_actor,'OPEN_JOB',v_id);end if;
 v_result:=jsonb_build_object('job_id',v_id,'job_title',v_title,'job_status',v_status,'job_code',v_code,'changed',true);
 insert into public.job_opening_requests(request_id,actor_id,payload,result) values(p_request_id,p_actor,v_payload,v_result);
 return v_result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or check_violation then raise exception 'INVALID_INPUT';
end;$function$;

CREATE OR REPLACE FUNCTION public.admin_update_job_edit(p_actor uuid, p_request_id uuid, p_job_id uuid, p_expected_updated_at timestamp with time zone, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.jobs%rowtype; v public.jobs%rowtype; cached public.job_opening_requests%rowtype;
 payload jsonb; result jsonb; k text; allowed text[]:=array['title','business_unit','location','level','function_group','hiring_season','req_date','request_type','priority','replacement_for','headcount','section','talent_supply_model','approved_date','closed_date','hiring_group','sr_drive_url','years_of_experience','expected_onboard_date','domain','skill_name','skill_classification','talent_scarcity','remarks','target_level','new_joiner_channel'];
begin
 if not exists(select 1 from public.app_users u join public.effective_user_roles r on r.user_id=u.id where u.id=p_actor and u.is_active and r.role='ADMIN') then raise exception 'ADMIN_REQUIRED';end if;
 if p_request_id is null or p_job_id is null or p_expected_updated_at is null or p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb or p_changes-allowed<>'{}'::jsonb then raise exception 'INVALID_INPUT';end if;
 for k in select jsonb_object_keys(p_changes) loop
  if k in ('level','headcount') then
   if p_changes->k<>'null'::jsonb and (jsonb_typeof(p_changes->k)<>'number' or (p_changes->>k)::numeric<>trunc((p_changes->>k)::numeric)) then raise exception 'INVALID_INPUT';end if;
  elsif p_changes->k<>'null'::jsonb and jsonb_typeof(p_changes->k)<>'string' then raise exception 'INVALID_INPUT';end if;
 end loop;
 if p_changes ? 'req_date' and p_changes->'req_date'<>'null'::jsonb and (p_changes->>'req_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'INVALID_INPUT';end if;
 if p_changes ? 'headcount' and p_changes->'headcount'='null'::jsonb then raise exception 'INVALID_INPUT';end if;
 if (p_changes ? 'approved_date' and p_changes->'approved_date'<>'null'::jsonb and (p_changes->>'approved_date') !~ '^\d{4}-\d{2}-\d{2}$') or (p_changes ? 'closed_date' and p_changes->'closed_date'<>'null'::jsonb and (p_changes->>'closed_date') !~ '^\d{4}-\d{2}-\d{2}$') then raise exception 'INVALID_INPUT';end if;
 if p_changes ? 'expected_onboard_date' and p_changes->'expected_onboard_date'<>'null'::jsonb and (p_changes->>'expected_onboard_date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'INVALID_INPUT';end if;
 payload:=jsonb_build_object('operation','EDIT_JOB','job_id',p_job_id,'expected_updated_at',p_expected_updated_at,'changes',p_changes);
 perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 select * into cached from public.job_opening_requests where request_id=p_request_id;
 if found then
  if cached.actor_id is distinct from p_actor or cached.payload is distinct from payload then raise exception 'INVALID_REQUEST_REUSE';end if;
  return cached.result || jsonb_build_object('changed',false);
 end if;
 select * into j from public.jobs where id=p_job_id for update;
 if not found then raise exception 'JOB_NOT_ASSIGNABLE';end if;
 if j.status not in ('DRAFT','OPEN','ON_HOLD') then raise exception 'JOB_NOT_EDITABLE';end if;
 if j.updated_at is distinct from p_expected_updated_at then raise exception 'JOB_MISMATCH';end if;
 v:=jsonb_populate_record(j,p_changes);
 if p_changes ? 'title' then v.title:=btrim(v.title);end if;
 if p_changes ? 'business_unit' then v.business_unit:=nullif(btrim(v.business_unit),'');end if;
 if p_changes ? 'location' then v.location:=nullif(btrim(v.location),'');end if;
 if p_changes ? 'replacement_for' then v.replacement_for:=nullif(btrim(v.replacement_for),'');end if;
 if p_changes ? 'section' then v.section:=nullif(btrim(v.section),'');end if;
 if p_changes ? 'talent_supply_model' then v.talent_supply_model:=nullif(v.talent_supply_model,'');end if;
 if p_changes ? 'hiring_group' then v.hiring_group:=nullif(btrim(v.hiring_group),'');end if;
 if p_changes ? 'sr_drive_url' then v.sr_drive_url:=nullif(btrim(v.sr_drive_url),'');end if;
 if p_changes ? 'years_of_experience' then v.years_of_experience:=nullif(btrim(v.years_of_experience),'');end if;
 if p_changes ? 'domain' then v.domain:=nullif(btrim(v.domain),'');end if;
 if p_changes ? 'skill_name' then v.skill_name:=nullif(btrim(v.skill_name),'');end if;
 if p_changes ? 'skill_classification' then v.skill_classification:=nullif(btrim(v.skill_classification),'');end if;
 if p_changes ? 'talent_scarcity' then v.talent_scarcity:=nullif(btrim(v.talent_scarcity),'');end if;
 if p_changes ? 'remarks' then v.remarks:=nullif(btrim(v.remarks),'');end if;
 if p_changes ? 'target_level' then v.target_level:=nullif(btrim(v.target_level),'');end if;
 if p_changes ? 'new_joiner_channel' then v.new_joiner_channel:=nullif(btrim(v.new_joiner_channel),'');end if;
 if length(coalesce(v.section,''))>120 then raise exception 'INVALID_INPUT';end if;
 if v.title is null or length(v.title) not between 3 and 180 or length(coalesce(v.business_unit,''))>120 or length(coalesce(v.location,''))>120 or length(coalesce(v.replacement_for,''))>180 then raise exception 'INVALID_INPUT';end if;
 if (p_changes ? 'request_type' or p_changes ? 'replacement_for') and v.request_type='REPLACEMENT' and v.replacement_for is null then raise exception 'INVALID_INPUT';end if;
 -- An edit of title/location must not silently fill previously unknown SLA fields.
 if (v.level,v.function_group,v.hiring_season) is distinct from (j.level,j.function_group,j.hiring_season) then
  if num_nonnulls(v.level,v.function_group,v.hiring_season) not in (0,3) then raise exception 'INCOMPLETE_SLA';end if;
  if v.level is not null and not exists(select 1 from public.job_sla_rules r where r.level=v.level and r.function_group=v.function_group and r.hiring_season=v.hiring_season) then raise exception 'SLA_RULE_NOT_FOUND';end if;
 end if;
 update public.jobs set title=v.title,business_unit=v.business_unit,location=v.location,level=v.level,
  function_group=v.function_group,hiring_season=v.hiring_season,req_date=v.req_date,
  request_type=v.request_type,priority=v.priority,replacement_for=v.replacement_for,
  headcount=v.headcount,section=v.section,talent_supply_model=v.talent_supply_model,approved_date=v.approved_date,closed_date=v.closed_date,hiring_group=v.hiring_group,sr_drive_url=v.sr_drive_url,years_of_experience=v.years_of_experience,expected_onboard_date=v.expected_onboard_date,domain=v.domain,skill_name=v.skill_name,skill_classification=v.skill_classification,talent_scarcity=v.talent_scarcity,remarks=v.remarks,target_level=v.target_level,new_joiner_channel=v.new_joiner_channel,updated_at=clock_timestamp()
  where id=p_job_id;
 result:=jsonb_build_object('job_id',j.id,'job_title',v.title,'job_code',j.job_code,'job_status',j.status,'changed',true);
 insert into public.job_opening_requests(request_id,actor_id,payload,result) values(p_request_id,p_actor,payload,result);
 insert into public.job_edit_events(request_id,actor_id,job_id,before_fields,after_fields)
  values(p_request_id,p_actor,j.id,(select jsonb_object_agg(key,value) from jsonb_each(to_jsonb(j)) where key=any(allowed)),(select jsonb_object_agg(key,value) from jsonb_each(to_jsonb(v)) where key=any(allowed)));
 return result;
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or check_violation or not_null_violation then raise exception 'INVALID_INPUT';
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_update_job_metadata(p_actor uuid, p_job_id uuid, p_level smallint, p_function_group text, p_hiring_season text, p_req_date date, p_request_type text, p_priority text, p_replacement_for text)
 RETURNS TABLE(job_id uuid, level smallint, function_group text, hiring_season text, req_date date, request_type text, priority text, replacement_for text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
    select 1 from public.app_users u join public.effective_user_roles r on r.user_id=u.id
    where u.id=p_actor and u.is_active and r.role='ADMIN'
  ) then raise exception 'ADMIN_REQUIRED'; end if;
  if p_job_id is null or p_level is null or p_level not between 0 and 15
    or p_function_group is null or p_function_group not in ('Tech/Product','Non-Tech/Non-Product')
    or p_hiring_season is null or p_hiring_season not in ('High Time','Normal Time')
    or p_request_type is null or p_request_type not in ('NEW','REPLACEMENT','INTERNSHIP')
    or p_priority is null or p_priority not in ('CRITICAL','HIGH','NORMAL','LOW')
    or length(coalesce(p_replacement_for,'')) > 180
  then raise exception 'INVALID_INPUT'; end if;
  if not exists (select 1 from public.job_sla_rules r where r.level=p_level
    and r.function_group=p_function_group and r.hiring_season=p_hiring_season)
  then raise exception 'SLA_RULE_NOT_FOUND'; end if;
  if not exists (select 1 from public.jobs j where j.id=p_job_id and j.status in ('DRAFT','OPEN','ON_HOLD'))
  then raise exception 'JOB_NOT_ASSIGNABLE'; end if;
  update public.jobs j set level=p_level, function_group=p_function_group,
    hiring_season=p_hiring_season, req_date=p_req_date, request_type=p_request_type,
    priority=p_priority, replacement_for=nullif(btrim(coalesce(p_replacement_for,'')), '')
    where j.id=p_job_id;
  insert into public.job_metadata_logs(actor_id, job_id) values (p_actor,p_job_id);
  return query select j.id,j.level,j.function_group,j.hiring_season,j.req_date,j.request_type,j.priority,j.replacement_for
    from public.jobs j where j.id=p_job_id;
end;
$function$;
