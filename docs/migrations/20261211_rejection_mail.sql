create table if not exists ats_private.rejection_mail (
 id uuid primary key default gen_random_uuid(), application_id uuid not null references public.applications(id) on delete restrict,
 request_id uuid not null unique, actor_id uuid not null, recipient text not null, subject text not null, body text not null,
 due_at timestamptz not null, status text not null default 'QUEUED' check(status in ('QUEUED','PROCESSING','SENT','FAILED','UNCERTAIN','CANCELLED')),
 attempt_id uuid unique, claimed_at timestamptz, sent_at timestamptz, created_at timestamptz not null default now()
);
alter table ats_private.rejection_mail enable row level security;
create index if not exists rejection_mail_due_idx on ats_private.rejection_mail(due_at) where status='QUEUED';
create table if not exists ats_private.rejection_worker_health(singleton boolean primary key default true check(singleton), checked_at timestamptz not null);
alter table ats_private.rejection_worker_health enable row level security;
create or replace function public.ats_rejection_mail_context(p_application_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.applications%rowtype; v_email text; v_job text; m ats_private.rejection_mail%rowtype;
begin
 select * into a from public.applications where id=p_application_id;
 if not found or auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(),a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
 select c.email,j.title into v_email,v_job from public.candidates c cross join public.jobs j where c.id=a.candidate_id and j.id=a.job_id;
 select * into m from ats_private.rejection_mail where application_id=a.id order by created_at desc limit 1;
 return jsonb_build_object('email',v_email,'job_title',v_job,'allowed',ats_private.is_preview_test_mailbox(v_email),'ready',exists(select 1 from ats_private.rejection_worker_health where checked_at>now()-interval '5 minutes'),'status',m.status,'due_at',m.due_at,'sent_at',m.sent_at);
end $$;
create or replace function public.ats_reject_with_mail(p_application_id uuid,p_reason text,p_note text,p_request_id uuid,p_subject text,p_body text,p_timing text,p_custom_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.applications%rowtype; v_email text; d timestamp; due timestamptz; remaining int; result jsonb;
begin
 select * into a from public.applications where id=p_application_id for update;
 if not found or auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(),a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
 if exists(select 1 from ats_private.rejection_mail where request_id=p_request_id and application_id=a.id) then return jsonb_build_object('changed',false); end if;
 if p_reason='POSITION_FILLED' then raise exception 'USE_POSITION_FILLED_NOTICE'; end if;
 if not exists(select 1 from ats_private.rejection_worker_health where checked_at>now()-interval '5 minutes') then raise exception 'REJECTION_MAIL_WORKER_OFFLINE'; end if;
 select c.email into v_email from public.candidates c where c.id=a.candidate_id;
 if not ats_private.is_preview_test_mailbox(v_email) then raise exception 'PREVIEW_TEST_MAILBOX_REQUIRED'; end if;
 if nullif(btrim(p_subject),'') is null or length(p_subject)>200 or p_subject ~ '[\r\n]' or nullif(btrim(p_body),'') is null or length(p_body)>15000 then raise exception 'INVALID_EMAIL_CONTENT'; end if;
 if p_timing='NOW' then due:=now();
 elsif p_timing in ('2','5') then
 d:=now() at time zone 'Asia/Bangkok'; remaining:=p_timing::int;
 while remaining>0 loop d:=d+interval '1 day'; if extract(isodow from d)<6 then remaining:=remaining-1; end if; end loop;
 due:=d at time zone 'Asia/Bangkok';
 elsif p_timing='CUSTOM' and p_custom_at>now() and p_custom_at<now()+interval '90 days' then due:=p_custom_at;
 else raise exception 'INVALID_EMAIL_SCHEDULE'; end if;
 result:=public.ats_close_application(a.id,'REJECT',p_reason,p_note,p_request_id);
 insert into ats_private.rejection_mail(application_id,request_id,actor_id,recipient,subject,body,due_at) values(a.id,p_request_id,auth.uid(),lower(btrim(v_email)),btrim(p_subject),p_body,due);
 return result||jsonb_build_object('due_at',due,'mail_status','QUEUED');
end $$;
create or replace function ats_private.cancel_rejection_mail() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status='REJECTED' and (new.status is distinct from old.status or new.rejection_request_id is distinct from old.rejection_request_id) then
 update ats_private.rejection_mail set status='UNCERTAIN' where application_id=old.id and status='PROCESSING' and claimed_at<now()-interval '10 minutes';
 if exists(select 1 from ats_private.rejection_mail where application_id=old.id and status='PROCESSING') then raise exception 'REJECTION_MAIL_SENDING'; end if;
 update ats_private.rejection_mail set status='CANCELLED' where application_id=old.id and status in ('QUEUED','FAILED');
 end if; return new;
end $$;
drop trigger if exists ats_cancel_rejection_mail on public.applications;
create trigger ats_cancel_rejection_mail before update of status,rejection_request_id on public.applications for each row execute function ats_private.cancel_rejection_mail();
create or replace function public.ats_claim_rejection_mail(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a_id uuid; m ats_private.rejection_mail%rowtype;
begin
 insert into ats_private.rejection_worker_health(singleton,checked_at) values(true,now()) on conflict(singleton) do update set checked_at=excluded.checked_at;
 update ats_private.rejection_mail set status='UNCERTAIN' where status='PROCESSING' and claimed_at<now()-interval '10 minutes';
 select a.id into a_id from public.applications a join ats_private.rejection_mail q on q.application_id=a.id and q.request_id=a.rejection_request_id join public.candidates c on c.id=a.candidate_id
 where a.status='REJECTED' and q.status='QUEUED' and q.due_at<=now() and ats_private.is_preview_test_mailbox(q.recipient) and lower(btrim(c.email))=q.recipient
 order by q.due_at limit 1 for update of a skip locked;
 if not found then return null; end if;
 update ats_private.rejection_mail set status='PROCESSING',attempt_id=p_attempt_id,claimed_at=now() where application_id=a_id and status='QUEUED' returning * into m;
 return jsonb_build_object('delivery_id',m.id,'attempt_id',m.attempt_id,'recipient',m.recipient,'subject',m.subject,'body',m.body);
end $$;
create or replace function public.ats_finish_rejection_mail(p_delivery_id uuid,p_attempt_id uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_outcome not in ('SENT','FAILED','UNCERTAIN') then raise exception 'INVALID_INPUT'; end if;
 update ats_private.rejection_mail set status=p_outcome,sent_at=case when p_outcome='SENT' then now() else null end where id=p_delivery_id and attempt_id=p_attempt_id and status='PROCESSING';
 return found;
end $$;
create or replace function public.ats_retry_rejection_mail(p_application_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.applications%rowtype;
begin
 select * into a from public.applications where id=p_application_id for update;
 if not found or auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(),a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
 if a.status<>'REJECTED' then raise exception 'APPLICATION_NOT_CLOSED'; end if;
 update ats_private.rejection_mail set status='QUEUED',due_at=now(),attempt_id=null,claimed_at=null where application_id=a.id and request_id=a.rejection_request_id and status='FAILED';
 return found;
end $$;
revoke all on function public.ats_rejection_mail_context(uuid),public.ats_reject_with_mail(uuid,text,text,uuid,text,text,text,timestamptz),public.ats_retry_rejection_mail(uuid) from public,anon;
grant execute on function public.ats_rejection_mail_context(uuid),public.ats_reject_with_mail(uuid,text,text,uuid,text,text,text,timestamptz),public.ats_retry_rejection_mail(uuid) to authenticated;
revoke all on function public.ats_claim_rejection_mail(uuid),public.ats_finish_rejection_mail(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ats_claim_rejection_mail(uuid),public.ats_finish_rejection_mail(uuid,uuid,text) to service_role;