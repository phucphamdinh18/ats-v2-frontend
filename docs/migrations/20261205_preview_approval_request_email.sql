-- TEST (gizkwboagulytbmbkire) only. Peter, 2026-12-05: approvers get both the in-ATS
-- notification and a real approval email. The Preview Apps Script worker (claim_ats /
-- finish_ats) now also delivers APPROVAL_REQUEST rows, still limited to preview test
-- mailboxes. Content is built at claim time and stored in letter_content so the
-- existing stale-PROCESSING sweep and finish_ats checks apply unchanged.
-- Rollback: /mnt/project-files/ats-fixes/rollback/approval_email_before_20261205.sql

create or replace function ats_private.is_preview_test_mailbox(p_email text)
 returns boolean language sql immutable set search_path to ''
as $function$
  select coalesce(
    lower(btrim(p_email)) ~ '^(phuc\.phamdinh18|dinhphuc18101993)(\+[a-z0-9_-]{1,40})?@gmail\.com$'
    or lower(btrim(p_email)) = 'nguyen.trong.nghia.81002119@gmail.com', false)
$function$;

create or replace function ats_private.claim_offer_mail(p_attempt_id uuid, p_ats_template boolean)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare m public.offer_mail_outbox%rowtype;o public.offer_proposals%rowtype;a public.applications%rowtype;t public.offer_letter_templates%rowtype;
 v_snap jsonb; v_content jsonb;
begin
 if p_attempt_id is null then raise exception 'INVALID_INPUT';end if;
 update public.offer_mail_outbox set state='UNCERTAIN',error_code='WORKER_INTERRUPTED' where state='PROCESSING' and (letter_content is not null)=p_ats_template and claimed_at<clock_timestamp()-interval '15 minutes';
 select * into m from public.offer_mail_outbox where state='PENDING'
 and (
   (not p_ats_template and letter_content is null)
   or (p_ats_template and ats_private.is_preview_test_mailbox(recipient) and (
        (kind='OFFER_LETTER' and letter_content is not null)
        or (kind='APPROVAL_REQUEST' and letter_content is null)))
 ) order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 select * into o from public.offer_proposals where id=m.offer_id;
 select * into a from public.applications where id=o.application_id;
 if not ats_private.offer_manager(coalesce((select actor_id from public.offer_workflow_requests where action='send_letter' and result->>'delivery_id'=m.id::text),o.created_by),a.job_id) or a.status<>'ACTIVE' or a.stage<>'INTERVIEW' or not ats_private.offer_approver(o.approver_id,a.job_id)
 or (m.kind='APPROVAL_REQUEST' and o.status<>'PENDING') or (m.kind='OFFER_LETTER' and (o.status<>'APPROVED' or a.offer_ready_at is null)) then
 update public.offer_mail_outbox set state='CANCELLED',error_code='SCOPE_OR_STATE_CHANGED' where id=m.id;return null;end if;
 select * into t from public.offer_letter_templates where id=o.letter_template_id;
 if p_ats_template and m.kind='APPROVAL_REQUEST' then
   v_snap := coalesce(o.proposal_snapshot,'{}'::jsonb);
   v_content := jsonb_build_object(
     'subject', '[ATS] Đề xuất Offer cần anh/chị duyệt / Offer proposal awaiting your approval – '
       || coalesce(v_snap->>'candidate_name','') || ' – ' || coalesce(v_snap->>'job_title',''),
     'body_text', concat_ws(E'\n',
       'Chào anh/chị,',
       '',
       'Có một đề xuất Offer đang chờ anh/chị duyệt trên ATS.',
       '',
       'Ứng viên / Candidate: ' || coalesce(v_snap->>'candidate_name','—'),
       'Vị trí / Job: ' || coalesce(v_snap->>'job_title','—') || coalesce(' (' || (v_snap->>'job_code') || ')',''),
       'Level: ' || coalesce(v_snap->>'level','—'),
       'Bộ phận / Department: ' || coalesce(v_snap->>'department','—'),
       'Ngày dự kiến onboard / Expected start: ' || coalesce(v_snap->>'start_date','—'),
       '',
       'Mở ATS để xem chi tiết và duyệt / Open ATS to review and approve:',
       'https://phucphamdinh18.github.io/ats-v2-frontend/preview/',
       '',
       'Email này được gửi tự động từ ATS (môi trường Preview/TEST).',
       'This is an automated message from ATS (Preview/TEST).'));
   update public.offer_mail_outbox set letter_content=v_content where id=m.id;
   m.letter_content := v_content;
 end if;
 update public.offer_mail_outbox set state='PROCESSING',attempt_id=p_attempt_id,claimed_at=clock_timestamp() where id=m.id;
 return jsonb_build_object('delivery_id',m.id,'attempt_id',p_attempt_id,'offer_id',o.id,'kind',m.kind,'recipient',m.recipient,'snapshot',o.proposal_snapshot,'template_drive_id',t.drive_file_id,'template_version',t.version,'letter_content',m.letter_content);
end $function$;

create or replace function public.finish_ats_offer_preview_mail(p_delivery_id uuid, p_attempt_id uuid, p_outcome text, p_reference text, p_document_id text, p_pdf_id text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
begin
 if not exists(select 1 from public.offer_mail_outbox where id=p_delivery_id and attempt_id=p_attempt_id
   and kind in ('OFFER_LETTER','APPROVAL_REQUEST') and letter_content is not null and ats_private.is_preview_test_mailbox(recipient))
 then raise exception 'DELIVERY_CONFLICT'; end if;
 return public.finish_offer_mail(p_delivery_id,p_attempt_id,p_outcome,p_reference,p_document_id,p_pdf_id);
end
$function$;

-- Approval emails queued for proposals that are no longer waiting for approval.
update public.offer_mail_outbox m set state='CANCELLED', error_code='PROPOSAL_NOT_PENDING'
 from public.offer_proposals p
 where p.id=m.offer_id and m.kind='APPROVAL_REQUEST' and m.state='PENDING' and p.status<>'PENDING';
