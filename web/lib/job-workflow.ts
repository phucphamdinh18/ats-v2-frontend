import { getClient } from "./supabase";

/** Job approval request (TEST migration job_derived_fields_and_approval_20261207). */
export type JobApproval = {
  id: string; job_id: string; job_title: string; job_status: string; business_unit: string | null; headcount: number | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  requested_by: string; requester_name: string; approver_id: string; approver_name: string;
  request_note: string | null; decision_note: string | null; created_at: string; decided_at: string | null;
  is_mine_to_decide: boolean;
};
export type JobApprover = { user_id: string; display_name: string; email: string };
export type JobFunnel = { job_id: string; applications: number; ever_screen: number; ever_interview: number; ever_offer: number; hired: number; accepted?: number; active?: number };

const messages: Record<string, [string, string]> = {
  ACCESS_DENIED: ["Bạn không có quyền với yêu cầu này.", "You do not have access to this request."],
  JOB_NOT_DRAFT: ["Chỉ gửi duyệt được Job đang là bản nháp.", "Only draft Jobs can be sent for approval."],
  ALREADY_APPROVED: ["Job này đã được duyệt.", "This Job is already approved."],
  ALREADY_PENDING: ["Job này đang chờ duyệt.", "This Job is already waiting for approval."],
  INVALID_APPROVER: ["Người duyệt không hợp lệ.", "Choose a valid approver."],
  ALREADY_DECIDED: ["Yêu cầu này đã được xử lý.", "This request was already decided."],
  NOTE_REQUIRED: ["Cần ghi lý do khi từ chối.", "A reason is required to reject."],
};
export function approvalError(cause: unknown, en: boolean): string {
  const raw = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? cause);
  const key = Object.keys(messages).find((k) => raw.includes(k));
  return key ? messages[key][en ? 1 : 0] : raw;
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const listJobApprovals = (jobId?: string) => rpc<JobApproval[]>("ats_list_job_approvals", jobId ? { p_job_id: jobId } : {});
export const listJobApprovers = () => rpc<JobApprover[]>("ats_list_job_approvers");
export const requestJobApproval = (jobId: string, approverId: string, note: string) =>
  rpc<string>("ats_request_job_approval", { p_job_id: jobId, p_approver_id: approverId, p_note: note || null });
export const decideJobApproval = (requestId: string, decision: "APPROVED" | "REJECTED" | "CANCELLED", note: string) =>
  rpc<string>("ats_decide_job_approval", { p_request_id: requestId, p_decision: decision, p_note: note || null });
export const jobFunnel = () => rpc<JobFunnel[]>("ats_job_funnel");
