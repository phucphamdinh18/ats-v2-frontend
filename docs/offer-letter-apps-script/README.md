# ATS Offer Letter templates

After approval, a TA assigned to the Job or an Admin can create a template in Offers, select it, and preview the data merged from the approved proposal snapshot. ATS stores templates per Job and each saved version is immutable. Email and PDF use the same rendered content. Google Docs templates continue using the existing worker.

## Preview activation

1. Apply the ATS templates and worker readiness SQL migrations in that order. Deploy the two corresponding Edge Function sources. Keep existing JWT and HMAC settings.
2. Add `AtsOfferLetter.gs` to the existing ATS **Preview** Apps Script mail project. Set the Script Property `ATS_PREVIEW_OFFER_WORKER_SECRET` to the same value as the Edge secret of the same name (the worker signs both `claim_ats` and `finish_ats` with it) and add the restricted folder ID as `ATS_OFFER_ARCHIVE_FOLDER_ID`. The worker must report with `finish_ats`: plain `finish` is checked against a different secret and skips the Preview recipient guard, so a delivered letter would stay PROCESSING and later turn UNCERTAIN. Install a one-minute time-driven trigger for `deliverAtsOfferLetter` and authorize the designated Preview sender account. The preview card reports whether the worker has checked in recently. The script only mails addresses matching `ATS_PREVIEW_RECIPIENT_PATTERN`; keep it in step with `ats_private.is_preview_test_mailbox` on TEST, or letters to a newly allowed mailbox fail silently (Executions still shows Completed).
3. Use a synthetic application with a controlled recipient to exercise Create template, preview, and explicit Send Offer Letter. Verify the PDF, the Gmail message, and Sent status. Check that a TA on a different Job cannot select the template.

## Rollback

Redeploy the previous Preview revision to hide the editor. Retain both additive migrations and the current dispatcher until any template deliveries already queued have been reconciled. Disable the new Apps Script trigger only after that check. Keep records and attachments for audit.
