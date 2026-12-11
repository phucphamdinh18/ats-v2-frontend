import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=(x:unknown)=>typeof x==='string'&&uuid.test(x);
Deno.serve(async r=>{
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(r.method!=='POST'||r.headers.has('Origin'))return reply({error:'Forbidden'},403);
 try{
 const secret=Deno.env.get('ATS_PREVIEW_OFFER_WORKER_SECRET');const url=Deno.env.get('SUPABASE_URL');let service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 try{service=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||service;}catch{}
 if(!secret||secret.length<32||!url||!service)return reply({error:'Unavailable'},503);
 const raw=await r.text();if(raw.length>8192)return reply({error:'Too large'},413);
 const e=JSON.parse(raw);if(typeof e.payload!=='string'||typeof e.signature!=='string'||!/^[a-f0-9]{64}$/.test(e.signature))return reply({error:'Unauthorized'},401);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const sig=Uint8Array.from(e.signature.match(/../g) as string[],(x:string)=>parseInt(x,16));
 if(!await crypto.subtle.verify('HMAC',key,sig,new TextEncoder().encode(e.payload)))return reply({error:'Unauthorized'},401);
 const i=JSON.parse(e.payload);if(!id(i.nonce)||!Number.isSafeInteger(i.timestamp)||Math.abs(Date.now()-i.timestamp)>300000||!id(i.attempt_id))return reply({error:'Unauthorized'},401);
 const db=createClient(url,service,{auth:{persistSession:false}});
 const nonce=await db.rpc('register_offer_worker_nonce',{p_nonce:i.nonce,p_timestamp:i.timestamp});if(nonce.error||nonce.data!==true)return reply({error:'Replay or unavailable'},409);
 let result;
 if(i.action==='claim')result=await db.rpc('ats_claim_rejection_mail',{p_attempt_id:i.attempt_id});
 else if(i.action==='finish'&&id(i.delivery_id)&&['SENT','FAILED','UNCERTAIN'].includes(i.outcome))result=await db.rpc('ats_finish_rejection_mail',{p_delivery_id:i.delivery_id,p_attempt_id:i.attempt_id,p_outcome:i.outcome});
 else return reply({error:'Invalid command'},400);
 if(result.error||result.data===false)return reply({error:'Dispatch unavailable'},503);
 return reply({result:result.data});
 }catch{return reply({error:'Invalid request'},400);}
});