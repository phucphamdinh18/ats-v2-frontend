// ATS V2 Application API. Deploy with Verify JWT enabled after migration.
import { createClient } from 'npm:@supabase/supabase-js@2';

const origin = 'https://phucphamdinh18.github.io';
function allowedOrigins() {
  return new Set([origin, ...(Deno.env.get('ATS_ALLOWED_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean)]);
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
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const noteTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
function validDate(value: unknown) { if (typeof value !== 'string' || !isoDate.test(value)) return false; const [y, m, d] = value.split('-').map(Number); const date = new Date(Date.UTC(y, m - 1, d)); return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d; }
const known: Record<string, [number, string]> = {
  APPLICATION_ACCESS_REQUIRED: [403, 'Không có quyền thực hiện thao tác với Application của Job này.'],
  INVALID_INPUT: [400, 'Thông tin Application không hợp lệ.'],
  JOB_NOT_OPEN: [409, 'Job chưa mở tuyển hoặc không còn mở.'],
  CANDIDATE_NOT_FOUND: [404, 'Không tìm thấy ứng viên.'],
  APPLICATION_EXISTS: [409, 'Ứng viên đã có Application cho Job này.'],
  INVALID_REQUEST_REUSE: [409, 'Mã yêu cầu đã được dùng với nội dung khác.'],
  APPLICATION_NOT_FOUND: [404, 'Không tìm thấy Application.'],
  INVALID_STAGE_TRANSITION: [409, 'Application không thể chuyển sang vòng này từ trạng thái hiện tại.'],
  APPLICATION_ALREADY_REJECTED: [409, 'Application này đã được từ chối.'],
  APPLICATION_NOT_REJECTABLE: [409, 'Application không ở trạng thái có thể từ chối.'],
  APPLICATION_HAS_SCHEDULED_INTERVIEW: [409, 'Hãy huỷ lịch phỏng vấn đang lên lịch trước khi chuyển vòng hoặc từ chối Application.'],
  APPLICATION_HAS_OPEN_OFFER: [409, 'Hãy xử lý Offer đang mở trước khi chuyển vòng hoặc từ chối Application.'],
  APPLICATION_NOT_HIRED: [409, 'Chỉ Application đã HIRED mới có thể ghi nhận onboarding.'],
  APPLICATION_ONBOARDING_ALREADY_RECORDED: [409, 'Application này đã có mốc onboarding thực tế.'],
};
function reply(body: unknown, status = 200, requestOrigin?: string | null) { return Response.json(body, { status, headers: corsHeaders(requestOrigin) }); }
function projectKey(name: string, legacy: string) {
  try { const value = JSON.parse(Deno.env.get(name) || '{}').default;
    if (typeof value === 'string' && value) return value;
  } catch { /* Legacy project. */ }
  return Deno.env.get(legacy) ?? null;
}
Deno.serve(async request => {
  const source = request.headers.get('Origin');
  const allowed = allowedOrigins();
  const respond = (body: unknown, status = 200) => reply(body, status, source);
  if (source && !allowed.has(source)) return respond({ error: 'Origin not allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(source) });
  if (request.method !== 'POST') return respond({ error: 'POST required' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
  const serviceKey = projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !publicKey || !serviceKey) return respond({ error: 'Backend not configured' }, 503);
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respond({ error: 'Đăng nhập lại để tiếp tục.' }, 401);
  const auth = createClient(url, publicKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await auth.auth.getUser(token);
  if (authError || !user) return respond({ error: 'Phiên đăng nhập không hợp lệ.' }, 401);
  if (Number(request.headers.get('Content-Length')) > 4096) return respond({ error: 'Yêu cầu quá dài.' }, 413);
  const raw = await request.text();
  if (raw.length > 4096) return respond({ error: 'Yêu cầu quá dài.' }, 413);
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
  catch { return respond({ error: 'JSON không hợp lệ.' }, 400); }
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  if (input.action === 'notes' || input.action === 'add_note' || input.action === 'edit_note' || input.action === 'delete_note') {
    const adding = input.action === 'add_note';
    const editing = input.action === 'edit_note';
    const mutating = editing || input.action === 'delete_note';
    const body = typeof input.note === 'string' ? input.note.trim() : '';
    const scope = input.scope === undefined ? 'SHARED' : input.scope;
    const updatedAt = input.expected_updated_at;
    if (typeof input.job_id !== 'string' || !uuid.test(input.job_id) ||
        typeof input.application_id !== 'string' || !uuid.test(input.application_id) ||
        (scope !== 'SHARED' && scope !== 'PRIVATE') ||
        ((adding || editing) && (!body || body.length > 1000)) ||
        (adding && (typeof input.request_id !== 'string' || !uuid.test(input.request_id))) ||
        (input.action === 'notes' && input.before_id != null && (typeof input.before_id !== 'string' || !uuid.test(input.before_id))) ||
        (mutating && (typeof input.note_id !== 'string' || !uuid.test(input.note_id) ||
          (updatedAt !== null && (typeof updatedAt !== 'string' || !noteTimestamp.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt))))))) {
      return respond({ error: 'Thông tin ghi chú không hợp lệ.' }, 400);
    }
    const context = {
      p_actor: user.id, p_job_id: input.job_id, p_application_id: input.application_id,
      p_scope: scope,
    };
    const { data, error } = mutating
      ? await db.rpc('mutate_application_note', {
          ...context, p_action: input.action, p_note_id: input.note_id,
          p_body: editing ? body : null, p_expected_updated_at: updatedAt,
        })
      : await db.rpc('recruiter_application_notes', {
          ...context, p_before_id: adding ? null : input.before_id ?? null,
          p_request_id: adding ? input.request_id : null, p_body: adding ? body : null,
        });
    if (error) {
      const known: Record<string, [number, string]> = {
        INVALID_INPUT: [400, 'Thông tin ghi chú không hợp lệ.'],
        APPLICATION_NOTES_ACCESS_REQUIRED: [403, 'Bạn không có quyền truy cập ghi chú của Job này.'],
        APPLICATION_NOTE_WRITE_REQUIRED: [403, 'Chỉ Admin hoặc TA phụ trách Job mới có thể thêm ghi chú chung.'],
        APPLICATION_NOTE_MANAGE_REQUIRED: [403, 'Bạn chỉ có thể sửa hoặc xóa ghi chú do mình tạo trong phạm vi được cấp quyền.'],
        APPLICATION_NOTE_CHANGED: [409, 'Ghi chú đã thay đổi. Hãy tải lại danh sách ghi chú.'],
        APPLICATION_NOT_FOUND: [404, 'Không tìm thấy hồ sơ ứng viên trong Job này.'],
        INVALID_REQUEST_REUSE: [409, 'Mã yêu cầu đã được dùng với nội dung khác.'],
      };
      const mapped = known[error.message];
      return mapped ? respond({ error: mapped[1] }, mapped[0]) : respond({ error: 'Chưa xử lý được ghi chú. Vui lòng thử lại.' }, 503);
    }
    return respond(data);
  }
  if (input.action === 'interview_rounds' || input.action === 'completed_interview_rounds') {
    const ids = input.application_ids;
    if (typeof input.job_id !== 'string' || !uuid.test(input.job_id) || !Array.isArray(ids) ||
        ids.length < 1 || ids.length > 100 || ids.some(id => typeof id !== 'string' || !uuid.test(id))) {
      return respond({ error: 'Bộ lọc vòng phỏng vấn không hợp lệ.' }, 400);
    }
    const fn = input.action === 'interview_rounds' ? 'current_application_interview_rounds' : 'completed_application_interview_rounds';
    const { data, error } = await db.rpc(fn, {
      p_actor: user.id, p_job_id: input.job_id, p_application_ids: ids,
    });
    if (error) return error.message === 'APPLICATION_ACCESS_REQUIRED'
      ? respond({ error: 'Không có quyền xem hồ sơ của Job này.' }, 403)
      : respond({ error: 'Không tải được vòng phỏng vấn.' }, 503);
    return respond({ rounds: data ?? [] });
  }

  if (input.action === 'overview') {
    const [overviewResult, offerCountResult] = await Promise.all([
      db.rpc('list_job_overview', { p_actor: user.id }),
      db.rpc('list_job_offer_counts', { p_actor: user.id }),
    ]);
    const { data, error } = overviewResult;
    const { data: offerCounts, error: offerCountError } = offerCountResult;
    if (error) {
      const mapped = known[error.message];
      return mapped ? respond({ error: mapped[1] }, mapped[0])
        : respond({ error: 'Không tải được thống kê Job.' }, 503);
    }
    const offersByJob = new Map((offerCounts ?? []).map((row: { job_id: string; offer_count: number }) => [row.job_id, row.offer_count]));
    return respond({ jobs: (data ?? []).map((row: Record<string, unknown>) => ({
      ...row,
      // The RPC returns rows only for Admins and TAs assigned to each Job.
      // A null means Offer totals are not visible/available; it must never be shown as zero.
      offer_count: offerCountError ? null : offersByJob.get(String(row.job_id)) ?? null,
    })) });
  }
  if (input.action === 'detail') {
    if (typeof input.job_id !== 'string' || !uuid.test(input.job_id)
      || typeof input.application_id !== 'string' || !uuid.test(input.application_id)
      || (input.limit !== undefined && (!Number.isInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > 100))
      || (input.offset !== undefined && (!Number.isInteger(input.offset) || Number(input.offset) < 0 || Number(input.offset) > 100000)))
      return respond({ error: 'Thông tin Application không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('get_application_detail', {
      p_actor: user.id, p_job_id: input.job_id, p_application_id: input.application_id,
      p_limit: input.limit ?? 50, p_offset: input.offset ?? 0,
    });
    if (error) {
      const mapped = known[error.message];
      return mapped ? respond({ error: mapped[1] }, mapped[0])
        : respond({ error: 'Không tải được chi tiết Application.' }, 503);
    }
    return respond(data);
  }
  if (input.action === 'search') {
    if (typeof input.job_id !== 'string' || !uuid.test(input.job_id)
      || (input.stage !== undefined && input.stage !== null && (typeof input.stage !== 'string' || !['NEW', 'SCREEN', 'INTERVIEW', 'HIRED', 'REJECTED'].includes(input.stage)))
      || (input.query !== undefined && input.query !== null && (typeof input.query !== 'string' || input.query.trim().length < 1 || input.query.length > 120))
      || (input.limit !== undefined && (!Number.isInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > 100))
      || (input.offset !== undefined && (!Number.isInteger(input.offset) || Number(input.offset) < 0 || Number(input.offset) > 100000)))
      return respond({ error: 'Thông tin tìm kiếm Application không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('search_applications', {
      p_actor: user.id, p_job_id: input.job_id, p_stage: input.stage ?? null,
      p_query: input.query ?? null, p_limit: input.limit ?? 25, p_offset: input.offset ?? 0,
    });
    if (error) {
      const mapped = known[error.message];
      return mapped ? respond({ error: mapped[1] }, mapped[0]) : respond({ error: 'Không tìm được Application.' }, 503);
    }
    return respond({ applications: data ?? [], limit: input.limit ?? 25, offset: input.offset ?? 0 });
  }
  if (input.action === 'list') {
    if (typeof input.job_id !== 'string' || !uuid.test(input.job_id)
      || (input.stage !== undefined && input.stage !== null && (typeof input.stage !== 'string' || !['NEW', 'SCREEN', 'INTERVIEW', 'HIRED', 'REJECTED'].includes(input.stage)))
      || (input.limit !== undefined && (!Number.isInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > 100))
      || (input.offset !== undefined && (!Number.isInteger(input.offset) || Number(input.offset) < 0 || Number(input.offset) > 100000)))
      return respond({ error: 'Thông tin Application không hợp lệ.' }, 400);
    const { data, error } = await db.rpc('list_applications', {
      p_actor: user.id, p_job_id: input.job_id, p_stage: input.stage ?? null,
      p_limit: input.limit ?? 25, p_offset: input.offset ?? 0,
    });
    if (error) {
      const mapped = known[error.message];
      return mapped ? respond({ error: mapped[1] }, mapped[0])
        : respond({ error: 'Không tải được danh sách Application.' }, 503);
    }
    return respond({ applications: data ?? [], limit: input.limit ?? 25, offset: input.offset ?? 0 });
  }
  const isCreate = input.action === 'create' && typeof input.candidate_id === 'string'
    && uuid.test(input.candidate_id) && typeof input.job_id === 'string' && uuid.test(input.job_id)
    && (input.source === undefined || (typeof input.source === 'string' && input.source.trim().length <= 120))
    && (input.sub_source === undefined || (typeof input.sub_source === 'string' && input.sub_source.trim().length >= 1 && input.sub_source.trim().length <= 120));
  const isScreen = input.action === 'screen' && typeof input.application_id === 'string'
    && uuid.test(input.application_id);
  const isInterview = input.action === 'interview' && typeof input.application_id === 'string'
    && uuid.test(input.application_id);
  const isMoveBack = input.action === 'move_back' && typeof input.application_id === 'string'
    && uuid.test(input.application_id) && (input.target_stage === 'NEW' || input.target_stage === 'SCREEN');
  const isReject = input.action === 'reject' && typeof input.application_id === 'string'
    && uuid.test(input.application_id) && typeof input.reason === 'string'
    && input.reason.trim().length >= 1 && input.reason.length <= 1000;
  const isOnboarding = input.action === 'record_onboarding' && typeof input.application_id === 'string'
    && uuid.test(input.application_id) && validDate(input.actual_onboarding_date);
  if (typeof input.request_id !== 'string' || !uuid.test(input.request_id)
    || (!isCreate && !isScreen && !isInterview && !isMoveBack && !isReject && !isOnboarding))
    return respond({ error: 'Thông tin Application không hợp lệ.' }, 400);
  const { data, error } = isCreate
    ? await db.rpc('create_application', {
      p_actor: user.id, p_request_id: input.request_id, p_candidate_id: input.candidate_id,
      p_job_id: input.job_id, p_source: input.source ?? null, p_sub_source: input.sub_source ?? null,
    })
    : isScreen
      ? await db.rpc('screen_application', {
        p_actor: user.id, p_request_id: input.request_id,
        p_application_id: input.application_id,
      })
      : isInterview
        ? await db.rpc('move_application_to_interview', {
          p_actor: user.id, p_request_id: input.request_id,
          p_application_id: input.application_id,
        })
      : isMoveBack
        ? await db.rpc('move_application_back', {
          p_actor: user.id, p_request_id: input.request_id,
          p_application_id: input.application_id, p_target_stage: input.target_stage,
        })
      : isReject
        ? await db.rpc('reject_application', {
          p_actor: user.id, p_request_id: input.request_id,
          p_application_id: input.application_id, p_reason: input.reason.trim(),
        })
        : await db.rpc('record_actual_onboarding', {
          p_actor: user.id, p_request_id: input.request_id,
          p_application_id: input.application_id, p_actual_onboarding_date: input.actual_onboarding_date,
        });
  if (error) {
    const knownError = known[error.message];
    return knownError ? respond({ error: knownError[1] }, knownError[0])
      : respond({ error: 'Không xử lý được yêu cầu.' }, 503);
  }
  return respond({ application: data?.[0] });
});
