-- Excel dropdowns for the Job form + HRL-TA Partner / Hiring Manager columns (Peter, 2026-12-06, TEST only).
-- Option values (org units, names) are seeded separately from Peter's workbook and are NOT stored in the public repo.
create table if not exists public.job_field_options (
  field text not null check (field in ('section','business_unit','hiring_group','location','skill_name','years_of_experience','hrl_ta_partner','hiring_manager_name')),
  value text not null check (length(btrim(value)) between 1 and 180),
  sort int not null default 0,
  primary key (field, value)
);
alter table public.job_field_options enable row level security;
revoke all on public.job_field_options from anon, authenticated;
grant select on public.job_field_options to authenticated;
create policy job_field_options_read_active on public.job_field_options for select to authenticated
  using (exists (select 1 from public.app_users u where u.id = auth.uid() and u.is_active));

alter table public.jobs
  add column if not exists hrl_ta_partner text,
  add column if not exists hiring_manager_name text;
alter table public.jobs
  add constraint jobs_hrl_ta_partner_length_check check (hrl_ta_partner is null or length(hrl_ta_partner) <= 120),
  add constraint jobs_hiring_manager_name_length_check check (hiring_manager_name is null or length(hiring_manager_name) <= 120);

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.admin_get_job_opening_editor(uuid,uuid)'::regprocedure);
  d := replace(d, '''new_joiner_channel'',j.new_joiner_channel)', '''new_joiner_channel'',j.new_joiner_channel,''hrl_ta_partner'',j.hrl_ta_partner,''hiring_manager_name'',j.hiring_manager_name)');
  execute d;

  d := pg_get_functiondef('public.admin_save_job_opening(uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure);
  d := replace(d, '''target_level'',''new_joiner_channel'']', '''target_level'',''new_joiner_channel'',''hrl_ta_partner'',''hiring_manager_name'']');
  d := replace(d, 'new_joiner_channel=nullif(btrim(p_fields->>''new_joiner_channel''),''''),', 'new_joiner_channel=nullif(btrim(p_fields->>''new_joiner_channel''),''''),hrl_ta_partner=nullif(btrim(p_fields->>''hrl_ta_partner''),''''),hiring_manager_name=nullif(btrim(p_fields->>''hiring_manager_name''),''''),');
  execute d;

  d := pg_get_functiondef('public.admin_update_job_edit(uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure);
  d := replace(d, '''target_level'',''new_joiner_channel''];', '''target_level'',''new_joiner_channel'',''hrl_ta_partner'',''hiring_manager_name''];');
  d := replace(d, ' if p_changes ? ''new_joiner_channel'' then v.new_joiner_channel:=nullif(btrim(v.new_joiner_channel),'''');end if;' || chr(10),
    ' if p_changes ? ''new_joiner_channel'' then v.new_joiner_channel:=nullif(btrim(v.new_joiner_channel),'''');end if;' || chr(10) ||
    ' if p_changes ? ''hrl_ta_partner'' then v.hrl_ta_partner:=nullif(btrim(v.hrl_ta_partner),'''');end if;' || chr(10) ||
    ' if p_changes ? ''hiring_manager_name'' then v.hiring_manager_name:=nullif(btrim(v.hiring_manager_name),'''');end if;' || chr(10));
  d := replace(d, 'new_joiner_channel=v.new_joiner_channel,updated_at', 'new_joiner_channel=v.new_joiner_channel,hrl_ta_partner=v.hrl_ta_partner,hiring_manager_name=v.hiring_manager_name,updated_at');
  execute d;
end $mig$;
