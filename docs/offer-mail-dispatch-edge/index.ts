// Machine-only Apps Script bridge. Verify JWT OFF; HMAC + time window + DB nonce mandatory.
// Snapshot of the deployed Preview function (version 4). claim_ats/finish_ats use
// ATS_PREVIEW_OFFER_WORKER_SECRET; claim/finish use ATS_OFFER_MAIL_SECRET and also
// require ATS_OFFER_EMAIL_ENABLED=true.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isId=(x:unknown)=>typeof x==='string'&&uuid.test(x);
function key(){try{const value=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default;if(typeof value==='string'&&value)return value;}catch{}return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');}
Deno.serve(async r=>{
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(r.method!=='POST'||r.headers.has('Origin'))return reply({error:'Forbidden'},403);
 const url=Deno.env.get('SUPABASE_URL'),service=key();if(!url||!service)return reply({error:'Dispatch not configured'},503);
 try{
  const raw=await r.text();if(new TextEncoder().encode(raw).length>8192)return reply({error:'Payload too large'},413);
  const envelope=JSON.parse(raw);if(typeof envelope.payload!=='string'||typeof envelope.signature!=='string'||!/^[a-f0-9]{64}$/.test(envelope.signature))return reply({error:'Unauthorized'},401);
  const i=JSON.parse(envelope.payload);if(!i||typeof i!=='object')return reply({error:'Invalid command'},400);
  const preview=i.action==='claim_ats'||i.action==='finish_ats';
  const secret=Deno.env.get(preview?'ATS_PREVIEW_OFFER_WORKER_SECRET':'ATS_OFFER_MAIL_SECRET');
  if(!secret||secret.length<32)return reply({error:'Dispatch disabled'},503);
  const hmac=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const signature=Uint8Array.from(envelope.signature.match(/../g) as string[],(x:string)=>parseInt(x,16));
  if(!await crypto.subtle.verify('HMAC',hmac,signature,new TextEncoder().encode(envelope.payload)))return reply({error:'Unauthorized'},401);
  if(!isId(i.nonce)||!Number.isSafeInteger(i.timestamp)||Math.abs(Date.now()-i.timestamp)>300000)return reply({error:'Unauthorized'},401);
  let rpc:string;let args:Record<string,unknown>;
  if(i.action==='drive_admins'){if(Deno.env.get('ATS_DRIVE_ADMIN_SYNC_ENABLED')!=='true')return reply({error:'Drive sync disabled'},503);rpc='list_offer_drive_admins';args={};}
  else if(!preview&&Deno.env.get('ATS_OFFER_EMAIL_ENABLED')!=='true')return reply({error:'Dispatch disabled'},503);
  else if(i.action==='claim_ats'&&isId(i.attempt_id)){rpc='claim_ats_offer_mail';args={p_attempt_id:i.attempt_id};}
  else if(i.action==='claim'&&isId(i.attempt_id)){rpc='claim_offer_mail';args={p_attempt_id:i.attempt_id};}
  else if((i.action==='finish'||i.action==='finish_ats')&&isId(i.delivery_id)&&isId(i.attempt_id)&&['SENT','FAILED','UNCERTAIN'].includes(i.outcome)&&[i.reference,i.document_id,i.pdf_id].every(x=>x==null||typeof x==='string'&&x.length<=200)){
   rpc=preview?'finish_ats_offer_preview_mail':'finish_offer_mail';args={p_delivery_id:i.delivery_id,p_attempt_id:i.attempt_id,p_outcome:i.outcome,p_reference:i.reference??null,p_document_id:i.document_id??null,p_pdf_id:i.pdf_id??null};
  }else return reply({error:'Invalid command'},400);
  const db=createClient(url,service,{auth:{persistSession:false}});const nonce=await db.rpc('register_offer_worker_nonce',{p_nonce:i.nonce,p_timestamp:i.timestamp});
  if(nonce.error)return reply({error:'Dispatch unavailable'},503);if(nonce.data!==true)return reply({error:'Replay rejected'},409);
  const result=await db.rpc(rpc,args);if(result.error)return reply({error:result.error.message==='DELIVERY_CONFLICT'?'Delivery conflict':'Dispatch unavailable'},result.error.message==='DELIVERY_CONFLICT'?409:503);
  return reply({result:result.data});
 }catch{return reply({error:'Invalid or unavailable request'},400);}
});
