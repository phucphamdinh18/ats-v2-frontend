/**
 * Add this file to the ATS Preview Apps Script mail project. Install a time-driven
 * trigger for deliverAtsOfferLetter. Existing Google Docs template jobs use the
 * old handler and are never picked up by this handler.
 *
 * Script properties: ATS_OFFER_MAIL_SECRET (same value as the Edge secret
 * ATS_PREVIEW_OFFER_WORKER_SECRET; claim_ats and finish_ats both use it),
 * ATS_OFFER_ARCHIVE_FOLDER_ID (restricted Google Drive folder).
 */
function deliverAtsOfferLetter() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const secret = properties.getProperty('ATS_OFFER_MAIL_SECRET');
    const folderId = properties.getProperty('ATS_OFFER_ARCHIVE_FOLDER_ID');
    if (!secret || secret.length < 32 || !folderId) throw new Error('Offer worker configuration is incomplete.');
    const archive = DriveApp.getFolderById(folderId);
    if (MailApp.getRemainingDailyQuota() < 1) return;

    const job = callAtsOfferDispatch_({action: 'claim_ats', attempt_id: Utilities.getUuid()}, secret);
    if (!job) return;
    const finish = {action: 'finish_ats', delivery_id: job.delivery_id, attempt_id: job.attempt_id};
    let sending = false;
    try {
      const letter = job.letter_content;
      if (!letter || typeof letter.subject !== 'string' || typeof letter.body_text !== 'string'
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(job.recipient)) throw new Error('Invalid Offer Letter job.');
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
      MailApp.sendEmail({to: job.recipient, subject: letter.subject, body: letter.body_text, attachments: [attachment]});
      finish.reference = 'mailapp:' + job.delivery_id;
      finish.outcome = 'SENT';
    } catch (error) {
      finish.outcome = sending ? 'UNCERTAIN' : 'FAILED';
    }
    // If this call fails after sending, leave PROCESSING for reconciliation.
    // Never resend the email on an ambiguous transport failure.
    callAtsOfferDispatch_(finish, secret);
  } finally {
    lock.releaseLock();
  }
}

function callAtsOfferDispatch_(command, secret) {
  const payload = JSON.stringify({...command, timestamp: Date.now(), nonce: Utilities.getUuid()});
  const signature = Utilities.computeHmacSha256Signature(payload, secret, Utilities.Charset.UTF_8)
    .map((byte) => ('0' + (byte & 255).toString(16)).slice(-2)).join('');
  const response = UrlFetchApp.fetch('https://gizkwboagulytbmbkire.supabase.co/functions/v1/offer-mail-dispatch', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({payload, signature}),
    muteHttpExceptions: true,
    followRedirects: false,
  });
  if (response.getResponseCode() !== 200) throw new Error('Offer dispatch returned HTTP ' + response.getResponseCode());
  return JSON.parse(response.getContentText()).result;
}
