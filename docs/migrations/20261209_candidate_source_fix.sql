-- ATS TEST (gizkwboagulytbmbkire) — 2026-12-09
-- Fix: "Nguồn ứng viên" was never saved when adding a candidate.
-- The Edge functions `candidates` and `applications` already send p_sub_source,
-- but the database functions did not accept it, so every add failed.
-- This version: takes p_sub_source, checks it against hiring_source_catalog and
-- stores source / sub_source / source_ownership on the application.
-- Rollback: rollback/rollback_candidate_source_fix_20261209.sql
begin;

drop function if exists public.create_manual_candidate_application(uuid, uuid, uuid, text, text, text, text, text, text, text);
drop function if exists public.create_application(uuid, uuid, uuid, uuid, text);

create or replace function public.create_manual_candidate_application(
  p_actor uuid, p_request_id uuid, p_job_id uuid, p_full_name text, p_email text, p_phone text,
  p_current_title text, p_drive_file_id text, p_drive_url text, p_document_name text, p_sub_source text)
returns table(candidate_id uuid, application_id uuid, created boolean)
language plpgsql security definer set search_path to ''
as $function$
declare
  v_candidate public.candidates%rowtype;
  v_application public.applications%rowtype;
  v_job_status text;
  v_full_name text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_title text := nullif(btrim(coalesce(p_current_title, '')), '');
  v_document_name text := nullif(btrim(coalesce(p_document_name, '')), '');
  v_src public.hiring_source_catalog%rowtype;
begin
  if not exists (
    select 1 from public.app_users u where u.id = p_actor and u.is_active
      and (exists (select 1 from public.effective_user_roles r where r.user_id = u.id and r.role = 'ADMIN')
        or (exists (select 1 from public.effective_user_roles r where r.user_id = u.id and r.role = 'TA_RECRUITER')
          and exists (select 1 from public.job_memberships m
            where m.user_id = u.id and m.job_id = p_job_id and m.role = 'TA_RECRUITER')))
  ) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;

  if p_request_id is null or p_job_id is null or v_full_name is null
    or (v_email is null and v_phone is null)
    or length(v_full_name) > 160 or length(coalesce(v_email, '')) > 254
    or length(coalesce(v_phone, '')) > 40 or length(coalesce(v_title, '')) > 160
    or p_drive_file_id !~ '^[A-Za-z0-9_-]{10,200}$'
    or p_drive_url <> ('https://drive.google.com/file/d/' || p_drive_file_id || '/view')
    or v_document_name is null or length(v_document_name) > 255
  then raise exception 'INVALID_INPUT'; end if;

  select * into v_src from public.hiring_source_catalog s where s.sub_source = btrim(coalesce(p_sub_source, ''));
  if not found then raise exception 'INVALID_SOURCE'; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('manual-candidate:' || p_request_id::text, 0));
  select * into v_candidate from public.candidates where create_request_id = p_request_id;
  if found then
    select * into v_application from public.applications where create_request_id = p_request_id;
    if not found
      or v_candidate.full_name is distinct from v_full_name
      or nullif(lower(btrim(coalesce(v_candidate.email, ''))), '') is distinct from v_email
      or nullif(regexp_replace(coalesce(v_candidate.phone, ''), '[^0-9+]', '', 'g'), '') is distinct from v_phone
      or nullif(btrim(coalesce(v_candidate.current_title, '')), '') is distinct from v_title
      or v_application.job_id is distinct from p_job_id
      or v_application.sub_source is distinct from v_src.sub_source
      or not exists (select 1 from public.candidate_drive_documents d
        where d.candidate_id = v_candidate.id and d.drive_file_id = p_drive_file_id
          and d.drive_url = p_drive_url and d.original_name = v_document_name)
    then raise exception 'INVALID_REQUEST_REUSE'; end if;
    return query select v_candidate.id, v_application.id, false;
    return;
  end if;

  select status into v_job_status from public.jobs where id = p_job_id for share;
  if v_job_status is null or v_job_status <> 'OPEN' then raise exception 'JOB_NOT_OPEN'; end if;

  if v_email is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('candidate-email:' || v_email, 0));
  end if;
  if v_phone is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('candidate-phone:' || v_phone, 0));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('candidate-drive:' || p_drive_file_id, 0));
  if v_email is not null and exists (select 1 from public.candidates c where lower(btrim(c.email)) = v_email)
  then raise exception 'CANDIDATE_DUPLICATE_EMAIL'; end if;
  if v_phone is not null and exists (select 1 from public.candidates c
    where regexp_replace(coalesce(c.phone, ''), '[^0-9+]', '', 'g') = v_phone)
  then raise exception 'CANDIDATE_DUPLICATE_PHONE'; end if;
  if exists (select 1 from public.candidate_drive_documents d where d.drive_file_id = p_drive_file_id)
  then raise exception 'CANDIDATE_DUPLICATE_CV'; end if;

  insert into public.candidates(full_name, email, phone, current_title, source, created_by, create_request_id)
  values (v_full_name, v_email, v_phone, v_title, 'Manual Drive', p_actor, p_request_id)
  returning * into v_candidate;
  insert into public.candidate_drive_documents(candidate_id, drive_file_id, drive_url, original_name, created_by)
  values (v_candidate.id, p_drive_file_id, p_drive_url, v_document_name, p_actor);
  insert into public.candidate_events(candidate_id, actor_id, event_type, request_id)
  values (v_candidate.id, p_actor, 'MANUAL_CREATED', p_request_id);
  insert into public.applications(candidate_id, job_id, stage, status, source, sub_source, source_ownership, created_by, create_request_id)
  values (v_candidate.id, p_job_id, 'NEW', 'ACTIVE', v_src.source, v_src.sub_source, v_src.source_ownership, p_actor, p_request_id)
  returning * into v_application;
  insert into public.application_events(application_id, actor_id, event_type, from_stage, to_stage)
  values (v_application.id, p_actor, 'CREATED', null, 'NEW');
  return query select v_candidate.id, v_application.id, true;
end;
$function$;

create or replace function public.create_application(
  p_actor uuid, p_request_id uuid, p_candidate_id uuid, p_job_id uuid,
  p_source text default null, p_sub_source text default null)
returns table(application_id uuid, created boolean)
language plpgsql security definer set search_path to ''
as $function$
declare
  v_id uuid;
  v_prior public.applications%rowtype;
  v_status text;
  v_source text := nullif(btrim(coalesce(p_source, '')), '');
  v_sub text := nullif(btrim(coalesce(p_sub_source, '')), '');
  v_owner text;
begin
  if not exists (
    select 1 from public.app_users u where u.id = p_actor and u.is_active
      and (exists (select 1 from public.effective_user_roles r
        where r.user_id = u.id and r.role = 'ADMIN')
        or (exists (select 1 from public.effective_user_roles r
          where r.user_id = u.id and r.role = 'TA_RECRUITER')
          and exists (select 1 from public.job_memberships m
            where m.user_id = u.id and m.job_id = p_job_id and m.role = 'TA_RECRUITER')))
  ) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if p_request_id is null or p_candidate_id is null or p_job_id is null
    or length(coalesce(v_source, '')) > 120
  then raise exception 'INVALID_INPUT'; end if;
  -- A chosen sub-source must come from the catalog; source/ownership follow it.
  if v_sub is not null then
    select s.source, s.source_ownership into v_source, v_owner
      from public.hiring_source_catalog s where s.sub_source = v_sub;
    if not found then raise exception 'INVALID_SOURCE'; end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('application:' || p_request_id::text, 0));
  select * into v_prior from public.applications a
    where a.create_request_id = p_request_id;
  if found then
    if v_prior.candidate_id is distinct from p_candidate_id
      or v_prior.job_id is distinct from p_job_id
      or nullif(btrim(coalesce(v_prior.source, '')), '') is distinct from v_source
      or v_prior.sub_source is distinct from v_sub
    then raise exception 'INVALID_REQUEST_REUSE'; end if;
    return query select v_prior.id, false;
    return;
  end if;
  select j.status into v_status from public.jobs j where j.id = p_job_id for share;
  if v_status is null or v_status <> 'OPEN' then raise exception 'JOB_NOT_OPEN'; end if;
  perform 1 from public.candidates c where c.id = p_candidate_id for update;
  if not found then raise exception 'CANDIDATE_NOT_FOUND'; end if;
  if exists (select 1 from public.applications a
    where a.candidate_id = p_candidate_id and a.job_id = p_job_id)
  then raise exception 'APPLICATION_EXISTS'; end if;

  insert into public.applications(candidate_id, job_id, stage, status, source, sub_source, source_ownership, created_by, create_request_id)
  values (p_candidate_id, p_job_id, 'NEW', 'ACTIVE', v_source, v_sub, v_owner, p_actor, p_request_id)
  returning id into v_id;
  insert into public.application_events(application_id, actor_id, event_type, from_stage, to_stage)
  values (v_id, p_actor, 'CREATED', null, 'NEW');
  return query select v_id, true;
end;
$function$;

revoke all on function public.create_manual_candidate_application(uuid, uuid, uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_manual_candidate_application(uuid, uuid, uuid, text, text, text, text, text, text, text, text) to service_role;
revoke all on function public.create_application(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_application(uuid, uuid, uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
commit;

-- Check (should return 2 rows, the new signatures with p_sub_source):
select proname, pg_get_function_identity_arguments(oid) from pg_proc
where proname in ('create_manual_candidate_application', 'create_application');
