// ATS V2 — Dashboard tuyển dụng: AI writes the conclusion and next steps from aggregated numbers (Peter 2026-12-10).
// Input = facts computed by the dashboard (counts, rates, Job titles, stuck stage). NO candidate names, CVs or contact data.
// Only Admin can generate; result cached in dashboard_narratives per period/filter key and facts hash; locked text is never overwritten.
// Same free model chain as cv-match: GROQ_API_KEY → GEMINI_API_KEY → OPENROUTER_API_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';

const origin = 'https://phucphamdinh18.github.io';
function allowedOrigins() {
  return new Set([origin, ...(Deno.env.get('ATS_ALLOWED_ORIGINS') || '').split(',').map(v => v.trim()).filter(Boolean)]);
}
function corsHeaders(requestOrigin?: string | null) {
  const allowed = allowedOrigins();
  return {
    'Access-Control-Allow-Origin': requestOrigin && allowed.has(requestOrigin) ? requestOrigin : origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin', 'Cache-Control': 'no-store',
  };
}
function projectKey(name: string, legacy: string) {
  try { const v = JSON.parse(Deno.env.get(name) || '{}').default; if (typeof v === 'string' && v) return v; } catch { /* legacy */ }
  return Deno.env.get(legacy) ?? null;
}

type Narrative = { conclusion: string; happening: string; why: string; next: string[]; jobs: { id: string; next: string }[] };

type Attempt<T = Narrative> = { provider: string; model: string; status: 'ok' | 'quota' | 'error' | 'skipped'; match?: T; http?: number };
const DEFAULT_MODELS: Record<string, string[]> = {
  groq: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'moonshotai/kimi-k2-instruct-0905', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'llama-3.1-8b-instant'],
  gemini: ['gemini-3-flash-preview', 'gemini-flash-latest', 'gemini-3.1-flash-lite-preview', 'gemini-flash-lite-latest'],
  openrouter: ['openrouter/free'],
};
function modelChain() {
  const chain: { provider: string; model: string }[] = [];
  for (const provider of ['groq', 'gemini', 'openrouter']) {
    if (!Deno.env.get(`${provider.toUpperCase()}_API_KEY`)) continue;
    const listed = (Deno.env.get(`${provider.toUpperCase()}_MODELS`) || '').split(',').map(m => m.trim()).filter(Boolean);
    const single = Deno.env.get(`${provider.toUpperCase()}_MODEL`);
    for (const model of new Set([...(single ? [single] : []), ...(listed.length ? listed : DEFAULT_MODELS[provider])])) chain.push({ provider, model });
  }
  return chain;
}
const coolDown = new Map<string, number>();
function retryAfterMs(res: Response) {
  const s = Number(res.headers.get('retry-after'));
  return Number.isFinite(s) && s > 0 ? Math.min(s * 1000, 6 * 3600_000) : 120_000;
}
async function runModels<T>(system: string, user: string, parse: (raw: string) => T | null, maxTokens: number): Promise<{ ok?: Attempt<T>; attempts: Attempt<T>[] }> {
  const attempts: Attempt<T>[] = [];
  const deadline = Date.now() + 130_000;
  for (const { provider, model } of modelChain()) {
    const left = deadline - Date.now();
    if (left < 8000) break;
    if ((coolDown.get(`${provider}:${model}`) ?? 0) > Date.now()) { attempts.push({ provider, model, status: 'quota' }); continue; }
    const attempt = await callProvider(provider, model, system, user, parse, maxTokens, Math.min(70000, left));
    attempts.push(attempt);
    if (attempt.status === 'ok' && attempt.match) return { ok: attempt, attempts };
  }
  return { attempts };
}

async function callProvider<T = Narrative>(provider: string, model: string, system: string, user: string, parse: (raw: string) => T | null, maxTokens = 9000, timeoutMs = 70000): Promise<Attempt<T>> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    if (provider === 'groq' || provider === 'openrouter') {
      const key = Deno.env.get(provider === 'groq' ? 'GROQ_API_KEY' : 'OPENROUTER_API_KEY');
      if (!key) return { provider, model, status: 'skipped' };
      const url = provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
      const res = await fetch(url, { method: 'POST', signal: timeout, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(provider === 'openrouter' ? { 'X-Title': 'ATS' } : {}) },
        body: JSON.stringify({ model, temperature: 0, seed: 7, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
      if (res.status === 429 || res.status === 402) { coolDown.set(`${provider}:${model}`, Date.now() + retryAfterMs(res)); return { provider, model, status: 'quota', http: res.status }; }
      if (!res.ok) { console.error('ai provider http', provider, model, res.status); if (res.status === 404) coolDown.set(`${provider}:${model}`, Date.now() + 3600_000); return { provider, model, status: 'error', http: res.status }; }
      const body = await res.json();
      const match = parse(String(body?.choices?.[0]?.message?.content ?? ''));
      return match ? { provider, model: String(body?.model || model).slice(0, 120), status: 'ok', match } : { provider, model, status: 'error' };
    }
    if (provider === 'gemini') {
      const key = Deno.env.get('GEMINI_API_KEY');
      if (!key) return { provider, model, status: 'skipped' };
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: timeout, headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: 0, seed: 7, maxOutputTokens: maxTokens, responseMimeType: 'application/json' } }) });
      if (res.status === 429) { coolDown.set(`${provider}:${model}`, Date.now() + retryAfterMs(res)); return { provider, model, status: 'quota', http: res.status }; }
      if (!res.ok) { console.error('ai provider http', provider, model, res.status); if (res.status === 404) coolDown.set(`${provider}:${model}`, Date.now() + 3600_000); return { provider, model, status: 'error', http: res.status }; }
      const body = await res.json();
      const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
      const match = parse(text);
      return match ? { provider, model, status: 'ok', match } : { provider, model, status: 'error' };
    }
  } catch (e) { console.error('ai provider failed', provider, model, e instanceof Error ? e.name : 'error'); }
  return { provider, model, status: 'error' };
}

const SYSTEM = `You are a Head of Talent Acquisition writing the 10-second executive summary of a recruitment dashboard for the CEO, Section Heads and HR Manager.
Write the same summary twice: in Vietnamese ("vi") and in English ("en"), same meaning and numbers. Plain business language, short sentences, no jargon, no emojis.
Use ONLY the numbers in <FACTS>. Never invent numbers, names, causes or dates. If something is unknown, do not mention it.
Follow SCR / Pyramid: lead with the answer.
Return ONLY a JSON object {"vi": SUMMARY, "en": SUMMARY} where each SUMMARY is:
{"conclusion": one sentence, max 35 words: the key result + the main problem (action title),
 "happening": 1-2 sentences, max 45 words: what is happening, with the key numbers vs the previous period,
 "why": 1-2 sentences, max 45 words: the most likely cause, backed by numbers from FACTS (weakest funnel step, stop reasons, stuck Jobs),
 "next": array of 2-3 concrete actions, each max 20 words, naming who acts (Hiring Manager, HRL-TA, approver, HRM) and by when (e.g. within 48 hours, this week),
 "jobs": array with one item per stuck Job in FACTS: {"id": the job id exactly as given, "next": max 14 words, the single next step for that Job}}`;

const TRANSLATE = `Translate this recruitment dashboard summary from SOURCE to TARGET for a CEO audience.
Keep every number, name, Job id and meaning exactly; do not add or drop anything. Keep the JSON keys and structure.
Return ONLY the translated JSON object.`;

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
function parseNarrative(raw: string, jobIds: Set<string>): Narrative | null {
  try {
    const m = raw.match(/\{[\s\S]*\}/); if (!m) return null;
    const j = JSON.parse(m[0]);
    const n: Narrative = {
      conclusion: clip(j.conclusion, 400), happening: clip(j.happening, 500), why: clip(j.why, 500),
      next: (Array.isArray(j.next) ? j.next : []).map((x: unknown) => clip(x, 220)).filter(Boolean).slice(0, 3),
      jobs: (Array.isArray(j.jobs) ? j.jobs : []).filter((x: { id?: unknown }) => typeof x?.id === 'string' && jobIds.has(x.id as string))
        .map((x: { id: string; next?: unknown }) => ({ id: x.id, next: clip(x.next, 160) })).filter((x: { next: string }) => x.next).slice(0, 10),
    };
    return n.conclusion && n.happening && n.why && n.next.length ? n : null;
  } catch { return null; }
}
function parseBoth(raw: string, jobIds: Set<string>) {
  try {
    const m = raw.match(/\{[\s\S]*\}/); if (!m) return null;
    const j = JSON.parse(m[0]);
    const vi = parseNarrative(JSON.stringify(j.vi ?? null), jobIds), en = parseNarrative(JSON.stringify(j.en ?? null), jobIds);
    return vi && en ? { vi, en } : null;
  } catch { return null; }
}
// Older rows stored one Vietnamese summary; newer rows store {vi, en}.
function both(x: unknown): { vi?: Narrative; en?: Narrative } {
  if (!x || typeof x !== 'object') return {};
  const o = x as Record<string, unknown>;
  if (typeof o.conclusion === 'string') return { vi: o as unknown as Narrative };
  return { ...(o.vi ? { vi: o.vi as Narrative } : {}), ...(o.en ? { en: o.en as Narrative } : {}) };
}
async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async req => {
  const requestOrigin = req.headers.get('Origin');
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders(requestOrigin) });
  if (requestOrigin && !allowedOrigins().has(requestOrigin)) return respond({ error: 'Origin not allowed' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(requestOrigin) });
  if (req.method !== 'POST') return respond({ error: 'POST required' }, 405);
  const url = Deno.env.get('SUPABASE_URL'), pub = projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), service = projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !pub || !service) return respond({ error: 'Backend not configured' }, 503);
  const token = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respond({ error: 'Đăng nhập lại để tiếp tục.' }, 401);
  const { data: { user }, error: authError } = await createClient(url, pub, { auth: { persistSession: false } }).auth.getUser(token);
  if (authError || !user) return respond({ error: 'Phiên đăng nhập không hợp lệ.' }, 401);
  const raw = await req.text();
  if (raw.length > 30000) return respond({ error: 'Nội dung quá dài.' }, 413);
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); } catch { return respond({ error: 'JSON không hợp lệ.' }, 400); }
  const db = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await db.from('app_users').select('is_admin, is_active').eq('id', user.id).maybeSingle();
  if (!me?.is_active || !me.is_admin) return respond({ error: 'Chỉ Admin mới tạo được nhận xét AI cho dashboard.' }, 403);
  const key = typeof input.key === 'string' && input.key.length >= 3 && input.key.length <= 200 ? input.key : null;
  const shaped = (r: Record<string, unknown> | null) => r && ({ key: r.key, ai: r.ai, ai_model: r.ai_model, ai_at: r.ai_at, edited: r.edited, edited_at: r.edited_at, locked: r.locked, locked_at: r.locked_at });
  if (input.mode === 'translate') {
    // Fill the language the Admin's edited / locked text is missing. Only the missing language is written; the original stays as is.
    if (!key) return respond({ error: 'Thiếu dữ liệu.' }, 400);
    const { data: row, error: readError } = await db.from('dashboard_narratives').select('*').eq('key', key).maybeSingle();
    if (readError) return respond({ error: 'Chưa chạy SQL dashboard_narratives_20261210.sql trên database.', code: 'SQL_MISSING' }, 503);
    const ed = both(row?.edited);
    const from = ed.vi && !ed.en ? 'vi' : ed.en && !ed.vi ? 'en' : null;
    if (!row || !from) return respond({ narrative: shaped(row ?? null), cached: true });
    if (!modelChain().length) return respond({ error: 'Chưa cấu hình API key AI trên Supabase.' }, 503);
    const src = ed[from]!;
    const ids = new Set(src.jobs.map(j => j.id));
    const names = { vi: 'Vietnamese', en: 'English' };
    const to = from === 'vi' ? 'en' : 'vi';
    const run = await runModels(TRANSLATE.replace('SOURCE', names[from]).replace('TARGET', names[to]), JSON.stringify(src), t => parseNarrative(t, ids), 2500);
    if (!run.ok?.match) return respond({ error: 'AI chưa dịch được, thử lại sau.', narrative: shaped(row) }, 502);
    const { data: saved, error } = await db.from('dashboard_narratives').update({ edited: { ...ed, [to]: run.ok.match } }).eq('key', key).select('*').maybeSingle();
    if (error) { console.error('narrative translate save failed', error.code); return respond({ error: 'Chưa lưu được bản dịch.' }, 500); }
    return respond({ narrative: shaped(saved), cached: false });
  }
  const facts = input.facts && typeof input.facts === 'object' && !Array.isArray(input.facts) ? input.facts as Record<string, unknown> : null;
  if (!key || !facts) return respond({ error: 'Thiếu dữ liệu.' }, 400);
  const factsText = JSON.stringify(facts);
  if (factsText.length > 20000) return respond({ error: 'Dữ liệu quá dài.' }, 413);
  const hash = await sha256('vi+en:' + factsText);
  const { data: row, error: readError } = await db.from('dashboard_narratives').select('*').eq('key', key).maybeSingle();
  if (readError) { console.error('narrative read failed', readError.code); return respond({ error: 'Chưa chạy SQL dashboard_narratives_20261210.sql trên database.', code: 'SQL_MISSING' }, 503); }
  if (row?.locked) return respond({ narrative: shaped(row), cached: true });
  const fresh = row?.ai && row.ai_facts_hash === hash && row.ai_at && Date.now() - new Date(row.ai_at).getTime() < 24 * 3600_000;
  if (fresh && !input.force) return respond({ narrative: shaped(row), cached: true });
  if (!modelChain().length) return respond({ error: 'Chưa cấu hình API key AI trên Supabase.' }, 503);
  const jobIds = new Set(((facts.stuck_jobs as { id?: string }[] | undefined) ?? []).map(j => String(j?.id ?? '')));
  const run = await runModels(SYSTEM, `<FACTS>\n${factsText}\n</FACTS>`, t => parseBoth(t, jobIds), 5000);
  if (!run.ok?.match) {
    const allQuota = run.attempts.length > 0 && run.attempts.every(a => a.status === 'quota' || a.status === 'skipped');
    return respond({ error: allQuota ? 'Đã hết lượt AI miễn phí, hãy thử lại sau.' : 'AI chưa trả kết quả hợp lệ.', narrative: shaped(row) }, allQuota ? 429 : 502);
  }
  const next = { key, ai: run.ok.match, ai_facts_hash: hash, ai_model: `${run.ok.provider}:${run.ok.model}`.slice(0, 160), ai_at: new Date().toISOString() };
  const { data: saved, error } = await db.from('dashboard_narratives').upsert(next, { onConflict: 'key' }).select('*').maybeSingle();
  if (error) { console.error('narrative save failed', error.code); return respond({ narrative: { ...shaped(row ?? null), ...next }, cached: false }); }
  return respond({ narrative: shaped(saved), cached: false });
});
