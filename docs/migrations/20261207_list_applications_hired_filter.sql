-- TEST 2026-12-07: Pipeline "Hired"/"Rejected" filter failed with INVALID_INPUT because list_applications
-- only accepted NEW/SCREEN/INTERVIEW while the applications Edge Function already allowed HIRED/REJECTED.
do $$ declare d text; n text; begin
  d := pg_get_functiondef('public.list_applications(uuid,uuid,text,integer,integer)'::regprocedure);
  n := replace(d, $x$p_stage not in ('NEW','SCREEN','INTERVIEW')$x$, $x$p_stage not in ('NEW','SCREEN','INTERVIEW','HIRED','REJECTED')$x$);
  if n = d then raise exception 'pattern not found'; end if;
  execute n;
end $$;
