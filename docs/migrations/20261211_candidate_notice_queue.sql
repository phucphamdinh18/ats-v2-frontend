-- ATS V2 · 2026-12-11 · "Position filled" reminder reads the email queue (Peter: ChatGPT's queue is the core).
-- Needs 20261211_candidate_notice.sql + 20261211_rejection_mail.sql + 20261211_position_filled_mail.sql already run.
-- A candidate closed as POSITION_FILLED counts as told when the queued email was SENT, or the TA marked
-- "told another way" (phone…). QUEUED/PROCESSING = scheduled (no reminder). FAILED/UNCERTAIN/none = still to do.
-- Safe to run more than once. Rollback: rollback_candidate_notice_queue_20261211.sql

drop function if exists public.ats_candidate_notices(uuid, boolean);
create function public.ats_candidate_notices(p_job_id uuid default null, p_pending_only boolean default true)
returns table(application_id uuid, job_id uuid, job_title text, candidate_name text, candidate_email text,
              closed_at timestamptz, sent_at timestamptz, sent_by_name text,
              mail_status text, mail_due_at timestamptz, mail_sent_at timestamptz, email_allowed boolean)
language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'ACCESS_DENIED'; end if;
  return query
  select a.id, a.job_id, j.title, c.full_name, c.email, a.rejected_at, a.candidate_notice_sent_at, u.display_name,
         m.status, m.due_at, m.sent_at, ats_private.is_preview_test_mailbox(c.email)
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.candidates c on c.id = a.candidate_id
  left join public.app_users u on u.id = a.candidate_notice_sent_by
  left join lateral (select q.status, q.due_at, q.sent_at from ats_private.rejection_mail q
                     where q.application_id = a.id and q.request_id = a.rejection_request_id
                     order by q.created_at desc limit 1) m on true
  where a.status = 'REJECTED' and a.outcome_reason = 'POSITION_FILLED'
    and a.rejected_at >= now() - interval '60 days'
    and (p_job_id is null or a.job_id = p_job_id)
    and (not p_pending_only or (a.candidate_notice_sent_at is null and coalesce(m.status, '') not in ('SENT', 'QUEUED', 'PROCESSING')))
    and ats_private.can_manage_application_job(auth.uid(), a.job_id)
  order by a.rejected_at, c.full_name
  limit 500;
end $function$;

-- Queue the "position filled" email for candidates ALREADY closed as POSITION_FILLED (closed without email,
-- or closed before the queue existed). Same queue, worker, TEST allowlist and schedule rules as ats_reject_with_mail.
-- One personalised email per candidate ({{candidate_name}}, {{job_title}}). Skips anyone already sent/scheduled.
create or replace function public.ats_queue_position_filled_mail(p_job_id uuid, p_ids uuid[], p_subject text, p_body text,
  p_timing text, p_custom_at timestamptz) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare r record; v_job text; d timestamp; due timestamptz; remaining int; queued int := 0; skipped int := 0; errors jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(), p_job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 500 then raise exception 'INVALID_INPUT'; end if;
  if not exists(select 1 from ats_private.rejection_worker_health where checked_at > now() - interval '5 minutes') then raise exception 'REJECTION_MAIL_WORKER_OFFLINE'; end if;
  if nullif(btrim(p_subject), '') is null or length(p_subject) > 200 or p_subject ~ '[\r\n]' or nullif(btrim(p_body), '') is null or length(p_body) > 15000 then raise exception 'INVALID_EMAIL_CONTENT'; end if;
  if p_timing = 'NOW' then due := now();
  elsif p_timing in ('2', '5') then
    d := now() at time zone 'Asia/Bangkok'; remaining := p_timing::int;
    while remaining > 0 loop d := d + interval '1 day'; if extract(isodow from d) < 6 then remaining := remaining - 1; end if; end loop;
    due := d at time zone 'Asia/Bangkok';
  elsif p_timing = 'CUSTOM' and p_custom_at > now() and p_custom_at < now() + interval '90 days' then due := p_custom_at;
  else raise exception 'INVALID_EMAIL_SCHEDULE'; end if;
  select title into v_job from public.jobs where id = p_job_id;
  for r in select a.id, a.rejection_request_id, c.full_name, c.email from public.applications a join public.candidates c on c.id = a.candidate_id
           where a.job_id = p_job_id and a.id = any(p_ids) order by a.id for update of a loop
    begin
      perform 1 from public.applications a where a.id = r.id and a.status = 'REJECTED' and a.outcome_reason = 'POSITION_FILLED' and a.rejection_request_id is not null;
      if not found then raise exception 'NOT_POSITION_FILLED'; end if;
      if not ats_private.is_preview_test_mailbox(r.email) then raise exception 'PREVIEW_TEST_MAILBOX_REQUIRED'; end if;
      if exists(select 1 from ats_private.rejection_mail q where q.request_id = r.rejection_request_id) then raise exception 'ALREADY_QUEUED'; end if;
      insert into ats_private.rejection_mail(application_id, request_id, actor_id, recipient, subject, body, due_at)
      values (r.id, r.rejection_request_id, auth.uid(), lower(btrim(r.email)),
              btrim(replace(replace(p_subject, '{{candidate_name}}', r.full_name), '{{job_title}}', v_job)),
              replace(replace(p_body, '{{candidate_name}}', r.full_name), '{{job_title}}', v_job), due);
      queued := queued + 1;
    exception when others then
      skipped := skipped + 1; errors := errors || jsonb_build_array(jsonb_build_object('application_id', r.id, 'error', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('queued', queued, 'skipped', skipped, 'due_at', due, 'errors', errors);
end $function$;

revoke all on function public.ats_candidate_notices(uuid, boolean) from public, anon;
revoke all on function public.ats_queue_position_filled_mail(uuid, uuid[], text, text, text, timestamptz) from public, anon;
grant execute on function public.ats_candidate_notices(uuid, boolean) to authenticated;
grant execute on function public.ats_queue_position_filled_mail(uuid, uuid[], text, text, text, timestamptz) to authenticated;
