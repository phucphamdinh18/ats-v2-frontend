/**
 * Mirror of the deployed ATS V2 Preview Apps Script ("ATS V2 Offer Letter Preview",
 * file Code.gs) as of 2026-12-05. Install a one-minute time-driven trigger for
 * deliverAtsOfferLetter.
 *
 * Script properties: ATS_PREVIEW_OFFER_WORKER_SECRET (same value as the Edge secret
 * of the same name; claim_ats and finish_ats are signed with it),
 * ATS_OFFER_ARCHIVE_FOLDER_ID (restricted Google Drive folder, see
 * prepareAtsOfferPreview).
 *
 * Delivers OFFER_LETTER (Doc + PDF attachment) and APPROVAL_REQUEST (plain email).
 * ATS_PREVIEW_RECIPIENT_PATTERN must list the same mailboxes as
 * ats_private.is_preview_test_mailbox on TEST. Errors inside a job are recorded as
 * FAILED/UNCERTAIN through finish_ats, so the Executions page still shows
 * "Completed" for a failed letter: check the delivery state in ATS.
 */
// ATS V2 Preview only. TA queues approved letters from ATS.
// Must match ats_private.is_preview_test_mailbox on TEST.
const ATS_PREVIEW_RECIPIENT_PATTERN = /^((phuc\.phamdinh18|dinhphuc18101993)(\+[a-z0-9_-]{1,40})?|nguyen\.trong\.nghia\.81002119)@gmail\.com$/;
const ATS_PREVIEW_DISPATCH = 'https://gizkwboagulytbmbkire.supabase.co/functions/v1/offer-mail-dispatch';

function deliverAtsOfferLetter() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const secret = properties.getProperty('ATS_PREVIEW_OFFER_WORKER_SECRET');
    const folderId = properties.getProperty('ATS_OFFER_ARCHIVE_FOLDER_ID');
    if (!secret || secret.length < 32 || !folderId) throw new Error('Offer worker configuration is incomplete.');
    const archive = DriveApp.getFolderById(folderId);
    if (MailApp.getRemainingDailyQuota() < 1) return;
    const job = callAtsOfferDispatch_({ action: 'claim_ats', attempt_id: Utilities.getUuid() }, secret);
    if (!job) return;
    const finish = { action: 'finish_ats', delivery_id: job.delivery_id, attempt_id: job.attempt_id };
    let sending = false;
    try {
      const recipient = String(job.recipient).trim().toLowerCase();
      if (!ATS_PREVIEW_RECIPIENT_PATTERN.test(recipient)) {
        throw new Error('Recipient is outside the Preview test account.');
      }
      const letter = job.letter_content;
      if (!letter || typeof letter.subject !== 'string' || typeof letter.body_text !== 'string') {
        throw new Error('Invalid Offer Letter content.');
      }
      if (job.kind === 'APPROVAL_REQUEST') {
        // Internal approval email: plain text, no document or attachment.
        sending = true;
        MailApp.sendEmail({ to: recipient, subject: '[ATS PREVIEW] ' + letter.subject, body: letter.body_text });
      } else {
        if (job.kind !== 'OFFER_LETTER') throw new Error('Unsupported delivery kind.');
        const doc = DocumentApp.create('Offer Letter - ' + job.delivery_id);
        doc.getBody().setText(letter.body_text);
        doc.saveAndClose();
        const source = DriveApp.getFileById(doc.getId());
        source.moveTo(archive);
        const attachment = source.getAs(MimeType.PDF).setName('Offer Letter.pdf');
        const pdf = archive.createFile(attachment.copyBlob().setName('Offer Letter - ' + job.delivery_id + '.pdf'));
        finish.document_id = source.getId();
        finish.pdf_id = pdf.getId();
        sending = true;
        MailApp.sendEmail({ to: recipient, subject: '[ATS PREVIEW] ' + letter.subject, body: letter.body_text, attachments: [attachment] });
      }
      finish.reference = 'mailapp:' + job.delivery_id;
      finish.outcome = 'SENT';
    } catch (error) {
      finish.outcome = sending ? 'UNCERTAIN' : 'FAILED';
    }
    callAtsOfferDispatch_(finish, secret);
  } finally {
    lock.releaseLock();
  }
}

function callAtsOfferDispatch_(command, secret) {
  const payload = JSON.stringify({ ...command, timestamp: Date.now(), nonce: Utilities.getUuid() });
  const signature = Utilities.computeHmacSha256Signature(payload, secret, Utilities.Charset.UTF_8)
    .map((byte) => ('0' + (byte & 255).toString(16)).slice(-2)).join('');
  const response = UrlFetchApp.fetch(ATS_PREVIEW_DISPATCH, {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ payload, signature }),
    muteHttpExceptions: true, followRedirects: false,
  });
  if (response.getResponseCode() !== 200) throw new Error('Offer dispatch returned HTTP ' + response.getResponseCode());
  return JSON.parse(response.getContentText()).result;
}

// Run once as the Preview owner to prepare the private PDF archive.
function prepareAtsOfferPreview() {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty('ATS_OFFER_ARCHIVE_FOLDER_ID')) return;
  const folder = DriveApp.createFolder('ATS V2 Offer Letter Preview - Private Archive');
  properties.setProperty('ATS_OFFER_ARCHIVE_FOLDER_ID', folder.getId());
}
