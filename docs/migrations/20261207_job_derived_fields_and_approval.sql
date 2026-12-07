-- ATS TEST (gizkwboagulytbmbkire) 2026-12-07, Peter approved (phases 2+3 of the Job workflow doc).
-- 1) Job dates follow status. 2) Skill catalog fills classification/scarcity.
-- 3) HM / HRL-TA names follow the Job team. 4) New Joiner channel follows the hired application's source.
-- 5) ats_job_funnel(): applications that ever reached Screening / Interview / Hired.
-- 6) Job approval requests (request -> approve/reject), approved_date set on approval.

create or replace function ats_private.vn_today() returns date language sql stable set search_path='' as
$$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;

-- 1) Dates ------------------------------------------------------------------
create or replace function ats_private.job_status_dates() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if old.status = 'DRAFT' and new.status = 'OPEN' and new.approved_date is null then
      new.approved_date := ats_private.vn_today();
    end if;
    if new.status in ('CLOSED','CANCELLED') and old.status not in ('CLOSED','CANCELLED') and new.closed_date is null then
      new.closed_date := greatest(ats_private.vn_today(), coalesce(new.approved_date, ats_private.vn_today()));
    end if;
    if old.status in ('CLOSED','CANCELLED') and new.status in ('OPEN','ON_HOLD') then
      new.closed_date := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists job_status_dates on public.jobs;
create trigger job_status_dates before update of status on public.jobs
  for each row execute function ats_private.job_status_dates();

-- Backfill: open Jobs without an approved date take the day they were opened.
update public.jobs j set approved_date = coalesce(
  (select (min(l.created_at) at time zone 'Asia/Ho_Chi_Minh')::date from public.admin_activity_logs l where l.job_id = j.id and l.action = 'OPEN_JOB'),
  (j.opened_at at time zone 'Asia/Ho_Chi_Minh')::date)
where j.status <> 'DRAFT' and j.approved_date is null;

-- 2) Skill catalog ------------------------------------------------------------
create table if not exists public.job_skill_catalog (
  skill_name text primary key check (length(skill_name) between 1 and 180),
  skill_classification text check (skill_classification is null or skill_classification in ('Tech EN','Tech DL','Non-tech EN','Non-tech DL')),
  talent_scarcity text check (talent_scarcity is null or talent_scarcity in ('Common','Niche')),
  updated_at timestamptz not null default now()
);
alter table public.job_skill_catalog enable row level security;
drop policy if exists job_skill_catalog_read_active on public.job_skill_catalog;
create policy job_skill_catalog_read_active on public.job_skill_catalog for select to authenticated
  using (exists (select 1 from public.app_users u where u.id = auth.uid() and u.is_active));
grant select on public.job_skill_catalog to authenticated;

create or replace function ats_private.job_skill_fill() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.job_skill_catalog%rowtype;
begin
  if new.skill_name is null or btrim(new.skill_name) = '' then return new; end if;
  select * into c from public.job_skill_catalog k where lower(k.skill_name) = lower(btrim(new.skill_name));
  if found then
    new.skill_classification := coalesce(new.skill_classification, c.skill_classification);
    new.talent_scarcity := coalesce(new.talent_scarcity, c.talent_scarcity);
  end if;
  return new;
end $$;
create or replace function ats_private.job_skill_learn() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.skill_name is not null and btrim(new.skill_name) <> '' and (new.skill_classification is not null or new.talent_scarcity is not null) then
    insert into public.job_skill_catalog as k (skill_name, skill_classification, talent_scarcity)
      values (btrim(new.skill_name), new.skill_classification, new.talent_scarcity)
    on conflict (skill_name) do update set
      skill_classification = coalesce(excluded.skill_classification, k.skill_classification),
      talent_scarcity = coalesce(excluded.talent_scarcity, k.talent_scarcity), updated_at = now();
  end if;
  return null;
end $$;
drop trigger if exists job_skill_fill on public.jobs;
create trigger job_skill_fill before insert or update of skill_name, skill_classification, talent_scarcity on public.jobs
  for each row execute function ats_private.job_skill_fill();
drop trigger if exists job_skill_learn on public.jobs;
create trigger job_skill_learn after insert or update of skill_name, skill_classification, talent_scarcity on public.jobs
  for each row execute function ats_private.job_skill_learn();

-- 3) HM / HRL-TA from the Job team ------------------------------------------
create or replace function ats_private.sync_job_people(p_job uuid) returns void language plpgsql security definer set search_path='' as $$
declare v_hm text; v_ta text;
begin
  select string_agg(coalesce(nullif(btrim(u.display_name),''), split_part(a.email::text,'@',1)), ', ' order by m.assigned_at)
    into v_hm from public.job_memberships m join public.app_users u on u.id = m.user_id and u.is_active
    join auth.users a on a.id = m.user_id where m.job_id = p_job and m.role = 'HIRING_MANAGER';
  select coalesce(nullif(btrim(u.display_name),''), split_part(a.email::text,'@',1))
    into v_ta from public.job_memberships m join public.app_users u on u.id = m.user_id and u.is_active
    join auth.users a on a.id = m.user_id where m.job_id = p_job and m.role = 'TA_RECRUITER'
    order by case m.ta_assignment when 'PRIMARY' then 0 else 1 end, m.assigned_at limit 1;
  -- Team wins when it has someone; otherwise keep the name typed before (people outside ATS).
  update public.jobs j set hiring_manager_name = coalesce(left(v_hm,120), j.hiring_manager_name),
    hrl_ta_partner = coalesce(left(v_ta,120), j.hrl_ta_partner)
  where j.id = p_job and (v_hm is not null or v_ta is not null);
end $$;
create or replace function ats_private.job_memberships_sync() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op in ('INSERT','UPDATE') then perform ats_private.sync_job_people(new.job_id); end if;
  if tg_op in ('DELETE','UPDATE') and (tg_op = 'DELETE' or old.job_id <> new.job_id) then perform ats_private.sync_job_people(old.job_id); end if;
  return null;
end $$;
drop trigger if exists job_memberships_sync on public.job_memberships;
create trigger job_memberships_sync after insert or update or delete on public.job_memberships
  for each row execute function ats_private.job_memberships_sync();
select ats_private.sync_job_people(id) from public.jobs;

-- 4) New Joiner channel from the hired application's source -----------------
create or replace function ats_private.new_joiner_channel_for(p_source text, p_sub text, p_model text) returns text
language sql immutable set search_path='' as $$
  select case
    when p_model = 'INTERNAL_MOBILITY' then null
    when p_model = 'INTERN_CONVERSION' then 'Intern-conversion'
    when p_model = 'SUB_LEASING' then 'Subleasing-conversion'
    when lower(coalesce(p_sub,'')||' '||coalesce(p_source,'')) like '%email%' then 'Applied directly via email'
    when p_source in ('Job Board','Job Posting','Job Posting (Free)','Website FG') then 'Job portal'
    when p_source = 'TA Hunting' then 'Passive candidate'
    when p_source = 'Headhunt' then 'Executive search'
    when p_source = 'Referral' then 'Internal referral'
    when p_source = 'Partnership' then 'Employer branding'
    when p_source is null or btrim(p_source) = '' then null
    else 'Others' end $$;
create or replace function ats_private.sync_job_channel(p_job uuid) returns void language plpgsql security definer set search_path='' as $$
declare v text;
begin
  select ats_private.new_joiner_channel_for(a.source, a.sub_source, j.talent_supply_model) into v
  from public.applications a join public.jobs j on j.id = a.job_id
  where a.job_id = p_job and a.stage = 'HIRED'
  group by 1 order by count(*) desc, 1 limit 1;
  if v is not null then update public.jobs set new_joiner_channel = v where id = p_job and new_joiner_channel is distinct from v; end if;
end $$;
create or replace function ats_private.applications_channel_sync() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.stage = 'HIRED' then perform ats_private.sync_job_channel(new.job_id); end if;
  return null;
end $$;
drop trigger if exists applications_channel_sync on public.applications;
create trigger applications_channel_sync after insert or update of stage, source, sub_source on public.applications
  for each row execute function ats_private.applications_channel_sync();
select ats_private.sync_job_channel(id) from public.jobs;

-- 5) Cumulative funnel ---------------------------------------------------------
create or replace function public.ats_job_funnel()
returns table(job_id uuid, applications bigint, ever_screen bigint, ever_interview bigint, ever_offer bigint, hired bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_actor uuid := auth.uid();
begin
  if not exists (select 1 from public.app_users u where u.id = v_actor and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  return query
  with reach as (
    select a.id, a.job_id, a.stage, a.offer_ready_at,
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
    count(*) filter (where r.stage = 'HIRED')
  from reach r group by r.job_id;
end $$;
revoke all on function public.ats_job_funnel() from public, anon;
grant execute on function public.ats_job_funnel() to authenticated;

-- 6) Job approval ----------------------------------------------------------------
create table if not exists public.job_approval_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  requested_by uuid not null references public.app_users(id),
  approver_id uuid not null references public.app_users(id),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  request_note text check (request_note is null or length(request_note) <= 1000),
  decision_note text check (decision_note is null or length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (requested_by <> approver_id),
  check ((status = 'PENDING') = (decided_at is null)),
  check (status <> 'REJECTED' or decision_note is not null)
);
create unique index if not exists job_approval_one_pending on public.job_approval_requests(job_id) where status = 'PENDING';
alter table public.job_approval_requests enable row level security; -- read/write only through the RPCs below

create or replace function ats_private.is_job_approver(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.app_users u where u.id = p_user and u.is_active)
    and (exists (select 1 from public.effective_user_roles r where r.user_id = p_user and r.role = 'ADMIN')
      or exists (select 1 from public.offer_approver_grants g where g.user_id = p_user)) $$;

create or replace function public.ats_list_job_approvers()
returns table(user_id uuid, display_name text, email text) language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select 1 from public.app_users u where u.id = auth.uid() and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  return query select u.id, coalesce(nullif(btrim(u.display_name),''), split_part(a.email::text,'@',1)), a.email::text
    from public.app_users u join auth.users a on a.id = u.id
    where ats_private.is_job_approver(u.id) and u.id <> auth.uid() order by 2;
end $$;

create or replace function public.ats_request_job_approval(p_job_id uuid, p_approver_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid := auth.uid(); v_job public.jobs%rowtype; v_id uuid;
begin
  if not exists (select 1 from public.app_users u where u.id = v_actor and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then raise exception 'JOB_NOT_FOUND'; end if;
  if not (exists (select 1 from public.effective_user_roles r where r.user_id = v_actor and r.role = 'ADMIN')
    or exists (select 1 from public.job_memberships m where m.job_id = p_job_id and m.user_id = v_actor and m.role in ('TA_RECRUITER','HIRING_MANAGER')))
  then raise exception 'ACCESS_DENIED'; end if;
  if v_job.status <> 'DRAFT' then raise exception 'JOB_NOT_DRAFT'; end if;
  if v_job.approved_date is not null then raise exception 'ALREADY_APPROVED'; end if;
  if p_approver_id is null or p_approver_id = v_actor or not ats_private.is_job_approver(p_approver_id) then raise exception 'INVALID_APPROVER'; end if;
  if exists (select 1 from public.job_approval_requests q where q.job_id = p_job_id and q.status = 'PENDING') then raise exception 'ALREADY_PENDING'; end if;
  insert into public.job_approval_requests(job_id, requested_by, approver_id, request_note)
    values (p_job_id, v_actor, p_approver_id, nullif(btrim(p_note),'')) returning id into v_id;
  return v_id;
end $$;

create or replace function public.ats_decide_job_approval(p_request_id uuid, p_decision text, p_note text default null)
returns text language plpgsql security definer set search_path='' as $$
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
  end if;
  return p_decision;
end $$;

create or replace function public.ats_list_job_approvals(p_job_id uuid default null)
returns table(id uuid, job_id uuid, job_title text, job_status text, business_unit text, headcount int, status text,
  requested_by uuid, requester_name text, approver_id uuid, approver_name text, request_note text, decision_note text,
  created_at timestamptz, decided_at timestamptz, is_mine_to_decide boolean)
language plpgsql stable security definer set search_path='' as $$
declare v_actor uuid := auth.uid(); v_admin boolean;
begin
  if not exists (select 1 from public.app_users u where u.id = v_actor and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  v_admin := exists (select 1 from public.effective_user_roles r where r.user_id = v_actor and r.role = 'ADMIN');
  return query select q.id, q.job_id, j.title, j.status, j.business_unit, j.headcount::int, q.status,
    q.requested_by, coalesce(nullif(btrim(ru.display_name),''), 'ATS user'), q.approver_id, coalesce(nullif(btrim(au.display_name),''), 'ATS user'),
    q.request_note, q.decision_note, q.created_at, q.decided_at, (q.status = 'PENDING' and q.approver_id = v_actor)
  from public.job_approval_requests q join public.jobs j on j.id = q.job_id
  left join public.app_users ru on ru.id = q.requested_by left join public.app_users au on au.id = q.approver_id
  where (p_job_id is null or q.job_id = p_job_id)
    and (v_admin or q.approver_id = v_actor or q.requested_by = v_actor
      or exists (select 1 from public.job_memberships m where m.job_id = q.job_id and m.user_id = v_actor and m.role in ('TA_RECRUITER','HIRING_MANAGER')))
  order by (q.status = 'PENDING') desc, q.created_at desc limit 200;
end $$;

revoke all on function public.ats_list_job_approvers(), public.ats_request_job_approval(uuid,uuid,text),
  public.ats_decide_job_approval(uuid,text,text), public.ats_list_job_approvals(uuid) from public, anon;
grant execute on function public.ats_list_job_approvers(), public.ats_request_job_approval(uuid,uuid,text),
  public.ats_decide_job_approval(uuid,text,text), public.ats_list_job_approvals(uuid) to authenticated;

-- 7) Peter 2026-12-07: status and closed date are one thing; the Job closes itself once hires reach headcount.
create or replace function ats_private.close_job_when_filled(p_job uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  update public.jobs j set status = 'CLOSED', updated_at = now()
  where j.id = p_job and j.status in ('OPEN','ON_HOLD')
    and (select count(*) from public.applications a where a.job_id = j.id and a.stage = 'HIRED') >= greatest(coalesce(j.headcount,1),1);
end $$;
create or replace function ats_private.applications_close_job() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.stage = 'HIRED' then perform ats_private.close_job_when_filled(new.job_id); end if;
  return null;
end $$;
drop trigger if exists applications_close_job on public.applications;
create trigger applications_close_job after insert or update of stage on public.applications
  for each row execute function ats_private.applications_close_job();
-- A closed date on a Job that is not closed is a typing leftover: clear it.
update public.jobs set closed_date = null where status not in ('CLOSED','CANCELLED') and closed_date is not null;
-- Close Jobs that are already fully hired (sets closed_date through job_status_dates).
select ats_private.close_job_when_filled(id) from public.jobs;
