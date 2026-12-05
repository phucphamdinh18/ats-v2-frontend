// ATS V2 Offer board API. Deploy with Verify JWT enabled.
// Only read-only actions remain here (board, list, detail). Creating, approving,
// sending, withdrawing and responding to Offers go through `offer-workflow`,
// which enforces the Offer lane, assigned approver, template and mail worker.
import { createClient } from 'npm:@supabase/supabase-js@2';
const primaryOrigin = 'https://phucphamdinh18.github.io';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const known: Record<string, [number, string]> = {
  OFFER_ACCESS_REQUIRED: [403, 'Không có quyền xem offer này.'],
  OFFER_BOARD_ACCESS_REQUIRED: [403, 'Không có quyền xem Offer trong Job này.'],
  OFFER_NOT_FOUND: [404, 'Không tìm thấy offer.'],
  INVALID_INPUT: [400, 'Thông tin Job không hợp lệ.'],
};
function allowedOrigins() {
  return new Set([primaryOrigin, ...(Deno.env.get('ATS_ALLOWED_ORIGINS') || '').split(',').map(x => x.trim()).filter(Boolean)]);
}
function key(a: string, b: string) { try { const x = JSON.parse(Deno.env.get(a) || '{}').default; if (typeof x === 'string' && x) return x; } catch { /* Legacy project. */ } return Deno.env.get(b) || null; }
Deno.serve(async r => {
  const source = r.headers.get('Origin');
  const allowed = allowedOrigins();
  const cors = { 'Access-Control-Allow-Origin': source && allowed.has(source) ? source : primaryOrigin, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin', 'Cache-Control': 'no-store' };
  const reply = (x: unknown, s = 200) => Response.json(x, { status: s, headers: cors });
  const fail = (e: { message?: string } | null) => { const x = known[e?.message || '']; return x ? reply({ error: x[1] }, x[0]) : reply({ error: 'Không xử lý được yêu cầu.' }, 503); };
  if (source && !allowed.has(source)) return reply({ error: 'Origin not allowed' }, 403);
  if (r.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (r.method !== 'POST') return reply({ error: 'POST required' }, 405);
  const url = Deno.env.get('SUPABASE_URL'), pub = key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), service = key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  const token = r.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !pub || !service) return reply({ error: 'Backend not configured' }, 503);
  if (!token) return reply({ error: 'Đăng nhập lại để tiếp tục.' }, 401);
  const auth = createClient(url, pub, { auth: { persistSession: false } });
  const { data: { user }, error: ae } = await auth.auth.getUser(token);
  if (ae || !user) return reply({ error: 'Phiên đăng nhập không hợp lệ.' }, 401);
  const raw = await r.text(); if (raw.length > 4096) return reply({ error: 'Yêu cầu quá dài.' }, 413);
  let i: Record<string, unknown>;
  try { i = JSON.parse(raw); if (!i || typeof i !== 'object' || Array.isArray(i)) throw Error(); } catch { return reply({ error: 'JSON không hợp lệ.' }, 400); }
  const db = createClient(url, service, { auth: { persistSession: false } });
  if (i.action === 'detail') {
    if (typeof i.offer_id !== 'string' || !uuid.test(i.offer_id)) return reply({ error: 'Thông tin offer không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('get_offer_proposal_detail', { p_actor: user.id, p_offer_id: i.offer_id });
    return error ? fail(error) : reply(data);
  }
  if (i.action === 'board') {
    if (typeof i.job_id !== 'string' || !uuid.test(i.job_id)) return reply({ error: 'Thông tin Job không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('list_application_offer_lane', { p_actor: user.id, p_job_id: i.job_id });
    if (error) return fail(error);
    return reply({ applications: (data ?? []).map((row: Record<string, unknown>) => ({ application_id: row.application_id, offer_status: row.offer_status, application: row.application })) });
  }
  if (i.action === 'list') {
    if (typeof i.job_id !== 'string' || !uuid.test(i.job_id)
      || (i.status !== undefined && i.status !== null && !['PENDING', 'APPROVED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'].includes(String(i.status)))
      || (i.limit !== undefined && (!Number.isInteger(i.limit) || Number(i.limit) < 1 || Number(i.limit) > 100))
      || (i.offset !== undefined && (!Number.isInteger(i.offset) || Number(i.offset) < 0)))
      return reply({ error: 'Thông tin danh sách offer không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('list_offer_proposals', { p_actor: user.id, p_job_id: i.job_id, p_status: i.status ?? null, p_limit: i.limit ?? 25, p_offset: i.offset ?? 0 });
    return error ? fail(error) : reply({ offers: data ?? [], limit: i.limit ?? 25, offset: i.offset ?? 0 });
  }
  // create/decide/send/withdraw/respond were retired: use the offer-workflow function.
  return reply({ error: 'Thao tác Offer này đã chuyển sang quy trình Offer mới.' }, 410);
});
