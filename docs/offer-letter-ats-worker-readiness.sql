create table ats_private.offer_ats_worker (
  singleton boolean primary key check (singleton),
  last_seen_at timestamptz not null
);
revoke all on ats_private.offer_ats_worker from public, anon, authenticated;

create function ats_private.ats_offer_worker_ready()
returns boolean language sql security definer set search_path to '' as $$
  select exists (select 1 from ats_private.offer_ats_worker
    where singleton and last_seen_at > clock_timestamp() - interval '10 minutes');
$$;
revoke all on function ats_private.ats_offer_worker_ready() from public, anon, authenticated;

create or replace function public.claim_ats_offer_mail(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if p_attempt_id is null then raise exception 'INVALID_INPUT'; end if;
  insert into ats_private.offer_ats_worker values(true,clock_timestamp())
  on conflict(singleton) do update set last_seen_at=excluded.last_seen_at;
  return ats_private.claim_offer_mail(p_attempt_id,true);
end
$$;

create function ats_private.guard_native_offer_letter_delivery()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.letter_content is not null and not ats_private.ats_offer_worker_ready()
    then raise exception 'OFFER_MAIL_WORKER_UNAVAILABLE'; end if;
  return new;
end
$$;
revoke all on function ats_private.guard_native_offer_letter_delivery() from public, anon, authenticated;

-- Same-event triggers run by name. Capture the approved letter before validating readiness.
create trigger guard_native_offer_letter_delivery before insert on public.offer_mail_outbox
for each row execute function ats_private.guard_native_offer_letter_delivery();

create or replace function public.preview_offer_letter(p_actor uuid, p_offer_id uuid, p_template_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare o public.offer_proposals%rowtype; t public.offer_letter_templates%rowtype; job uuid;
begin
  select * into o from public.offer_proposals where id=p_offer_id and workflow_version=2;
  if not found then raise exception 'OFFER_NOT_FOUND'; end if;
  select job_id into job from public.applications where id=o.application_id;
  if not ats_private.offer_manager(p_actor,job) then raise exception 'OFFER_ACCESS_REQUIRED'; end if;
  if o.status<>'APPROVED' then raise exception 'OFFER_APPROVED_REQUIRED'; end if;
  select * into t from public.offer_letter_templates where id=p_template_id and job_id=job;
  if not found then raise exception 'TEMPLATE_REQUIRED'; end if;
  return ats_private.render_offer_letter(t.subject,t.body_text,o.proposal_snapshot)
    || jsonb_build_object('delivery_ready',ats_private.ats_offer_worker_ready());
end
$$;
