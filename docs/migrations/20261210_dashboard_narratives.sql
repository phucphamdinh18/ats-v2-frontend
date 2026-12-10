-- TEST only (gizkwboagulytbmbkire). 2026-12-10.
-- Dashboard tuyển dụng: lời kết luận / việc tiếp theo do AI viết, Admin sửa và chốt theo kỳ.
-- Chỉ thêm 1 bảng mới + 3 hàm. Không đổi bảng cũ, không đổi quyền role khác.
-- Số liệu KHÔNG lưu ở đây (luôn tính từ dữ liệu ATS); bảng chỉ giữ phần chữ.
-- Rollback: rollback/rollback_dashboard_narratives_20261210.sql
begin;

create table if not exists public.dashboard_narratives (
  key text primary key check (char_length(key) between 3 and 200),
  ai jsonb,
  ai_facts_hash text,
  ai_model text,
  ai_at timestamptz,
  edited jsonb,
  edited_by uuid references public.app_users(id),
  edited_at timestamptz,
  locked boolean not null default false,
  locked_by uuid references public.app_users(id),
  locked_at timestamptz
);
alter table public.dashboard_narratives enable row level security;
-- No policies and no grants: read/write only through the functions below (and the dashboard-ai Edge Function with service role).
revoke all on table public.dashboard_narratives from public, anon, authenticated;

create or replace function public.ats_get_dashboard_narrative(p_key text)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v jsonb;
begin
  if not exists (select 1 from public.app_users u where u.id = auth.uid() and u.is_active) then raise exception 'ACCESS_DENIED'; end if;
  select jsonb_build_object('key', n.key, 'ai', n.ai, 'ai_model', n.ai_model, 'ai_at', n.ai_at,
    'edited', n.edited, 'edited_at', n.edited_at, 'edited_by_name', eu.display_name,
    'locked', n.locked, 'locked_at', n.locked_at, 'locked_by_name', lu.display_name)
  into v
  from public.dashboard_narratives n
  left join public.app_users eu on eu.id = n.edited_by
  left join public.app_users lu on lu.id = n.locked_by
  where n.key = p_key;
  return v;
end $function$;

create or replace function public.ats_save_dashboard_narrative(p_key text, p_text jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not ats_private.is_admin() then raise exception 'ACCESS_DENIED'; end if;
  if p_key is null or char_length(p_key) not between 3 and 200 then raise exception 'INVALID_INPUT'; end if;
  if p_text is not null and (jsonb_typeof(p_text) <> 'object' or octet_length(p_text::text) > 20000) then raise exception 'INVALID_INPUT'; end if;
  if exists (select 1 from public.dashboard_narratives where key = p_key and locked) then raise exception 'NARRATIVE_LOCKED'; end if;
  insert into public.dashboard_narratives as n (key, edited, edited_by, edited_at)
  values (p_key, p_text, case when p_text is null then null else auth.uid() end, case when p_text is null then null else now() end)
  on conflict (key) do update set edited = excluded.edited, edited_by = excluded.edited_by, edited_at = excluded.edited_at;
  return public.ats_get_dashboard_narrative(p_key);
end $function$;

create or replace function public.ats_lock_dashboard_narrative(p_key text, p_locked boolean, p_text jsonb default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if not ats_private.is_admin() then raise exception 'ACCESS_DENIED'; end if;
  if p_key is null or char_length(p_key) not between 3 and 200 or p_locked is null then raise exception 'INVALID_INPUT'; end if;
  if p_text is not null and (jsonb_typeof(p_text) <> 'object' or octet_length(p_text::text) > 20000) then raise exception 'INVALID_INPUT'; end if;
  -- Locking freezes the text shown at that moment (p_text), so the PDF matches what the Admin saw.
  insert into public.dashboard_narratives as n (key, edited, edited_by, edited_at, locked, locked_by, locked_at)
  values (p_key, p_text, case when p_text is null then null else auth.uid() end, case when p_text is null then null else now() end,
          p_locked, case when p_locked then auth.uid() end, case when p_locked then now() end)
  on conflict (key) do update set
    edited = case when p_locked and p_text is not null and n.edited is null then excluded.edited else n.edited end,
    edited_by = case when p_locked and p_text is not null and n.edited is null then excluded.edited_by else n.edited_by end,
    edited_at = case when p_locked and p_text is not null and n.edited is null then excluded.edited_at else n.edited_at end,
    locked = excluded.locked, locked_by = excluded.locked_by, locked_at = excluded.locked_at;
  return public.ats_get_dashboard_narrative(p_key);
end $function$;

revoke all on function public.ats_get_dashboard_narrative(text) from public, anon;
revoke all on function public.ats_save_dashboard_narrative(text, jsonb) from public, anon;
revoke all on function public.ats_lock_dashboard_narrative(text, boolean, jsonb) from public, anon;
grant execute on function public.ats_get_dashboard_narrative(text) to authenticated;
grant execute on function public.ats_save_dashboard_narrative(text, jsonb) to authenticated;
grant execute on function public.ats_lock_dashboard_narrative(text, boolean, jsonb) to authenticated;

commit;
