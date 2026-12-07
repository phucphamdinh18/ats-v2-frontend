-- TEST 2026-12-07 (Peter): Status dropdown in Edit Job. admin_update_job_edit accepts "status"
-- (DRAFT/OPEN/ON_HOLD/CLOSED/CANCELLED); a Job leaving DRAFT gets job_code ATS-<id> and opened_at.
-- Dates follow job_status_dates. Rollback: ats-fixes/rollback/job_edit_status_before_20261207.sql
do $$ declare d text; n text; begin
 d := pg_get_functiondef('public.admin_update_job_edit(uuid,uuid,uuid,timestamptz,jsonb)'::regprocedure);
 n := replace(d, $x$allowed text[]:=array['title',$x$, $x$allowed text[]:=array['status','title',$x$);
 n := replace(n, $x$ if length(coalesce(v.section,''))>120 then raise exception 'INVALID_INPUT';end if;$x$,
   $x$ if length(coalesce(v.section,''))>120 then raise exception 'INVALID_INPUT';end if;
 if v.status is null or v.status not in ('DRAFT','OPEN','ON_HOLD','CLOSED','CANCELLED') then raise exception 'INVALID_INPUT';end if;$x$);
 n := replace(n, $x$update public.jobs set title=v.title,$x$,
   $x$update public.jobs set status=v.status,job_code=coalesce(j.job_code,case when v.status<>'DRAFT' then 'ATS-'||upper(replace(j.id::text,'-','')) end),opened_at=case when v.status='OPEN' then coalesce(j.opened_at,now()) else j.opened_at end,title=v.title,$x$);
 n := replace(n, $x$'job_status',j.status,'changed',true$x$, $x$'job_status',v.status,'changed',true$x$);
 execute n;
end $$;
