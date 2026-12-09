-- TEST only (gizkwboagulytbmbkire). 2026-12-09.
-- Home + Báo cáo cho Admin: một hàm CHỈ ĐỌC, chỉ Admin gọi được.
-- Không đổi bảng, không đổi quyền của role khác.
-- Rollback: rollback/rollback_admin_overview_20261209.sql
begin;

create or replace function public.ats_admin_overview(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_now timestamptz := now();
  v_result jsonb;
begin
  if not ats_private.is_admin() then raise exception 'ACCESS_DENIED'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '800 days' then
    raise exception 'INVALID_INPUT';
  end if;

  with
  people as (
    select u.id, coalesce(nullif(btrim(u.display_name), ''), split_part(a.email::text, '@', 1), 'ATS user') as name
    from public.app_users u left join auth.users a on a.id = u.id
  ),
  -- Lần thay đổi gần nhất của mỗi hồ sơ (tạo hoặc sự kiện cuối).
  apps as (
    select a.*, greatest(a.created_at, coalesce((select max(e.created_at) from public.application_events e where e.application_id = a.id), a.created_at)) as last_at
    from public.applications a
  ),
  job_stats as (
    select j.id, j.title, j.status, coalesce(nullif(btrim(j.business_unit), ''), '') as bu, coalesce(j.headcount, 1)::int as hc,
      (select count(*) from apps a where a.job_id = j.id and a.stage = 'HIRED')::int as hired,
      (select count(*) from apps a where a.job_id = j.id and a.status = 'ACTIVE'
         and exists (select 1 from public.offer_proposals o where o.application_id = a.id and o.status = 'ACCEPTED'))::int as waiting,
      (select count(*) from apps a where a.job_id = j.id and a.status = 'ACTIVE' and a.stage in ('NEW','SCREEN','INTERVIEW'))::int as active,
      (select count(*) from apps a where a.job_id = j.id and a.status = 'ACTIVE' and a.stage = 'NEW' and a.last_at < v_now - interval '3 days')::int as late_screen,
      (select count(*) from public.interviews i join apps a on a.id = i.application_id
         where a.job_id = j.id and i.status <> 'CANCELLED' and i.starts_at >= p_from and i.starts_at < p_to)::int as interviews,
      (select count(*) from public.offer_proposals o join apps a on a.id = o.application_id
         where a.job_id = j.id and o.status not in ('DRAFT','WITHDRAWN') and coalesce(o.submitted_at, o.created_at) >= p_from and coalesce(o.submitted_at, o.created_at) < p_to)::int as offers,
      (select count(*) from apps a where a.job_id = j.id and a.stage = 'HIRED'
         and coalesce(a.onboarding_confirmed_at, a.updated_at) >= p_from and coalesce(a.onboarding_confirmed_at, a.updated_at) < p_to)::int as hired_period,
      (select avg(extract(epoch from (coalesce(a.onboarding_confirmed_at, a.updated_at) - a.created_at)) / 86400) from apps a where a.job_id = j.id and a.stage = 'HIRED'
         and coalesce(a.onboarding_confirmed_at, a.updated_at) >= p_from and coalesce(a.onboarding_confirmed_at, a.updated_at) < p_to) as days_to_hire,
      j.hiring_manager_name
    from public.jobs j
    where j.status <> 'CANCELLED'
  ),
  job_gap as (
    select s.*, case when s.status in ('OPEN','ON_HOLD') then greatest(s.hc - s.hired - s.waiting, 0) else 0 end as gap
    from job_stats s
  ),
  ta as (
    select m.job_id, m.user_id, m.ta_assignment from public.job_memberships m where m.role = 'TA_RECRUITER'
  ),
  primary_ta as (
    -- Người giữ việc của Job: TA chính, không có thì mọi TA của Job.
    select t.job_id, t.user_id from ta t
    where t.ta_assignment = 'PRIMARY' or not exists (select 1 from ta p where p.job_id = t.job_id and p.ta_assignment = 'PRIMARY')
  ),
  hm as (
    select m.job_id, m.user_id from public.job_memberships m where m.role = 'HIRING_MANAGER'
  ),
  nudges as (
    -- 1. Hồ sơ mới quá 3 ngày chưa sàng lọc (Job đang tuyển).
    select p.user_id as holder, 'TA'::text as holder_role, 'SCREEN_LATE'::text as kind, a.job_id, count(*)::int as n,
      floor(extract(epoch from (v_now - min(a.last_at))) / 86400)::int as oldest_days
    from apps a join public.jobs j on j.id = a.job_id and j.status = 'OPEN' join primary_ta p on p.job_id = a.job_id
    where a.status = 'ACTIVE' and a.stage = 'NEW' and a.last_at < v_now - interval '3 days'
    group by 1, 2, 3, 4
    union all
    -- 2. Ứng viên ở vòng phỏng vấn nhưng không có lịch sắp tới, không có offer đang mở, đứng yên quá 3 ngày.
    select p.user_id, 'TA', 'INTERVIEW_UNSCHEDULED', a.job_id, count(*)::int,
      floor(extract(epoch from (v_now - min(a.last_at))) / 86400)::int
    from apps a join public.jobs j on j.id = a.job_id and j.status = 'OPEN' join primary_ta p on p.job_id = a.job_id
    where a.status = 'ACTIVE' and a.stage = 'INTERVIEW' and a.last_at < v_now - interval '3 days'
      and not exists (select 1 from public.interviews i where i.application_id = a.id and i.status = 'SCHEDULED' and i.starts_at >= v_now)
      and not exists (select 1 from public.offer_proposals o where o.application_id = a.id and o.status in ('DRAFT','PENDING','APPROVED','SENT','ACCEPTED'))
      and not exists (select 1 from public.interviews i where i.application_id = a.id and i.status <> 'CANCELLED' and coalesce(i.completed_at, i.ends_at) >= v_now - interval '3 days')
    group by 1, 2, 3, 4
    union all
    -- 3. Feedback phỏng vấn chưa gửi quá 2 ngày sau buổi phỏng vấn.
    select ip.user_id, case when ip.participant_role = 'HIRING_MANAGER' then 'HM' else 'INTERVIEWER' end, 'FEEDBACK_LATE', a.job_id, count(*)::int,
      floor(extract(epoch from (v_now - min(coalesce(i.completed_at, i.ends_at)))) / 86400)::int
    from public.interviews i join apps a on a.id = i.application_id and a.status = 'ACTIVE'
    join public.interview_participants ip on ip.interview_id = i.id and ip.participant_role in ('INTERVIEWER','HIRING_MANAGER')
    where i.status <> 'CANCELLED' and coalesce(i.completed_at, i.ends_at) < v_now - interval '2 days'
      and not exists (select 1 from public.interview_feedback f where f.interview_id = i.id and f.interviewer_id = ip.user_id and f.deleted_at is null)
    group by 1, 2, 3, 4
    union all
    -- 4. Offer chờ duyệt quá 3 ngày.
    select o.approver_id, 'APPROVER', 'OFFER_APPROVAL', a.job_id, count(*)::int,
      floor(extract(epoch from (v_now - min(coalesce(o.submitted_at, o.created_at)))) / 86400)::int
    from public.offer_proposals o join apps a on a.id = o.application_id
    where o.status = 'PENDING' and o.approver_id is not null and coalesce(o.submitted_at, o.created_at) < v_now - interval '3 days'
    group by 1, 2, 3, 4
    union all
    -- 5. Job chờ duyệt quá 3 ngày.
    select q.approver_id, 'APPROVER', 'JOB_APPROVAL', q.job_id, count(*)::int,
      floor(extract(epoch from (v_now - min(q.created_at))) / 86400)::int
    from public.job_approval_requests q
    where q.status = 'PENDING' and q.created_at < v_now - interval '3 days'
    group by 1, 2, 3, 4
  ),
  approver_rows as (
    select o.approver_id as uid, 'OFFER'::text as kind,
      extract(epoch from (o.decided_at - coalesce(o.submitted_at, o.created_at))) / 86400 as wait_days,
      (o.status = 'PENDING') as pending, coalesce(o.submitted_at, o.created_at) as since
    from public.offer_proposals o
    where o.approver_id is not null and (o.status = 'PENDING' or (o.decided_at >= p_from and o.decided_at < p_to))
    union all
    select q.approver_id, 'JOB', extract(epoch from (q.decided_at - q.created_at)) / 86400,
      (q.status = 'PENDING'), q.created_at
    from public.job_approval_requests q
    where q.status = 'PENDING' or (q.status in ('APPROVED','REJECTED') and q.decided_at >= p_from and q.decided_at < p_to)
  )
  select jsonb_build_object(
    'generated_at', v_now,
    'job_people', coalesce((select jsonb_agg(jsonb_build_object('job_id', j.id,
        'ta', coalesce((select jsonb_agg(t.user_id) from ta t where t.job_id = j.id), '[]'::jsonb),
        'hm', coalesce((select jsonb_agg(h.user_id) from hm h where h.job_id = j.id), '[]'::jsonb)))
      from public.jobs j), '[]'::jsonb),
    'people', coalesce((select jsonb_object_agg(p.id, p.name) from people p
      where exists (select 1 from public.job_memberships m where m.user_id = p.id)
         or exists (select 1 from public.offer_proposals o where o.approver_id = p.id)
         or exists (select 1 from public.job_approval_requests q where q.approver_id = p.id)
         or exists (select 1 from public.interview_participants ip where ip.user_id = p.id)), '{}'::jsonb),
    'tas', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('user_id', t.user_id, 'name', (select name from people where id = t.user_id),
        'primary_jobs', count(*) filter (where t.ta_assignment = 'PRIMARY'),
        'jobs', count(*) filter (where g.status in ('OPEN','ON_HOLD','DRAFT')),
        'gap', sum(g.gap), 'active', sum(g.active), 'late_screen', sum(g.late_screen),
        'interviews', sum(g.interviews), 'offers', sum(g.offers), 'hired', sum(g.hired_period),
        'days_to_hire', round(avg(g.days_to_hire)::numeric, 0)) as x
      from ta t join job_gap g on g.id = t.job_id group by t.user_id) s), '[]'::jsonb),
    'hms', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('user_id', h.user_id, 'name', (select name from people where id = h.user_id),
        'jobs', count(*) filter (where g.status in ('OPEN','ON_HOLD','DRAFT')),
        'hc', sum(case when g.status in ('OPEN','ON_HOLD') then g.hc else 0 end),
        'gap', sum(g.gap), 'waiting', sum(case when g.status in ('OPEN','ON_HOLD') then g.waiting else 0 end),
        'late_feedback', coalesce((select sum(n.n) from nudges n where n.holder = h.user_id and n.kind = 'FEEDBACK_LATE'), 0)) as x
      from hm h join job_gap g on g.id = h.job_id group by h.user_id) s), '[]'::jsonb),
    'totals', (select jsonb_build_object('jobs', count(*) filter (where status in ('OPEN','ON_HOLD','DRAFT')),
        'gap', coalesce(sum(gap), 0), 'active', coalesce(sum(active), 0), 'late_screen', coalesce(sum(late_screen), 0),
        'interviews', coalesce(sum(interviews), 0), 'offers', coalesce(sum(offers), 0), 'hired', coalesce(sum(hired_period), 0),
        'days_to_hire', round(avg(days_to_hire)::numeric, 0)) from job_gap),
    'approvers', coalesce((select jsonb_agg(x order by (x->>'avg_wait_days')::numeric desc nulls last) from (
      select jsonb_build_object('user_id', r.uid, 'name', (select name from people where id = r.uid), 'kind', r.kind,
        'decided', count(*) filter (where not r.pending),
        'avg_wait_days', round(avg(r.wait_days) filter (where not r.pending)::numeric, 1),
        'pending', count(*) filter (where r.pending),
        'oldest_pending_days', floor(max(extract(epoch from (v_now - r.since)) / 86400) filter (where r.pending))) as x
      from approver_rows r group by r.uid, r.kind) s), '[]'::jsonb),
    'nudges', coalesce((select jsonb_agg(jsonb_build_object('holder_id', n.holder, 'holder_name', (select name from people where id = n.holder),
        'holder_role', n.holder_role, 'kind', n.kind, 'job_id', n.job_id, 'job_title', (select title from public.jobs where id = n.job_id),
        'count', n.n, 'oldest_days', n.oldest_days) order by n.oldest_days desc) from nudges n), '[]'::jsonb),
    'admin', jsonb_build_object(
      'access_requests', (select count(*) from public.ats_access_requests r where r.status = 'PENDING'),
      'access_oldest_days', (select floor(extract(epoch from (v_now - min(r.requested_at))) / 86400) from public.ats_access_requests r where r.status = 'PENDING'),
      'no_primary_ta', coalesce((select jsonb_agg(jsonb_build_object('job_id', j.id, 'title', j.title, 'status', j.status,
          'tas', (select count(*) from ta t where t.job_id = j.id)) order by j.title)
        from public.jobs j where j.status in ('DRAFT','OPEN','ON_HOLD')
          and not exists (select 1 from ta t where t.job_id = j.id and t.ta_assignment = 'PRIMARY')), '[]'::jsonb),
      'drafts_not_sent', coalesce((select jsonb_agg(jsonb_build_object('job_id', j.id, 'title', j.title,
          'age_days', floor(extract(epoch from (v_now - j.created_at)) / 86400)) order by j.created_at)
        from public.jobs j where j.status = 'DRAFT'
          and not exists (select 1 from public.job_approval_requests q where q.job_id = j.id and q.status = 'PENDING')), '[]'::jsonb),
      'failed_emails', (select count(*) from public.offer_mail_outbox m where m.state in ('FAILED','UNCERTAIN') and m.created_at >= v_now - interval '30 days'),
      'failed_email_last', (select max(m.created_at) from public.offer_mail_outbox m where m.state in ('FAILED','UNCERTAIN') and m.created_at >= v_now - interval '30 days')
    )
  ) into v_result;
  return v_result;
end
$function$;

revoke all on function public.ats_admin_overview(timestamptz, timestamptz) from public, anon;
grant execute on function public.ats_admin_overview(timestamptz, timestamptz) to authenticated;

commit;
