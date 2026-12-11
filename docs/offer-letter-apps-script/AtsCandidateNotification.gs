// Preview-only candidate notification worker. Uses existing Preview HMAC secret.
function deliverAtsCandidateNotification() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const secret = PropertiesService.getScriptProperties().getProperty('ATS_PREVIEW_OFFER_WORKER_SECRET');
    if (!secret || secret.length < 32) throw new Error('Preview worker configuration missing.');
    if (MailApp.getRemainingDailyQuota() < 1) return;
    const job = callAtsCandidateDispatch_({action:'claim',attempt_id:Utilities.getUuid()},secret);
    if (!job) return;
    const finish={action:'finish',delivery_id:job.delivery_id,attempt_id:job.attempt_id};
    let sending=false;
    try {
      const recipient=String(job.recipient).trim().toLowerCase();
      if (!/^((phuc\.phamdinh18|dinhphuc18101993)(\+[a-z0-9_-]{1,40})?|nguyen\.trong\.nghia\.81002119)@gmail\.com$/.test(recipient)) throw new Error('Not a Preview test mailbox.');
      if(typeof job.subject!=='string'||typeof job.body!=='string')throw new Error('Invalid email.');
      sending=true;
      MailApp.sendEmail({to:recipient,subject:'[ATS PREVIEW] '+job.subject,body:job.body});
      finish.outcome='SENT';
    } catch(e) { finish.outcome=sending?'UNCERTAIN':'FAILED'; }
    callAtsCandidateDispatch_(finish,secret);
  } finally { lock.releaseLock(); }
}
function callAtsCandidateDispatch_(command,secret) {
  const payload=JSON.stringify({...command,timestamp:Date.now(),nonce:Utilities.getUuid()});
  const signature=Utilities.computeHmacSha256Signature(payload,secret,Utilities.Charset.UTF_8).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
  const response=UrlFetchApp.fetch('https://gizkwboagulytbmbkire.supabase.co/functions/v1/rejection-mail-dispatch',{method:'post',contentType:'application/json',payload:JSON.stringify({payload,signature}),muteHttpExceptions:true,followRedirects:false});
  if(response.getResponseCode()!==200)throw new Error('Candidate dispatch HTTP '+response.getResponseCode());
  return JSON.parse(response.getContentText()).result;
}