-- Remove endpoint only; does not restore previously deleted Jobs.
drop function if exists public.ats_delete_empty_job(uuid);
