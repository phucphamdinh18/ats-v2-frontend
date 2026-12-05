-- Retire the legacy Offer creation path. New Offers are created only by
-- save_offer_workflow_draft (workflow_version 2), which requires the Offer lane,
-- an assigned approver, a template and the mail worker before anything is sent.
-- Existing Offers, stages and the legacy decide/send/withdraw guards are unchanged.
-- Check first: select count(*) from public.offer_proposals where workflow_version <> 2;
create or replace function public.create_offer_proposal(
  p_actor uuid, p_request_id uuid, p_application_id uuid, p_currency text,
  p_base_salary numeric, p_start_date date default null::date, p_notes text default null::text)
returns table(offer_id uuid, created boolean)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  raise exception 'MANAGED_OFFER_REQUIRED';
end;
$function$;

alter table public.offer_proposals alter column workflow_version set default 2;

-- Rollback: restore the previous create_offer_proposal body from the database
-- history (pg_get_functiondef before applying) and
-- `alter table public.offer_proposals alter column workflow_version set default 1;`
