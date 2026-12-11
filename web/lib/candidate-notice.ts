import { getClient } from "./supabase";

/**
 * "Position filled" notice (Peter 2026-12-11): candidates closed with reason POSITION_FILLED keep that status,
 * but must get a polite "position filled, we keep your profile" email (NOT a rejection email) within NOTICE_DAYS.
 * Emails go through the Apps Script queue (ats_private.rejection_mail, built by ChatGPT; Peter chose it as the core).
 * A candidate counts as told when the queued email is SENT, or the TA marked "told another way" (phone…).
 * Needs TEST SQL candidate_notice_20261211.sql + candidate_notice_queue_20261211.sql.
 */
export const NOTICE_DAYS = 7;
export type MailStatus = "QUEUED" | "PROCESSING" | "SENT" | "FAILED" | "UNCERTAIN" | "CANCELLED";
export type CandidateNotice = {
  application_id: string; job_id: string; job_title: string; candidate_name: string; candidate_email: string | null;
  closed_at: string; sent_at: string | null; sent_by_name: string | null;
  mail_status?: MailStatus | null; mail_due_at?: string | null; mail_sent_at?: string | null; email_allowed?: boolean | null;
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const listCandidateNotices = (jobId: string | null, pendingOnly = true) =>
  rpc<CandidateNotice[]>("ats_candidate_notices", { p_job_id: jobId, p_pending_only: pendingOnly });
/** "Told another way" (phone, own mailbox…): only for candidates not reached by the queue. */
export const markCandidateNotice = (applicationId: string, sent: boolean) =>
  rpc<{ application_id: string; sent: boolean }>("ats_mark_candidate_notice", { p_application_id: applicationId, p_sent: sent });
export type Timing = "NOW" | "2" | "5" | "CUSTOM";
export const queueNoticeMail = (jobId: string, ids: string[], subject: string, body: string, timing: Timing, customAt: string | null) =>
  rpc<{ queued: number; skipped: number; due_at: string; errors: { application_id: string; error: string }[] }>("ats_queue_position_filled_mail", {
    p_job_id: jobId, p_ids: ids, p_subject: subject, p_body: body, p_timing: timing, p_custom_at: customAt,
  });
/** Same queue retry as ChatGPT's Actions menu: only confirmed failures. */
export const retryNoticeMail = (applicationId: string) => rpc<boolean>("ats_retry_rejection_mail", { p_application_id: applicationId });

/** Where a candidate stands: told (email sent or marked), scheduled, or still to do (with why). */
export type NoticeState = "sent" | "marked" | "scheduled" | "failed" | "uncertain" | "todo";
export function noticeState(n: CandidateNotice): NoticeState {
  if (n.mail_status === "SENT") return "sent";
  if (n.sent_at) return "marked";
  if (n.mail_status === "QUEUED" || n.mail_status === "PROCESSING") return "scheduled";
  if (n.mail_status === "FAILED") return "failed";
  if (n.mail_status === "UNCERTAIN") return "uncertain";
  return "todo";
}
export const noticeDone = (n: CandidateNotice) => ["sent", "marked"].includes(noticeState(n));
export const noticePending = (n: CandidateNotice) => !noticeDone(n) && noticeState(n) !== "scheduled";
/** Can be put in the queue now: nothing queued yet for this closing and a permitted address. */
export const noticeQueueable = (n: CandidateNotice) => noticeState(n) === "todo" && !!n.candidate_email && n.email_allowed !== false;

/** Email queue status in plain words (also used by the candidate Actions menu). */
export function mailStatusLabel(status: string | null | undefined, en: boolean): string {
  const map: Record<string, [string, string]> = {
    QUEUED: ["Đã lên lịch gửi", "Scheduled"],
    PROCESSING: ["Đang gửi", "Sending"],
    SENT: ["Đã gửi", "Sent"],
    FAILED: ["Gửi lỗi", "Failed"],
    UNCERTAIN: ["Không chắc đã gửi, kiểm tra hộp thư đã gửi", "Unclear if sent, check the sent mailbox"],
    CANCELLED: ["Đã hủy", "Cancelled"],
  };
  return status ? (map[status]?.[en ? 1 : 0] ?? status) : "";
}

/** Send by: closing date + 7 days. */
export const noticeDue = (closedAt: string) => new Date(Date.parse(closedAt) + NOTICE_DAYS * 86_400_000).toISOString();

const COMPANY = "Bosch Global Software Technologies Vietnam";
/** "Position filled – keep your profile" template (also used by the Reject dialog). */
export function noticeEmail(lang: "vi" | "en", jobTitle: string, candidateName?: string) {
  if (lang === "en") return {
    subject: `Update on your application – ${jobTitle}`,
    body: [
      `Dear ${candidateName || "Candidate"},`,
      "",
      `Thank you for your interest in the ${jobTitle} position at ${COMPANY} and for the time you spent in our recruitment process.`,
      "",
      "We would like to let you know that this position has now been filled. This is about the number of openings, not an assessment of your profile.",
      "",
      "With your permission, we would like to keep your profile and contact you when a suitable opportunity comes up. If you prefer that we do not keep it, simply reply to this email.",
      "",
      "We wish you every success and hope to have the chance to work together in the future.",
      "",
      "Best regards,",
      `Talent Acquisition – ${COMPANY}`,
    ].join("\n"),
  };
  return {
    subject: `Cập nhật kết quả ứng tuyển vị trí ${jobTitle}`,
    body: [
      `Chào ${candidateName || "bạn"},`,
      "",
      `Cảm ơn bạn đã quan tâm và dành thời gian tham gia quy trình tuyển dụng cho vị trí ${jobTitle} tại ${COMPANY}.`,
      "",
      "Chúng tôi xin thông báo vị trí này hiện đã tuyển đủ người. Đây là quyết định về số lượng tuyển dụng, không phải đánh giá về năng lực của bạn.",
      "",
      "Chúng tôi xin phép được lưu hồ sơ của bạn và sẽ liên hệ lại khi có cơ hội phù hợp. Nếu bạn không muốn chúng tôi lưu hồ sơ, bạn chỉ cần trả lời email này.",
      "",
      "Chúc bạn nhiều thành công và hy vọng sớm có dịp hợp tác cùng bạn.",
      "",
      "Trân trọng,",
      `Talent Acquisition – ${COMPANY}`,
    ].join("\n"),
  };
}

