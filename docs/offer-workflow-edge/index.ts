// User API. Verify JWT ON. Actor is always obtained from Supabase Auth.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
const primaryOrigin='https://phucphamdinh18.github.io';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function key(group:string,fallback:string){try{const value=JSON.parse(Deno.env.get(group)||'{}').default;if(typeof value==='string'&&value)return value;}catch{}return Deno.env.get(fallback);}
const codes:Record<string,number>={APPROVER_ACCOUNT_REQUIRED:409,ADMIN_REQUIRED:403,OFFER_ACCESS_REQUIRED:403,OFFER_APPROVAL_REQUIRED:403,INVALID_INPUT:400,APPLICATION_NOT_FOUND:404,OFFER_NOT_FOUND:404,APPLICATION_NOT_READY:409,OFFER_ALREADY_OPEN:409,OFFER_ALREADY_DECIDED:409,OFFER_IMMUTABLE:409,OFFER_APPROVED_REQUIRED:409,STALE_OFFER:409,INVALID_REQUEST_REUSE:409,TEMPLATE_REQUIRED:409,OFFER_TEMPLATE_VARIABLE:400,OFFER_TEMPLATE_VALUE_MISSING:409,OFFER_MAIL_WORKER_UNAVAILABLE:409,CANDIDATE_EMAIL_REQUIRED:409,OFFER_NOT_WITHDRAWABLE:409,DELIVERY_CONFLICT:409,OFFER_EXPIRED:409,OFFER_NOT_SENT:409,OFFER_NOT_ACCEPTED:409,APPLICATION_ONBOARDING_ALREADY_RECORDED:409,INVALID_ONBOARDING_DATE:400,OFFER_PREVIEW_RECIPIENT_REQUIRED:409};
type Input=Record<string,unknown>;
function id(value:unknown){return typeof value==='string'&&uuid.test(value);}
function integer(value:unknown,min:number,max:number){return Number.isInteger(value)&&Number(value)>=min&&Number(value)<=max;}
function text(value:unknown,max:number){return typeof value==='string'&&value.trim().length>0&&value.length<=max;}
function command(i:Input,actor:string):[string,Input]|null{
 const a={p_actor:actor};
 switch(i.action){
  case 'grant_approver_email':return id(i.job_id)&&typeof i.email==='string'&&i.email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email)&&typeof i.enabled==='boolean'?['configure_offer_approver_email',{...a,p_job_id:i.job_id,p_email:i.email,p_enabled:i.enabled}]:null;
  case 'grant_approver':return id(i.job_id)&&id(i.user_id)&&typeof i.enabled==='boolean'?['configure_offer_approver',{...a,p_job_id:i.job_id,p_user_id:i.user_id,p_enabled:i.enabled}]:null;
  case 'create_letter_template':return id(i.job_id)&&id(i.request_id)&&text(i.name,120)&&text(i.subject,240)&&text(i.body_text,12000)?['create_offer_letter_template',{...a,p_job_id:i.job_id,p_request_id:i.request_id,p_name:i.name,p_subject:i.subject,p_body_text:i.body_text}]:null;
  case 'preview_letter':return id(i.offer_id)&&id(i.template_id)?['preview_offer_letter',{...a,p_offer_id:i.offer_id,p_template_id:i.template_id}]:null;
  case 'register_template':return text(i.name,120)&&typeof i.drive_file_id==='string'&&/^[A-Za-z0-9_-]{10,200}$/.test(i.drive_file_id)&&integer(i.version,1,100000)?['register_offer_letter_template',{...a,p_name:i.name,p_drive_file_id:i.drive_file_id,p_version:i.version}]:null;
  case 'setup':return id(i.job_id)?['get_offer_workflow_setup',{...a,p_job_id:i.job_id}]:null;
  case 'move_to_offer':return id(i.request_id)&&id(i.application_id)?['move_application_to_offer',{...a,p_request_id:i.request_id,p_application_id:i.application_id}]:null;
  case 'draft':return id(i.request_id)&&id(i.application_id)&&i.fields!==null&&typeof i.fields==='object'&&!Array.isArray(i.fields)&&(i.offer_id==null||id(i.offer_id))&&(i.expected_revision==null||integer(i.expected_revision,1,2147483647))?['save_offer_workflow_draft',{...a,p_request_id:i.request_id,p_application_id:i.application_id,p_fields:i.fields,p_offer_id:i.offer_id??null,p_expected_revision:i.expected_revision??null}]:null;
  case 'submit':return id(i.request_id)&&id(i.offer_id)&&id(i.approver_id)&&(i.template_id==null||id(i.template_id))&&integer(i.expected_revision,1,2147483647)?['submit_offer_workflow',{...a,p_request_id:i.request_id,p_offer_id:i.offer_id,p_approver_id:i.approver_id,p_template_id:i.template_id??null,p_expected_revision:i.expected_revision}]:null;
  case 'respond':return id(i.request_id)&&id(i.offer_id)&&typeof i.accept==='boolean'&&(i.note==null||typeof i.note==='string'&&i.note.length<=4000)?['record_offer_response',{...a,p_offer_id:i.offer_id,p_request_id:i.request_id,p_accept:i.accept,p_note:i.note??null}]:null;
  case 'confirm_onboarding':return id(i.request_id)&&id(i.offer_id)&&typeof i.actual_onboarding_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(i.actual_onboarding_date)&&Number.isFinite(Date.parse(i.actual_onboarding_date))&&new Date(i.actual_onboarding_date).toISOString().slice(0,10)===i.actual_onboarding_date?['confirm_offer_onboarding',{...a,p_offer_id:i.offer_id,p_request_id:i.request_id,p_actual_onboarding_date:i.actual_onboarding_date}]:null;
  case 'send_letter':return id(i.request_id)&&id(i.offer_id)&&id(i.template_id)?['queue_offer_letter',{...a,p_request_id:i.request_id,p_offer_id:i.offer_id,p_template_id:i.template_id}]:null;
  case 'withdraw':return id(i.request_id)&&id(i.offer_id)&&text(i.note,4000)?['withdraw_offer_workflow',{...a,p_request_id:i.request_id,p_offer_id:i.offer_id,p_note:i.note}]:null;
  case 'decide':return id(i.request_id)&&id(i.offer_id)&&typeof i.approve==='boolean'&&(i.note==null||typeof i.note==='string'&&i.note.length<=4000)&& (i.approve||text(i.note,4000))?['decide_offer_workflow',{...a,p_request_id:i.request_id,p_offer_id:i.offer_id,p_approve:i.approve,p_note:i.note??null}]:null;
  case 'list':return (i.job_id==null||id(i.job_id))&&(i.limit===undefined||integer(i.limit,1,100))&&(i.offset===undefined||integer(i.offset,0,2147483647))?['read_offer_workflow',{...a,p_offer_id:null,p_job_id:i.job_id??null,p_limit:i.limit??25,p_offset:i.offset??0}]:null;
  case 'detail':return id(i.offer_id)?['read_offer_workflow',{...a,p_offer_id:i.offer_id,p_job_id:null,p_limit:1,p_offset:0}]:null;
  case 'retry_delivery':return id(i.delivery_id)?['retry_failed_offer_mail',{...a,p_delivery_id:i.delivery_id}]:null;
  default:return null;
 }
}
Deno.serve(async r=>{
 const source=r.headers.get('Origin');const allowed=new Set([primaryOrigin,...(Deno.env.get('ATS_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean)]);
 const headers={'Access-Control-Allow-Origin':source&&allowed.has(source)?source:primaryOrigin,'Vary':'Origin','Cache-Control':'no-store','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 if(source&&!allowed.has(source))return reply({error:'Origin not allowed'},403);
 if(r.method==='OPTIONS')return new Response(null,{status:204,headers});if(r.method!=='POST')return reply({error:'POST required'},405);
 const url=Deno.env.get('SUPABASE_URL'),pub=key('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),secret=key('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!pub||!secret)return reply({error:'Backend not configured'},503);
 const token=r.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return reply({error:'Đăng nhập lại để tiếp tục.'},401);
 try{
  const auth=createClient(url,pub,{auth:{persistSession:false}});const {data,error}=await auth.auth.getUser(token);if(error||!data.user)return reply({error:'Phiên đăng nhập không hợp lệ.'},401);
  const raw=await r.text();if(new TextEncoder().encode(raw).length>65536)return reply({error:'Yêu cầu quá dài.'},413);
  let i:Input;try{i=JSON.parse(raw);if(!i||typeof i!=='object'||Array.isArray(i))throw Error();}catch{return reply({error:'JSON không hợp lệ.'},400);}
  const c=command(i,data.user.id);if(!c)return reply({error:'Thông tin đề xuất không hợp lệ.'},400);
  const db=createClient(url,secret,{auth:{persistSession:false}});const result=await db.rpc(c[0],c[1]);
  if(result.error){const status=codes[result.error.message]??503;return reply({error:status===503?'Không xử lý được yêu cầu.':result.error.message},status);}
  return reply({result:i.action==='respond'?result.data?.[0]:result.data});
 }catch{return reply({error:'Không xử lý được yêu cầu.'},503);}
});
