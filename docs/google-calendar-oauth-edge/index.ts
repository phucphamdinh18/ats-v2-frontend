// Google Calendar connection for an authenticated ATS account.
// The unauthenticated callback is protected by a one-use, expiring OAuth state.
import { createClient } from 'npm:@supabase/supabase-js@2';

const FREEBUSY_SCOPE='https://www.googleapis.com/auth/calendar.freebusy';
const OWNED_EVENTS_SCOPE='https://www.googleapis.com/auth/calendar.events.owned';
const GMAIL_SEND_SCOPE='https://www.googleapis.com/auth/gmail.send';
const REQUESTED_SCOPES=['openid','email',FREEBUSY_SCOPE,OWNED_EVENTS_SCOPE];
function configuredKey(primary:string,fallback:string){try{const value=JSON.parse(Deno.env.get(primary)||'{}').default;if(typeof value==='string'&&value)return value;}catch{}return Deno.env.get(fallback)||'';}
function corsHeaders(origin:string|null){const allowed=new Set(['https://phucphamdinh18.github.io',...(Deno.env.get('ATS_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean)]);return {'Access-Control-Allow-Origin':origin&&allowed.has(origin)?origin:'https://phucphamdinh18.github.io','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Cache-Control':'no-store'};}
function json(body:unknown,status=200,headers:Record<string,string>={}){return Response.json(body,{status,headers});}
function b64(bytes:Uint8Array){let out='';for(const b of bytes)out+=String.fromCharCode(b);return btoa(out);}
function unb64(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
function base64url(value:string){return b64(new TextEncoder().encode(value)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');}
async function digest(value:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
async function tokenKey(){const configured=Deno.env.get('ATS_GOOGLE_TOKEN_ENCRYPTION_KEY')?.trim()||'';if(!configured)throw new Error('TOKEN_KEY_NOT_CONFIGURED');let bytes:Uint8Array|undefined;try{const decoded=unb64(configured);if(decoded.length===32)bytes=decoded;}catch{}if(!bytes)bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(configured)));return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function encrypt(value:string){const iv=crypto.getRandomValues(new Uint8Array(12));const key=await tokenKey();const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(value)));const packed=new Uint8Array(iv.length+cipher.length);packed.set(iv);packed.set(cipher,iv.length);return b64(packed);}
async function decrypt(value:string){const packed=unb64(value);if(packed.length<=12)throw new Error('INVALID_TOKEN');const key=await tokenKey();return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:packed.slice(0,12)},key,packed.slice(12)));}
async function checkRefreshToken(refreshToken:string){const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:Deno.env.get('GOOGLE_CALENDAR_CLIENT_ID')||'',client_secret:Deno.env.get('GOOGLE_CALENDAR_CLIENT_SECRET')||'',refresh_token:refreshToken,grant_type:'refresh_token'}),signal:AbortSignal.timeout(10000)});if(response.ok)return 'VALID';if(response.status===400||response.status===401){let body:any={};try{body=await response.json();}catch{}if(body?.error==='invalid_grant')return 'REAUTH_REQUIRED';}return 'UNKNOWN';}
function callbackRedirect(result:string){const target=Deno.env.get('ATS_GOOGLE_CALENDAR_RETURN_URL')||'';try{const url=new URL(target);if(url.protocol!=='https:')throw new Error();url.searchParams.set('calendar_connection',result);return Response.redirect(url.toString(),302);}catch{return json({error:'Calendar return URL is not configured.'},503);}}

Deno.serve(async request=>{
 const origin=request.headers.get('Origin');const cors=corsHeaders(origin);
 if(origin&&cors['Access-Control-Allow-Origin']!==origin)return json({error:'Origin not allowed'},403,cors);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 const projectUrl=Deno.env.get('SUPABASE_URL')||'';const serviceKey=configuredKey('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY');const anonKey=configuredKey('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY');
 if(!projectUrl||!serviceKey||!anonKey)return json({error:'Backend not configured.'},503,cors);
 const db=createClient(projectUrl,serviceKey,{auth:{persistSession:false}});
 const url=new URL(request.url);
 if(request.method==='GET'){
  const state=url.searchParams.get('state')||'';const code=url.searchParams.get('code')||'';const providerError=url.searchParams.get('error');
  if(!state||state.length>200)return callbackRedirect('failed');
  const stateDigest=await digest(state);const now=new Date().toISOString();
  const {data:stateRow,error:stateError}=await db.from('user_google_calendar_oauth_states').update({consumed_at:now}).eq('state_digest',stateDigest).is('consumed_at',null).gt('expires_at',now).select('user_id').maybeSingle();
  if(stateError||!stateRow)return callbackRedirect('state_expired');
  if(providerError||!code)return callbackRedirect('denied');
  const clientId=Deno.env.get('GOOGLE_CALENDAR_CLIENT_ID')||'';const clientSecret=Deno.env.get('GOOGLE_CALENDAR_CLIENT_SECRET')||'';const redirectUri=Deno.env.get('GOOGLE_CALENDAR_REDIRECT_URI')||'';
  if(!clientId||!clientSecret||!redirectUri)return callbackRedirect('not_configured');
  let callbackStage='token_exchange';
  try{
   const exchange=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:'authorization_code'}),signal:AbortSignal.timeout(15000)});
   if(!exchange.ok){let providerError='unknown';try{const body=await exchange.json();const candidate=typeof body?.error==='string'?body.error:'';if(['invalid_client','invalid_grant','unauthorized_client','invalid_request','unsupported_grant_type'].includes(candidate))providerError=candidate;}catch{}console.warn('google-calendar-oauth callback failed at token_exchange; status='+exchange.status+'; provider_error='+providerError);return callbackRedirect(providerError==='invalid_client'?'google_client_auth_failed':'token_exchange_failed');}const token=await exchange.json();if(typeof token.access_token!=='string'){console.warn('google-calendar-oauth callback failed at token_response');return callbackRedirect('token_response_failed');}
   callbackStage='google_profile';
   const profileResponse=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(10000)});
   if(!profileResponse.ok){console.warn('google-calendar-oauth callback failed at google_profile; status='+profileResponse.status);return callbackRedirect('google_profile_failed');}const profile=await profileResponse.json();const googleEmail=typeof profile.email==='string'?profile.email.trim().toLowerCase():'';
   if(!googleEmail||profile.email_verified!==true){console.warn('google-calendar-oauth callback failed at email_verification');return callbackRedirect('email_verification_failed');}
   callbackStage='ats_user_lookup';
   const {data:{user},error:userError}=await db.auth.admin.getUserById(stateRow.user_id);
   if(userError||!user?.email){console.warn('google-calendar-oauth callback failed at ats_user_lookup');return callbackRedirect('ats_user_lookup_failed');}if(user.email.trim().toLowerCase()!==googleEmail)return callbackRedirect('email_mismatch');
   callbackStage='refresh_token';
   const grantedScopes=typeof token.scope==='string'?token.scope.split(/\s+/).filter(Boolean):[];
   if(!grantedScopes.includes(FREEBUSY_SCOPE)){console.warn('google-calendar-oauth callback failed at scope_validation');return callbackRedirect('scope_missing');}
    const refreshToken=typeof token.refresh_token==='string'?token.refresh_token:'';
    if(!refreshToken){
     const {data:existing}=await db.from('user_google_calendar_connections').select('google_email,refresh_token_ciphertext,granted_scopes').eq('user_id',stateRow.user_id).maybeSingle();
     if(!existing?.refresh_token_ciphertext||existing.google_email.toLowerCase()!==googleEmail)return callbackRedirect('refresh_token_missing');
     if(!grantedScopes.includes(OWNED_EVENTS_SCOPE))return callbackRedirect('event_scope_missing');
     // An access-token grant does not prove the saved refresh token can create events.
     if(!existing.granted_scopes?.includes(OWNED_EVENTS_SCOPE))return callbackRedirect('refresh_token_missing');
     const refreshState=await checkRefreshToken(await decrypt(existing.refresh_token_ciphertext));
     return callbackRedirect(refreshState==='VALID'?'connected':'refresh_token_missing');
    }

   callbackStage='token_encryption';
   const cipher=await encrypt(refreshToken);
   callbackStage='connection_save';
   const {error:saveError}=await db.from('user_google_calendar_connections').upsert({user_id:stateRow.user_id,google_email:googleEmail,refresh_token_ciphertext:cipher,granted_scopes:grantedScopes,connected_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:'user_id'});
   if(saveError){console.error('google-calendar-oauth callback failed at connection_save');return callbackRedirect('connection_save_failed');}return callbackRedirect(grantedScopes.includes(OWNED_EVENTS_SCOPE)?'connected':'event_scope_missing');
  }catch{console.error('google-calendar-oauth callback failed at '+callbackStage);return callbackRedirect('callback_'+callbackStage+'_failed');}
 }
 if(request.method!=='POST')return json({error:'POST required.'},405,cors);
 const bearer=request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];if(!bearer)return json({error:'Sign in to continue.'},401,cors);
 const auth=createClient(projectUrl,anonKey,{auth:{persistSession:false}});const {data:{user},error:authError}=await auth.auth.getUser(bearer);if(authError||!user)return json({error:'Session expired.'},401,cors);
 let body:Record<string,unknown>;try{body=await request.json();if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();}catch{return json({error:'Invalid JSON.'},400,cors);}
 if(body.action==='status'){
  const {data,error}=await db.from('user_google_calendar_connections').select('google_email,connected_at,refresh_token_ciphertext,granted_scopes').eq('user_id',user.id).maybeSingle();if(error)return json({error:'Could not read Google connection status.'},503,cors);
   if(!data)return json({connected:false,google_email:null,connected_at:null,reauth_required:false,can_create_events:false,can_send_email:false},200,cors);
  const canCreateEvents=(data.granted_scopes||[]).includes(OWNED_EVENTS_SCOPE);
   const canSendEmail=(data.granted_scopes||[]).includes(GMAIL_SEND_SCOPE);
   let state;
   try{state=await checkRefreshToken(await decrypt(data.refresh_token_ciphertext));}
   catch{state='UNKNOWN';}
   if(state==='UNKNOWN')return json({error:'Could not verify Google Calendar connection. Please try again.'},503,cors);
   return json({connected:state==='VALID',google_email:data.google_email,connected_at:data.connected_at,reauth_required:state==='REAUTH_REQUIRED',can_create_events:state==='VALID'&&canCreateEvents,can_send_email:state==='VALID'&&canSendEmail},200,cors);
 }
 if(body.action==='disconnect'){
  const {error}=await db.from('user_google_calendar_connections').delete().eq('user_id',user.id);if(error)return json({error:'Could not disconnect Google Calendar.'},503,cors);return json({connected:false},200,cors);
 }
 if(body.action==='begin'){
  const clientId=Deno.env.get('GOOGLE_CALENDAR_CLIENT_ID')||'';const redirectUri=Deno.env.get('GOOGLE_CALENDAR_REDIRECT_URI')||'';const state=randomState();
  if(!clientId||!redirectUri||!Deno.env.get('GOOGLE_CALENDAR_CLIENT_SECRET')||!Deno.env.get('ATS_GOOGLE_TOKEN_ENCRYPTION_KEY'))return json({error:'Google Calendar connection is not configured.'},503,cors);
  await db.from('user_google_calendar_oauth_states').delete().lt('expires_at',new Date().toISOString());
  const {error}=await db.from('user_google_calendar_oauth_states').insert({state_digest:await digest(state),user_id:user.id,expires_at:new Date(Date.now()+10*60*1000).toISOString()});if(error)return json({error:'Could not start Google connection.'},503,cors);
  const authorize=new URL('https://accounts.google.com/o/oauth2/v2/auth');authorize.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:REQUESTED_SCOPES.join(' '),access_type:'offline',include_granted_scopes:'true',prompt:'consent',state}).toString();
  return json({authorization_url:authorize.toString()},200,cors);
 }
 return json({error:'Unsupported action.'},400,cors);
});

function randomState(){return base64url(crypto.getRandomValues(new Uint8Array(32)));}
