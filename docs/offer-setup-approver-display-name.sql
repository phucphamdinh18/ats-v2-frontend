-- Preview: resolve the display name for the existing authorized approver picker.
create or replace function public.get_offer_workflow_setup(p_actor uuid, p_job_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not ats_private.offer_manager(p_actor, p_job_id) then
    raise exception 'OFFER_ACCESS_REQUIRED';
  end if;

  return jsonb_build_object(
    'approvers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'display_name', coalesce(
          nullif(btrim(u.display_name), ''),
          nullif(btrim(a.raw_user_meta_data->>'full_name'), '')
        )
      ))
      from public.offer_approver_grants g
      join public.app_users u on u.id = g.user_id
      left join auth.users a on a.id = u.id
      where g.job_id = p_job_id and u.is_active
    ), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'version', t.version))
      from public.offer_letter_templates t
    ), '[]'::jsonb)
  );
end;
$function$;

-- Rollback: restore the previous function definition, using u.display_name
-- directly in the approver JSON and removing the auth.users join.
