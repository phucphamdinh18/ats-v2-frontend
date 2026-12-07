-- TEST 2026-12-07 (Peter): closed or cancelled Jobs stay editable. Run via execute_sql.
-- Rollback: ats-fixes/rollback/job_edit_closed_before_20261207.sql
do $$ declare d text; n text; f text; begin
 foreach f in array array['public.admin_get_job_edit(uuid,uuid)','public.admin_update_job_edit(uuid,uuid,uuid,timestamptz,jsonb)'] loop
  d := pg_get_functiondef(f::regprocedure);
  n := replace(d, $x$if j.status not in ('DRAFT','OPEN','ON_HOLD') then$x$, $x$if j.status not in ('DRAFT','OPEN','ON_HOLD','CLOSED','CANCELLED') then$x$);
  if n = d then raise exception 'pattern not found in %', f; end if;
  execute n;
 end loop; end $$;
