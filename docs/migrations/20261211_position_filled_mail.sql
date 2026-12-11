create or replace function public.ats_reject_with_mail(p_application_id uuid,p_reason text,p_note text,p_request_id uuid,p_subject text,p_body text,p_timing text,p_custom_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.applications%rowtype; v_email text; d timestamp; due timestamptz; remaining int; result jsonb;
begin
 select * into a from public.applications where id=p_application_id for update;
 if not found or auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(),a.job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
 if exists(select 1 from ats_private.rejection_mail where request_id=p_request_id and application_id=a.id) then return jsonb_build_object('changed',false); end if;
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

create or replace function public.ats_position_filled_targets(p_job_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not ats_private.can_manage_application_job(auth.uid(),p_job_id) then raise exception 'APPLICATION_ACCESS_REQUIRED'; end if;
 if not exists(select 1 from public.jobs j where j.id=p_job_id and (j.status<>'OPEN' or ats_private.job_filled(j.id)>=greatest(coalesce(j.headcount,1),1))) then raise exception 'JOB_NOT_FILLED'; end if;
 return jsonb_build_object('ready',exists(select 1 from ats_private.rejection_worker_health where checked_at>now()-interval '5 minutes'),'rows',coalesce((select jsonb_agg(jsonb_build_object('application_id',a.id,'name',c.full_name,'email',c.email,'allowed',ats_private.is_preview_test_mailbox(c.email)) order by c.full_name) from public.applications a join public.candidates c on c.id=a.candidate_id where a.job_id=p_job_id and a.status='ACTIVE' and a.stage in ('NEW','SCREEN','INTERVIEW') and not exists(select 1 from public.offer_proposals o where o.application_id=a.id and o.status='ACCEPTED')), '[]'::jsonb));
end $$;
create or replace function public.ats_close_position_filled_with_mail(p_job_id uuid,p_ids uuid[],p_notify boolean,p_subject text,p_body text,p_timing text,p_custom_at timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; n int:=0; skipped int:=0; queued int:=0; v_job text; errors jsonb:='[]'::jsonb;
begin
 perform public.ats_position_filled_targets(p_job_id);
 select title into v_job from public.jobs where id=p_job_id;
 if coalesce(cardinality(p_ids),0)=0 or cardinality(p_ids)>500 then raise exception 'INVALID_INPUT'; end if;
 for r in select a.id,c.full_name from public.applications a join public.candidates c on c.id=a.candidate_id where a.job_id=p_job_id and a.id=any(p_ids) order by a.id loop
 begin
 if p_notify then
 perform public.ats_reject_with_mail(r.id,'POSITION_FILLED',null,gen_random_uuid(),replace(replace(p_subject,'{{candidate_name}}',r.full_name),'{{job_title}}',v_job),replace(replace(p_body,'{{candidate_name}}',r.full_name),'{{job_title}}',v_job),p_timing,p_custom_at);
 queued:=queued+1;
 else perform public.ats_close_application(r.id,'REJECT','POSITION_FILLED',null,gen_random_uuid()); end if;
 n:=n+1;
 exception when others then skipped:=skipped+1; errors:=errors||jsonb_build_array(jsonb_build_object('application_id',r.id,'error',sqlerrm)); end;
 end loop;
 return jsonb_build_object('closed',n,'queued',queued,'skipped',skipped,'errors',errors);
end $$;
revoke all on function public.ats_position_filled_targets(uuid), public.ats_close_position_filled_with_mail(uuid,uuid[],boolean,text,text,text,timestamptz) from public,anon;
grant execute on function public.ats_position_filled_targets(uuid), public.ats_close_position_filled_with_mail(uuid,uuid[],boolean,text,text,text,timestamptz) to authenticated;
