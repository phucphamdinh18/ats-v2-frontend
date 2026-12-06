-- TEST (gizkwboagulytbmbkire) only. Peter, 2026-12-06 (audit M3): mark SENT offers past
-- expires_at as EXPIRED once a day. Runs 00:05 Asia/Ho_Chi_Minh (17:05 UTC).
-- expire_due_offers() already exists (SECURITY DEFINER, service_role only) and writes an
-- EXPIRED offer_event per offer. record_offer_response already rejects late responses.
-- Rollback: select cron.unschedule('ats-expire-due-offers');  (optionally: drop extension pg_cron;)
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'ats-expire-due-offers';
select cron.schedule('ats-expire-due-offers', '5 17 * * *', $$select public.expire_due_offers();$$);
